"""Conector Zabbix Real (Tarefa #8 / C3-S4): API JSON-RPC + webhook de alertas.

``ZabbixTelemetryProvider`` implementa o mesmo contrato ``TelemetryProvider`` do
parque simulado. Os dados do Zabbix (template oficial *Cisco IOS by SNMP*) são
convertidos para a MESMA estrutura usada pelo sandbox (``history_3h`` em buckets de
5 min e ``trends_48h`` por hora). Assim, os workers determinísticos já testados
(``consolidate_switch_health``), as regras preventivas de mau contato, o Painel BI e
o Chat Operacional funcionam sem nenhuma mudança.

Métodos JSON-RPC usados: ``apiinfo.version``, ``host.get``, ``hostinterface.get``,
``item.get``, ``history.get`` (janelas <= 3h), ``trend.get`` (janelas > 3h, até 48h),
``problem.get``, ``trigger.get`` e ``event.get``.

Segurança: o token vai apenas no header ``Authorization: Bearer`` e nunca é gravado
em log nem devolvido em mensagens de erro.
"""

from collections import deque
from dataclasses import dataclass, field
import hmac
import ipaddress
import logging
import os
import re
import threading
import time
from typing import Callable

import httpx

from app.models import Metric
from app.telemetry import TelemetryProvider, consolidate_switch_health

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT = 10.0
HISTORY_BUCKET_SECONDS = 300
HISTORY_BUCKETS = 36  # 3h em blocos de 5 min (igual ao sandbox)
TREND_HOURS = 48
SEVERITY_NAMES = {0: "info", 1: "info", 2: "warning", 3: "average", 4: "high", 5: "disaster"}
DEFAULT_CRITICAL_PATTERN = r"(?i)uplink|core|clp|plc|automa|safety|cr[ií]tic|scada"

PORT_ITEM_PREFIXES = {
    "net.if.status[": "status",
    "net.if.in[": "in_bps",
    "net.if.out[": "out_bps",
    "net.if.in.errors[": "in_errors",
    "net.if.out.discards[": "out_discards",
}
SYSTEM_ITEM_PREFIXES = {
    "system.cpu.util": "cpu",
    "vm.memory.util": "mem",
    "sensor.temp.value": "temp",
    "system.uptime": "uptime",
}
_PORT_NAME_RE = re.compile(r"^Interface\s+(?P<name>[^():]+?)\s*(?:\((?P<alias>[^)]*)\))?\s*:")
_KEY_INDEX_RE = re.compile(r"\[(?:[A-Za-z]+\.)?(?P<idx>[^\]]+)\]$")
_TRIGGER_PORT_RE = re.compile(r"Interface\s+(?P<port>[A-Za-z][\w-]*?\d+(?:/\d+)*(?:\.\d+)?)", re.IGNORECASE)


class ZabbixError(Exception):
    """Falha ao consultar o Zabbix (vira HTTP 502 padronizado)."""

    def __init__(self, code: str = "zabbix_unavailable", detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


# --------------------------------------------------------------------------- cliente JSON-RPC


def normalize_api_url(url: str) -> str:
    url = (url or "").strip().rstrip("/")
    if not url:
        raise ValueError("ZABBIX_URL vazio.")
    if not re.match(r"^https?://", url, re.IGNORECASE):
        raise ValueError("ZABBIX_URL deve começar com http:// ou https://.")
    return url if url.endswith("api_jsonrpc.php") else f"{url}/api_jsonrpc.php"


class ZabbixClient:
    """Cliente mínimo JSON-RPC 2.0 para a API do Zabbix (6.0+ / 7.x)."""

    def __init__(self, url: str, token: str, *, client: httpx.Client | None = None, timeout: float = DEFAULT_TIMEOUT):
        self.url = normalize_api_url(url)
        self._token = token
        self._client = client or httpx.Client(timeout=timeout)
        self._timeout = timeout
        self._next_id = 1
        self._lock = threading.Lock()

    def call(self, method: str, params: dict | list | None = None, *, authenticated: bool = True):
        with self._lock:
            request_id = self._next_id
            self._next_id += 1
        payload = {"jsonrpc": "2.0", "method": method, "params": params if params is not None else {}, "id": request_id}
        headers = {"Content-Type": "application/json-rpc"}
        if authenticated:
            headers["Authorization"] = f"Bearer {self._token}"
        try:
            response = self._client.post(self.url, json=payload, headers=headers, timeout=self._timeout)
        except httpx.TimeoutException:
            logger.warning("Timeout no Zabbix (método=%s)", method)
            raise ZabbixError("zabbix_unavailable", f"Tempo limite excedido em {method}.") from None
        except httpx.RequestError as exc:
            logger.warning("Erro de rede no Zabbix (método=%s): %s", method, type(exc).__name__)
            raise ZabbixError("zabbix_unavailable", f"Erro de conexão ({type(exc).__name__}).") from None
        if response.status_code >= 400:
            raise ZabbixError("zabbix_unavailable", f"HTTP {response.status_code} em {method}.")
        try:
            data = response.json()
        except ValueError:
            raise ZabbixError("zabbix_invalid_response", f"Resposta não-JSON em {method}.") from None
        if "error" in data:
            err = data["error"] or {}
            # A mensagem do Zabbix não contém o token; mesmo assim limitamos o tamanho.
            raise ZabbixError("zabbix_api_error", f"{method}: {str(err.get('data') or err.get('message'))[:200]}")
        return data.get("result")

    def close(self) -> None:
        self._client.close()


# --------------------------------------------------------------------------- utilidades


def _num(value) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _is_ip(text: str) -> bool:
    try:
        ipaddress.ip_address(text.strip())
        return True
    except ValueError:
        return False


def _port_identity(item: dict) -> tuple[str, str, str]:
    """(índice SNMP, nome da porta, alias) a partir da chave e do nome do item."""
    key_match = _KEY_INDEX_RE.search(item.get("key_", ""))
    index = key_match.group("idx") if key_match else item.get("itemid", "?")
    name_match = _PORT_NAME_RE.match(item.get("name", ""))
    if name_match:
        return index, name_match.group("name").strip(), (name_match.group("alias") or "").strip()
    return index, f"ifIndex {index}", ""


def _classify_item(key: str) -> tuple[str, str] | None:
    for prefix, kind in PORT_ITEM_PREFIXES.items():
        if key.startswith(prefix):
            return "port", kind
    if "ifInBroadcastPkts" in key or "ifHCInBroadcastPkts" in key:
        return "port", "broadcast"
    for prefix, kind in SYSTEM_ITEM_PREFIXES.items():
        if key.startswith(prefix) or (kind == "uptime" and "sysUpTime" in key):
            return "system", kind
    return None


def _status_label(value: float | None) -> str:
    if value is None:
        return "unknown"
    return "up" if int(value) == 1 else "down"


@dataclass
class _TTLCache:
    ttl: float
    clock: Callable[[], float]
    _data: dict = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def get_or_set(self, key, factory):
        now = self.clock()
        with self._lock:
            hit = self._data.get(key)
            if hit and hit[0] > now:
                return hit[1]
        value = factory()
        with self._lock:
            self._data[key] = (now + self.ttl, value)
        return value

    def clear(self):
        with self._lock:
            self._data.clear()


# --------------------------------------------------------------------------- provedor


class ZabbixTelemetryProvider(TelemetryProvider):
    """Implementação do contrato TelemetryProvider sobre a API JSON-RPC do Zabbix."""

    provider_name = "zabbix"

    def __init__(
        self,
        client: ZabbixClient,
        *,
        host_group: str | None = None,
        critical_pattern: str = DEFAULT_CRITICAL_PATTERN,
        cache_seconds: float = 60.0,
        max_hosts: int = 30,
        clock: Callable[[], float] = time.time,
    ):
        self.client = client
        self.host_group = host_group
        self.critical_re = re.compile(critical_pattern)
        self.max_hosts = max_hosts
        self.clock = clock
        self._cache = _TTLCache(cache_seconds, clock)

    @classmethod
    def from_env(cls, *, client: httpx.Client | None = None) -> "ZabbixTelemetryProvider":
        url = os.getenv("ZABBIX_URL", "")
        token = os.getenv("ZABBIX_API_TOKEN", "")
        if not url or not token:
            raise ValueError("Defina ZABBIX_URL e ZABBIX_API_TOKEN para usar o Zabbix Real.")
        return cls(
            ZabbixClient(url, token, client=client, timeout=float(os.getenv("ZABBIX_TIMEOUT_SECONDS", DEFAULT_TIMEOUT))),
            host_group=os.getenv("ZABBIX_HOST_GROUP") or None,
            critical_pattern=os.getenv("ZABBIX_CRITICAL_PORT_PATTERN", DEFAULT_CRITICAL_PATTERN),
            cache_seconds=float(os.getenv("ZABBIX_CACHE_SECONDS", "60")),
        )

    # ----------------------------------------------------------- consultas básicas

    def ping(self) -> str:
        """Versão da API (apiinfo.version não exige autenticação)."""
        return str(self.client.call("apiinfo.version", {}, authenticated=False))

    def _hosts(self) -> list[dict]:
        def load():
            params: dict = {
                "output": ["hostid", "host", "name", "status"],
                "selectInterfaces": ["ip", "main", "type"],
                "selectInventory": ["model", "location", "os", "type", "macaddress_a"],
                "filter": {"status": "0"},
                "sortfield": "host",
                "limit": self.max_hosts,
            }
            if self.host_group:
                groups = self.client.call("hostgroup.get", {"output": ["groupid"], "filter": {"name": [self.host_group]}})
                params["groupids"] = [g["groupid"] for g in groups or []]
            return self.client.call("host.get", params) or []

        return self._cache.get_or_set(("hosts",), load)

    @staticmethod
    def _host_ip(host: dict) -> str:
        interfaces = host.get("interfaces") or []
        main = next((i for i in interfaces if str(i.get("main")) == "1"), interfaces[0] if interfaces else {})
        return main.get("ip", "") or ""

    def _find_host(self, target: str) -> dict | None:
        needle = (target or "").strip()
        if not needle:
            return None
        hosts = self._hosts()
        lowered = needle.lower()
        for host in hosts:
            if lowered in {host.get("host", "").lower(), host.get("name", "").lower()} or self._host_ip(host) == needle:
                return host
        if _is_ip(needle):
            found = self.client.call("hostinterface.get", {"output": ["hostid", "ip"], "filter": {"ip": [needle]}}) or []
            ids = {f["hostid"] for f in found}
            return next((h for h in hosts if h["hostid"] in ids), None)
        return next((h for h in hosts if lowered in h.get("host", "").lower()), None)

    def _items(self, hostid: str) -> list[dict]:
        return self.client.call("item.get", {
            "hostids": [hostid],
            "output": ["itemid", "key_", "name", "value_type", "lastvalue", "units"],
            "filter": {"status": "0"},
        }) or []

    def _problems(self, hostid: str) -> list[dict]:
        return self.client.call("problem.get", {
            "hostids": [hostid],
            "output": ["eventid", "objectid", "name", "severity", "clock"],
            "recent": False,
            "sortfield": ["eventid"],
            "sortorder": "DESC",
        }) or []

    def get_triggers(self, target: str | None = None, *, only_problems: bool = True) -> list[dict]:
        """trigger.get: triggers do host (ou de todos) — por padrão apenas em estado PROBLEMA."""
        params: dict = {
            "output": ["triggerid", "description", "priority", "value", "lastchange", "expression"],
            "selectHosts": ["hostid", "host"],
            "expandDescription": True,
            "monitored": True,
            "sortfield": "priority",
            "sortorder": "DESC",
        }
        if only_problems:
            params["filter"] = {"value": 1}
        if target:
            host = self._find_host(target)
            if host is None:
                return []
            params["hostids"] = [host["hostid"]]
        triggers = self.client.call("trigger.get", params) or []
        return [
            {
                "trigger_id": t["triggerid"],
                "name": t.get("description", ""),
                "severity": SEVERITY_NAMES.get(int(t.get("priority", 0)), "info"),
                "in_problem": str(t.get("value")) == "1",
                "hosts": [h.get("host") for h in t.get("hosts", [])],
            }
            for t in triggers
        ]

    def get_events(self, target: str, *, window_hours: int = 24) -> list[dict]:
        """event.get: eventos de problema/recuperação do host na janela."""
        host = self._find_host(target)
        if host is None:
            return []
        now = int(self.clock())
        events = self.client.call("event.get", {
            "hostids": [host["hostid"]],
            "output": ["eventid", "name", "severity", "value", "clock", "r_eventid"],
            "time_from": now - max(1, min(int(window_hours), 48)) * 3600,
            "sortfield": ["clock"],
            "sortorder": "DESC",
            "limit": 100,
        }) or []
        return [
            {
                "event_id": e["eventid"],
                "name": e.get("name", ""),
                "severity": SEVERITY_NAMES.get(int(e.get("severity", 0)), "info"),
                "status": "PROBLEM" if str(e.get("value")) == "1" else "RESOLVED",
                "clock": int(e.get("clock", 0)),
            }
            for e in events
        ]

    # ----------------------------------------------------------- montagem do "switch bruto"

    def _history(self, items: list[dict], time_from: int, time_till: int) -> list[dict]:
        """history.get agrupado por value_type (0 float, 3 unsigned)."""
        rows: list[dict] = []
        by_type: dict[str, list[str]] = {}
        for item in items:
            by_type.setdefault(str(item.get("value_type", "3")), []).append(item["itemid"])
        for value_type, itemids in sorted(by_type.items()):
            if value_type not in {"0", "3"}:
                continue
            rows.extend(self.client.call("history.get", {
                "history": int(value_type),
                "itemids": itemids,
                "time_from": time_from,
                "time_till": time_till,
                "sortfield": "clock",
                "sortorder": "ASC",
                "output": "extend",
            }) or [])
        return rows

    def _trends(self, itemids: list[str], time_from: int, time_till: int) -> list[dict]:
        if not itemids:
            return []
        return self.client.call("trend.get", {
            "itemids": itemids,
            "time_from": time_from,
            "time_till": time_till,
            "output": ["itemid", "clock", "num", "value_min", "value_avg", "value_max"],
        }) or []

    def _build_raw_switch(self, host: dict) -> dict:
        now = int(self.clock())
        items = self._items(host["hostid"])

        ports: dict[str, dict] = {}
        system_items: dict[str, dict] = {}
        item_role: dict[str, tuple[str, str, str | None]] = {}
        for item in items:
            classified = _classify_item(item.get("key_", ""))
            if classified is None:
                continue
            scope, kind = classified
            if scope == "port":
                index, name, alias = _port_identity(item)
                port = ports.setdefault(index, {"name": name, "alias": alias, "items": {}})
                if alias and not port["alias"]:
                    port["alias"] = alias
                port["items"][kind] = item["itemid"]
                item_role[item["itemid"]] = ("port", kind, index)
            else:
                system_items.setdefault(kind, item)
                item_role[item["itemid"]] = ("system", kind, None)

        # ---- history.get (últimas 3h, buckets de 5 min)
        hist_start = now - HISTORY_BUCKETS * HISTORY_BUCKET_SECONDS
        tracked = [i for i in items if i["itemid"] in item_role]
        history_rows = self._history(tracked, hist_start, now)
        hist: dict[str, dict[int, float]] = {}
        for row in history_rows:
            value = _num(row.get("value"))
            if value is None:
                continue
            bucket = (int(row["clock"]) - hist_start) // HISTORY_BUCKET_SECONDS
            if 0 <= bucket < HISTORY_BUCKETS:
                hist.setdefault(row["itemid"], {})[bucket] = value  # último valor do bucket

        # ---- trend.get (48h, por hora)
        end_hour = (now // 3600) * 3600
        first_hour = end_hour - (TREND_HOURS - 1) * 3600
        trend_rows = self._trends(list(item_role), first_hour, now)
        trends: dict[str, dict[int, dict]] = {}
        for row in trend_rows:
            hour = (int(row["clock"]) - first_hour) // 3600
            if 0 <= hour < TREND_HOURS:
                trends.setdefault(row["itemid"], {})[hour] = {
                    "min": _num(row.get("value_min")),
                    "avg": _num(row.get("value_avg")),
                    "max": _num(row.get("value_max")),
                }

        raw_ports = []
        for index, port in sorted(ports.items(), key=lambda kv: kv[1]["name"]):
            ids = port["items"]
            raw_ports.append({
                "name": port["name"],
                "alias": port["alias"] or port["name"],
                "critical": bool(self.critical_re.search(f"{port['name']} {port['alias']}")),
                "speed_mbps": 1000,
                "duplex": "full",
                "anomaly_kind": None,
                "snmp_index": index,
                "history_3h": self._port_history(ids, hist),
                "trends_48h": self._port_trends(ids, trends),
            })

        system_trends = []
        for hour in range(TREND_HOURS):
            def avg(kind):
                item = system_items.get(kind)
                point = trends.get(item["itemid"], {}).get(hour) if item else None
                return round(point["avg"], 1) if point and point["avg"] is not None else None
            system_trends.append({
                "hour_offset": hour - (TREND_HOURS - 1),
                "cpu_pct": avg("cpu"),
                "mem_pct": avg("mem"),
                "temp_c": avg("temp"),
            })

        uptime_item = system_items.get("uptime")
        uptime_seconds = _num(uptime_item.get("lastvalue")) if uptime_item else None
        inventory = host.get("inventory") or {}
        if not isinstance(inventory, dict):
            inventory = {}
        port_alias = {p["name"].lower(): p for p in raw_ports}
        active_triggers = []
        for problem in self._problems(host["hostid"]):
            match = _TRIGGER_PORT_RE.search(problem.get("name", ""))
            port_name = match.group("port") if match else None
            active_triggers.append({
                "trigger_id": problem.get("objectid"),
                "name": problem.get("name", ""),
                "severity": SEVERITY_NAMES.get(int(problem.get("severity", 0)), "info"),
                "port": port_name,
                "critical_port": bool(port_name and port_alias.get(port_name.lower(), {}).get("critical")),
            })

        return {
            "hostname": host.get("host") or host.get("name"),
            "ip": self._host_ip(host),
            "mac": inventory.get("macaddress_a", "") or "",
            "model": inventory.get("model") or "Cisco IOS (Zabbix)",
            "role": inventory.get("type") or "zabbix",
            "location": inventory.get("location") or "—",
            "ios_version": inventory.get("os") or "—",
            # Sem item de uptime, usa valor alto para não acusar reboot falso.
            "uptime_hours": round(uptime_seconds / 3600, 1) if uptime_seconds is not None else 99999,
            "system_trends_48h": system_trends,
            "ports": raw_ports,
            "active_triggers": active_triggers,
            "zabbix_hostid": host["hostid"],
        }

    @staticmethod
    def _port_history(ids: dict, hist: dict) -> list[dict]:
        series = []
        cum_err = 0
        cum_disc = 0
        # Status com lacuna herda o último conhecido (lacunas iniciais herdam o primeiro),
        # para que um buraco de coleta não seja contado como queda de link.
        status_raw = [
            hist.get(ids["status"], {}).get(b) if ids.get("status") else None for b in range(HISTORY_BUCKETS)
        ]
        first_known = next((v for v in status_raw if v is not None), None)
        statuses, last_known = [], first_known
        for value in status_raw:
            last_known = value if value is not None else last_known
            statuses.append(_status_label(last_known))
        for bucket in range(HISTORY_BUCKETS):
            def val(kind):
                itemid = ids.get(kind)
                return hist.get(itemid, {}).get(bucket) if itemid else None
            in_bps, out_bps, err_rate, disc_rate = val("in_bps"), val("out_bps"), val("in_errors"), val("out_discards")
            bcast = val("broadcast")
            # Itens do template são "change per second": viram contador acumulado por bucket.
            if err_rate is not None:
                cum_err += int(round(err_rate * HISTORY_BUCKET_SECONDS))
            if disc_rate is not None:
                cum_disc += int(round(disc_rate * HISTORY_BUCKET_SECONDS))
            series.append({
                "t": bucket,
                "in_mbps": round(in_bps / 1_000_000, 2) if in_bps is not None else None,
                "out_mbps": round(out_bps / 1_000_000, 2) if out_bps is not None else None,
                "in_errors": cum_err if err_rate is not None else None,
                "out_discards": cum_disc if disc_rate is not None else None,
                "broadcast_pps": int(bcast) if bcast is not None else None,
                "oper_status": statuses[bucket],
            })
        return series

    @staticmethod
    def _port_trends(ids: dict, trends: dict) -> list[dict]:
        series = []
        cum_err = 0
        cum_disc = 0
        prev_status = None
        for hour in range(TREND_HOURS):
            def point(kind):
                itemid = ids.get(kind)
                return trends.get(itemid, {}).get(hour) if itemid else None
            status = point("status")
            in_p, out_p, err_p, disc_p, bc_p = (point(k) for k in ("in_bps", "out_bps", "in_errors", "out_discards", "broadcast"))
            flaps = 0
            oper = "unknown"
            if status and status["min"] is not None and status["max"] is not None:
                had_up = int(status["min"]) == 1
                had_down = int(status["max"]) != 1
                oper = "up" if had_up and not had_down else "down" if not had_up else "up"
                if had_up and had_down:
                    flaps = 1  # houve ao menos uma transição dentro da hora
                elif not had_up and prev_status == "up":
                    flaps = 1
                    oper = "down"
                prev_status = "down" if not had_up else "up"
            if err_p and err_p["avg"] is not None:
                cum_err += int(round(err_p["avg"] * 3600))
            if disc_p and disc_p["avg"] is not None:
                cum_disc += int(round(disc_p["avg"] * 3600))
            series.append({
                "hour_offset": hour - (TREND_HOURS - 1),
                "in_mbps_avg": round(in_p["avg"] / 1e6, 2) if in_p and in_p["avg"] is not None else None,
                "in_mbps_max": round(in_p["max"] / 1e6, 2) if in_p and in_p["max"] is not None else None,
                "out_mbps_avg": round(out_p["avg"] / 1e6, 2) if out_p and out_p["avg"] is not None else None,
                "in_errors": cum_err if err_p else None,
                "out_discards": cum_disc if disc_p else None,
                "broadcast_pps_max": int(bc_p["max"]) if bc_p and bc_p["max"] is not None else None,
                "flaps": flaps,
                "oper_status": oper,
            })
        return series

    def _raw_switch(self, target: str) -> dict | None:
        host = self._find_host(target)
        if host is None:
            return None
        return self._cache.get_or_set(("raw", host["hostid"]), lambda: self._build_raw_switch(host))

    # ----------------------------------------------------------- contrato TelemetryProvider

    def list_switches(self) -> list[dict]:
        # Visão leve: 1 chamada trigger.get para o parque inteiro (sem baixar séries).
        problems_by_host: dict[str, list[str]] = {}
        for trig in self.get_triggers(None, only_problems=True):
            for host in trig["hosts"]:
                problems_by_host.setdefault(host, []).append(trig["severity"])
        result = []
        for host in self._hosts():
            name = host.get("host") or host.get("name")
            sevs = problems_by_host.get(name, [])
            crit = sum(1 for s in sevs if s in {"high", "disaster"})
            status = "critical" if crit else "warning" if sevs else "healthy"
            inventory = host.get("inventory") if isinstance(host.get("inventory"), dict) else {}
            result.append({
                "hostname": name,
                "ip": self._host_ip(host),
                "model": inventory.get("model") or "Cisco IOS (Zabbix)",
                "role": inventory.get("type") or "zabbix",
                "location": inventory.get("location") or "—",
                "uptime_hours": None,
                "health_status": status,
                "health_score": max(10, 100 - 25 * crit - 10 * (len(sevs) - crit)),
                "active_triggers_count": len(sevs),
                "critical_ports_affected": 0,
            })
        return result

    def find_switch(self, target: str) -> dict | None:
        return self._raw_switch(target)

    def get_switch_health(self, target: str, *, window_hours: int = 24) -> dict | None:
        raw = self._raw_switch(target)
        if raw is None:
            return None
        health = consolidate_switch_health(raw, window_hours=window_hours)
        health["data_provider"] = "zabbix"
        return health

    def list_critical_ports(self, target: str | None = None, *, window_hours: int = 24) -> list[dict]:
        targets = [target] if target else [h.get("host") for h in self._hosts()]
        alerts: list[dict] = []
        for name in targets:
            health = self.get_switch_health(name, window_hours=window_hours) if name else None
            if health is None:
                continue
            for port in health["ports"]:
                if port["critical"]:
                    alerts.append({"hostname": health["hostname"], "ip": health["ip"], "location": health["location"], **port})
        alerts.sort(key=lambda item: (0 if item["issues"] else 1, item["hostname"], item["port"]))
        return alerts

    def get_port_series(self, target: str, port_name: str, *, window_hours: int = 3) -> list[Metric]:
        raw = self._raw_switch(target)
        if raw is None:
            return []
        port = next((p for p in raw["ports"] if p["name"].lower() == port_name.strip().lower()), None)
        if port is None:
            return []
        metrics: list[Metric] = []
        last = {"in_mbps": 0.0, "out_mbps": 0.0, "in_errors": 0, "out_discards": 0, "broadcast_pps": 0, "oper_status": "up"}
        for point in port["history_3h"]:
            # Lacunas de coleta herdam o último valor válido (mesma regra do upload).
            current = {
                key: (point[key] if point[key] is not None and point[key] != "unknown" else last[key])
                for key in last
            }
            last = current
            metrics.append(Metric(t=point["t"], **current))
        return metrics


# --------------------------------------------------------------------------- webhook / incidentes

_INCIDENTS: deque = deque(maxlen=50)
_INCIDENTS_LOCK = threading.Lock()


def webhook_secret_ok(received: str | None) -> bool:
    """Valida o header X-Webhook-Token quando ZABBIX_WEBHOOK_SECRET estiver definido."""
    expected = os.getenv("ZABBIX_WEBHOOK_SECRET", "")
    if not expected:
        return True
    return bool(received) and hmac.compare_digest(received.encode(), expected.encode())


def record_incident(incident: dict) -> dict:
    with _INCIDENTS_LOCK:
        _INCIDENTS.appendleft(incident)
    return incident


def update_incident(incident_id: str, **changes) -> None:
    with _INCIDENTS_LOCK:
        for incident in _INCIDENTS:
            if incident["incident_id"] == incident_id:
                incident.update(changes)
                return


def list_incidents(limit: int = 20) -> list[dict]:
    with _INCIDENTS_LOCK:
        return [dict(item) for item in list(_INCIDENTS)[:limit]]


def clear_incidents() -> None:
    with _INCIDENTS_LOCK:
        _INCIDENTS.clear()


def port_from_trigger(trigger_name: str, item_key: str | None = None) -> str | None:
    match = _TRIGGER_PORT_RE.search(trigger_name or "")
    return match.group("port") if match else None
