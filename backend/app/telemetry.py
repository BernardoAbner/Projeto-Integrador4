"""Interface TelemetryProvider (ponto de extensão #8) + Workers Determinísticos de Coleta/Consolidação."""

from abc import ABC, abstractmethod

from app.fleet import generate_cisco_fleet
from app.models import Metric
from app.rules import classify_flaps, densest_window, rule_config_for


def _safe_deltas(values: list[int | None]) -> tuple[int, int]:
    """Soma incrementos reais de um contador acumulado tratando lacunas (None) e resets."""
    total_delta = 0
    resets = 0
    prev = None
    for val in values:
        if val is None:
            continue
        if prev is not None:
            if val < prev:
                resets += 1
                total_delta += val
            else:
                total_delta += val - prev
        prev = val
    return total_delta, resets


def consolidate_port_window(port: dict, *, window_hours: int = 24) -> dict:
    """Worker determinístico: consolida estatísticas de uma porta (3h history ou 24h/48h trends)."""
    if window_hours <= 3:
        series = port["history_3h"]
        in_vals = [p["in_mbps"] for p in series if p["in_mbps"] is not None]
        out_vals = [p["out_mbps"] for p in series if p["out_mbps"] is not None]
        bcast_vals = [p["broadcast_pps"] for p in series if p["broadcast_pps"] is not None]
        err_delta, err_resets = _safe_deltas([p["in_errors"] for p in series])
        disc_delta, disc_resets = _safe_deltas([p["out_discards"] for p in series])
        flap_minutes = [
            i * 5 for i in range(1, len(series))
            if series[i]["oper_status"] != series[i - 1]["oper_status"]
            and series[i]["oper_status"] == "down"
        ]
        flaps = len(flap_minutes)
        null_count = sum(1 for p in series if p["in_mbps"] is None)
        last_status = series[-1]["oper_status"] if series else "unknown"
        data_source = "history"
    else:
        slice_len = min(max(1, window_hours), len(port["trends_48h"]))
        series = port["trends_48h"][-slice_len:]
        in_vals = [p["in_mbps_max"] for p in series if p["in_mbps_max"] is not None]
        out_vals = [p["out_mbps_avg"] for p in series if p["out_mbps_avg"] is not None]
        bcast_vals = [p["broadcast_pps_max"] for p in series if p["broadcast_pps_max"] is not None]
        err_delta, err_resets = _safe_deltas([p["in_errors"] for p in series])
        disc_delta, disc_resets = _safe_deltas([p["out_discards"] for p in series])
        # Cada hora agregada pode conter N quedas; todas recebem o minuto inicial da hora.
        flap_minutes = [
            idx * 60 for idx, p in enumerate(series) for _ in range(int(p.get("flaps", 0) or 0))
        ]
        flaps = len(flap_minutes)
        null_count = sum(1 for p in series if p["in_mbps_avg"] is None)
        last_status = next(
            (p["oper_status"] for p in reversed(series) if p["oper_status"] != "unknown"),
            "unknown",
        )
        data_source = "trends"

    max_in = round(max(in_vals), 2) if in_vals else 0.0
    avg_in = round(sum(in_vals) / len(in_vals), 2) if in_vals else 0.0
    max_out = round(max(out_vals), 2) if out_vals else 0.0
    max_bcast = int(max(bcast_vals)) if bcast_vals else 0

    # Regra preventiva configurável (#4): mesma lógica do detector, em minutos.
    rule_cfg = rule_config_for(sample_interval_minutes=1, critical_port=port["critical"])
    flap_window = densest_window(flap_minutes, rule_cfg.flapping_window_samples)
    flap_decision = classify_flaps(flap_window.count, critical_port=port["critical"], config=rule_cfg)
    preventive_rule = None
    if flap_decision is not None:
        rule_id, rule_severity = flap_decision
        preventive_rule = {
            "rule_id": rule_id,
            "severity": rule_severity,
            "flaps_in_window": flap_window.count,
            "window_minutes": rule_cfg.flapping_window_samples,
            "errors_delta": err_delta,
        }

    issues: list[str] = []
    if preventive_rule:
        issues.append(f"flapping_preventivo ({flap_window.count} quedas na janela — possível mau contato)")
    if err_delta >= 150:
        issues.append(f"erros_entrada_elevados (+{err_delta} erros)")
    if max_in >= 880 or disc_delta >= 100:
        issues.append(f"saturacao_banda (pico {max_in} Mbps, +{disc_delta} descartes)")
    if max_bcast >= 10000:
        issues.append(f"broadcast_storm (pico {max_bcast} pps)")

    severity = "ok"
    if issues:
        severity = "critical" if (port["critical"] or max_bcast >= 10000 or preventive_rule) else "warning"

    return {
        "port": port["name"],
        "alias": port["alias"],
        "critical": port["critical"],
        "oper_status": last_status,
        "severity": severity,
        "data_source": data_source,
        "stats": {
            "in_mbps_avg": avg_in,
            "in_mbps_max": max_in,
            "out_mbps_max": max_out,
            "in_errors_delta": err_delta,
            "out_discards_delta": disc_delta,
            "broadcast_pps_max": max_bcast,
            "flaps_count": flaps,
        },
        "data_quality": {
            "null_samples": null_count,
            "counter_resets": err_resets + disc_resets,
        },
        "issues": issues,
        "preventive_rule": preventive_rule,
    }


def consolidate_switch_health(switch: dict, *, window_hours: int = 24) -> dict:
    """Worker determinístico: consolida saúde de um switch Cisco na janela solicitada."""
    window = max(1, min(int(window_hours), 48))
    sys_slice = switch["system_trends_48h"][-window:]
    cpu_vals = [p["cpu_pct"] for p in sys_slice if p["cpu_pct"] is not None]
    mem_vals = [p["mem_pct"] for p in sys_slice if p["mem_pct"] is not None]
    temp_vals = [p["temp_c"] for p in sys_slice if p["temp_c"] is not None]
    sys_nulls = sum(1 for p in sys_slice if p["cpu_pct"] is None or p["temp_c"] is None)

    cpu_max = round(max(cpu_vals), 1) if cpu_vals else 0.0
    cpu_avg = round(sum(cpu_vals) / len(cpu_vals), 1) if cpu_vals else 0.0
    mem_max = round(max(mem_vals), 1) if mem_vals else 0.0
    temp_max = round(max(temp_vals), 1) if temp_vals else 0.0

    ports_summary = [consolidate_port_window(port, window_hours=window) for port in switch["ports"]]
    # Portas críticas com problema sempre sobem primeiro!
    ports_summary.sort(
        key=lambda p: (
            0 if (p["critical"] and p["issues"]) else 1 if p["issues"] else 2,
            0 if p["critical"] else 1,
            p["port"],
        )
    )
    affected_ports = [p for p in ports_summary if p["issues"]]
    critical_affected = [p for p in affected_ports if p["critical"]]

    system_issues: list[str] = []
    if temp_max >= 65.0:
        system_issues.append(f"temperatura_critica ({temp_max} °C)")
    if cpu_max >= 80.0:
        system_issues.append(f"cpu_elevada (pico {cpu_max}%)")
    if switch["uptime_hours"] < 12:
        system_issues.append(f"reinicializacao_recente (uptime {switch['uptime_hours']}h)")

    if temp_max >= 65.0 or critical_affected or any(p["severity"] == "critical" for p in affected_ports):
        health_status = "critical"
    elif affected_ports or system_issues or switch["active_triggers"]:
        health_status = "warning"
    else:
        health_status = "healthy"

    # Pontuação objetiva de saúde (0–100) calculada em Python determinístico.
    score = 100
    score -= 25 * len(critical_affected)
    score -= 15 * (len(affected_ports) - len(critical_affected))
    score -= 20 * len(system_issues)
    health_score = max(10, min(100, score))

    return {
        "hostname": switch["hostname"],
        "ip": switch["ip"],
        "mac": switch["mac"],
        "model": switch["model"],
        "role": switch["role"],
        "location": switch["location"],
        "ios_version": switch["ios_version"],
        "uptime_hours": switch["uptime_hours"],
        "window_hours": window,
        "collection_mode": "history (detalhado)" if window <= 3 else "trends (agregado por hora)",
        "health_status": health_status,
        "health_score": health_score,
        "system_stats": {
            "cpu_avg_pct": cpu_avg,
            "cpu_max_pct": cpu_max,
            "mem_max_pct": mem_max,
            "temp_max_c": temp_max,
        },
        "system_issues": system_issues,
        "active_triggers": list(switch["active_triggers"]),
        "ports_total": len(ports_summary),
        "affected_ports_count": len(affected_ports),
        "critical_ports_affected": len(critical_affected),
        "ports": ports_summary,
        "data_quality": {
            "null_samples": sys_nulls + sum(p["data_quality"]["null_samples"] for p in ports_summary),
            "counter_resets": sum(p["data_quality"]["counter_resets"] for p in ports_summary),
        },
        "system_series": sys_slice,
    }


class TelemetryProvider(ABC):
    """Contrato único para coleta de telemetria (Sandbox local ou Zabbix Real #8)."""

    provider_name: str = "base"

    @abstractmethod
    def list_switches(self) -> list[dict]:
        ...

    @abstractmethod
    def find_switch(self, target: str) -> dict | None:
        ...

    @abstractmethod
    def get_switch_health(self, target: str, *, window_hours: int = 24) -> dict | None:
        ...

    @abstractmethod
    def list_critical_ports(self, target: str | None = None, *, window_hours: int = 24) -> list[dict]:
        ...

    @abstractmethod
    def get_port_series(self, target: str, port_name: str, *, window_hours: int = 3) -> list[Metric]:
        ...

    def get_triggers(self, target: str | None = None, *, only_problems: bool = True) -> list[dict]:
        """Triggers em problema (padrão: as ativas do switch bruto). O Zabbix sobrescreve com trigger.get."""
        switches = [self.find_switch(target)] if target else [self.find_switch(s["hostname"]) for s in self.list_switches()]
        return [
            {**trig, "in_problem": True, "hosts": [sw["hostname"]]}
            for sw in switches if sw
            for trig in sw.get("active_triggers", [])
        ]

    def get_events(self, target: str, *, window_hours: int = 24) -> list[dict]:
        """Eventos recentes do switch (o sandbox não guarda linha do tempo de eventos)."""
        return []


class SandboxTelemetryProvider(TelemetryProvider):
    """Implementação padrão sobre o parque Cisco simulado com 48h e dados sujos."""

    provider_name = "sandbox_cisco"

    def list_switches(self) -> list[dict]:
        result = []
        for sw in generate_cisco_fleet():
            health = consolidate_switch_health(sw, window_hours=24)
            result.append({
                "hostname": sw["hostname"],
                "ip": sw["ip"],
                "model": sw["model"],
                "role": sw["role"],
                "location": sw["location"],
                "uptime_hours": sw["uptime_hours"],
                "health_status": health["health_status"],
                "health_score": health["health_score"],
                "active_triggers_count": len(sw["active_triggers"]),
                "critical_ports_affected": health["critical_ports_affected"],
            })
        return result

    def find_switch(self, target: str) -> dict | None:
        needle = target.strip().lower()
        for sw in generate_cisco_fleet():
            if sw["hostname"].lower() == needle or sw["ip"].lower() == needle:
                return sw
        # Busca parcial segura por hostname
        for sw in generate_cisco_fleet():
            if needle and needle in sw["hostname"].lower():
                return sw
        return None

    def get_switch_health(self, target: str, *, window_hours: int = 24) -> dict | None:
        sw = self.find_switch(target)
        if sw is None:
            return None
        return consolidate_switch_health(sw, window_hours=window_hours)

    def list_critical_ports(self, target: str | None = None, *, window_hours: int = 24) -> list[dict]:
        switches = [self.find_switch(target)] if target else generate_cisco_fleet()
        alerts: list[dict] = []
        for sw in switches:
            if sw is None:
                continue
            health = consolidate_switch_health(sw, window_hours=window_hours)
            for port in health["ports"]:
                if port["critical"]:
                    alerts.append({
                        "hostname": sw["hostname"],
                        "ip": sw["ip"],
                        "location": sw["location"],
                        **port,
                    })
        alerts.sort(key=lambda item: (0 if item["issues"] else 1, item["hostname"], item["port"]))
        return alerts

    def get_port_series(self, target: str, port_name: str, *, window_hours: int = 3) -> list[Metric]:
        sw = self.find_switch(target)
        if sw is None:
            return []
        for port in sw["ports"]:
            if port["name"].lower() == port_name.strip().lower():
                return [Metric.model_validate(point) for point in port["history_3h"]]
        return []


_ACTIVE_PROVIDER: TelemetryProvider = SandboxTelemetryProvider()


def get_telemetry_provider() -> TelemetryProvider:
    return _ACTIVE_PROVIDER


def set_telemetry_provider(provider: TelemetryProvider) -> None:
    """Permite ao conector Zabbix Real (#8) registrar o provedor ativo."""
    global _ACTIVE_PROVIDER
    _ACTIVE_PROVIDER = provider
