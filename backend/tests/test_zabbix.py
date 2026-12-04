"""Testes offline do Conector Zabbix Real (Tarefa #8 / C3-S4) com httpx.MockTransport."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.bi import build_bi_summary
from app.main import app
from app.models import Diagnosis, Source
from app.rules import reset_rules_settings
from app.telemetry import SandboxTelemetryProvider, get_telemetry_provider, set_telemetry_provider
from app.zabbix import (
    HISTORY_BUCKET_SECONDS,
    ZabbixClient,
    ZabbixError,
    ZabbixTelemetryProvider,
    clear_incidents,
    normalize_api_url,
)

TOKEN = "zbx-token-super-secreto-123"
NOW = 1_764_806_400  # instante fixo (múltiplo de 3600) para testes reprodutíveis
HIST_START = NOW - 36 * HISTORY_BUCKET_SECONDS
FIRST_HOUR = NOW - 47 * 3600

client = TestClient(app)

HOST = {
    "hostid": "10501", "host": "SW-ZBX-01", "name": "SW-ZBX-01", "status": "0",
    "interfaces": [{"ip": "172.16.0.10", "main": "1", "type": "2"}],
    "inventory": {"model": "Catalyst 9300-48P", "location": "Rack A", "os": "IOS-XE 17.9", "type": "access", "macaddress_a": ""},
}
ITEMS = [
    {"itemid": "1", "key_": "net.if.status[ifOperStatus.10101]", "name": "Interface Gi1/0/1(Uplink Core): Operational status", "value_type": "3"},
    {"itemid": "2", "key_": "net.if.in[ifHCInOctets.10101]", "name": "Interface Gi1/0/1(Uplink Core): Bits received", "value_type": "3"},
    {"itemid": "3", "key_": "net.if.out[ifHCOutOctets.10101]", "name": "Interface Gi1/0/1(Uplink Core): Bits sent", "value_type": "3"},
    {"itemid": "4", "key_": "net.if.in.errors[ifInErrors.10101]", "name": "Interface Gi1/0/1(Uplink Core): Inbound packets with errors", "value_type": "0"},
    {"itemid": "5", "key_": "net.if.status[ifOperStatus.10105]", "name": "Interface Gi1/0/5(Estacao 5): Operational status", "value_type": "3"},
    {"itemid": "6", "key_": "net.if.in[ifHCInOctets.10105]", "name": "Interface Gi1/0/5(Estacao 5): Bits received", "value_type": "3"},
    {"itemid": "7", "key_": "system.cpu.util[cpmCPUTotal5minRev.1]", "name": "CPU utilization", "value_type": "0"},
    {"itemid": "8", "key_": "sensor.temp.value[ciscoEnvMonTemperatureValue.1]", "name": "Temperatura", "value_type": "0"},
    {"itemid": "9", "key_": "system.uptime[sysUpTime.0]", "name": "Uptime", "value_type": "3", "lastvalue": "864000"},
    {"itemid": "99", "key_": "icmpping", "name": "ICMP ping", "value_type": "3"},
]
FLAP_BUCKETS = {10, 20, 30}  # Gi1/0/1 cai 3 vezes nas últimas 3h, sem erros CRC


def _history(value_type: int, itemids: list[str]) -> list[dict]:
    rows = []
    for bucket in range(36):
        clock = HIST_START + bucket * HISTORY_BUCKET_SECONDS + 10
        values = {
            "1": 2 if bucket in FLAP_BUCKETS else 1,
            "2": 150_000_000, "3": 90_000_000, "4": 0.0,
            "5": 1, "6": 40_000_000, "7": 25.0, "8": 41.0,
        }
        for itemid in itemids:
            item = next(i for i in ITEMS if i["itemid"] == itemid)
            if int(item["value_type"]) == value_type and itemid in values:
                rows.append({"itemid": itemid, "clock": str(clock), "value": str(values[itemid])})
    return rows


def _trends(itemids: list[str]) -> list[dict]:
    rows = []
    for hour in range(48):
        clock = FIRST_HOUR + hour * 3600
        for itemid in itemids:
            if itemid == "1":
                low, avg, high = (1, 1.2, 2) if hour in (45, 46) else (1, 1, 1)
            elif itemid in {"2", "6"}:
                low, avg, high = 100e6, 140e6, 180e6
            elif itemid == "3":
                low, avg, high = 80e6, 90e6, 110e6
            elif itemid == "7":
                low, avg, high = 20, 30, 45
            elif itemid == "8":
                low, avg, high = 39, 40, 42
            else:
                low = avg = high = 0
            rows.append({"itemid": itemid, "clock": str(clock), "num": "60",
                         "value_min": str(low), "value_avg": str(avg), "value_max": str(high)})
    return rows


class FakeZabbix:
    """Servidor JSON-RPC falso que responde como um Zabbix 7.x."""

    def __init__(self, *, fail_with: Exception | None = None, api_error: bool = False):
        self.calls: list[dict] = []
        self.fail_with = fail_with
        self.api_error = api_error

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.fail_with:
            raise self.fail_with
        body = json.loads(request.content)
        self.calls.append({"method": body["method"], "params": body["params"],
                           "auth": request.headers.get("Authorization")})
        if self.api_error:
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"],
                                             "error": {"code": -32602, "message": "Invalid params.", "data": "Not authorised."}})
        method, params = body["method"], body["params"]
        result = {
            "apiinfo.version": lambda: "7.0.5",
            "host.get": lambda: [HOST],
            "hostinterface.get": lambda: [{"hostid": "10501", "ip": "172.16.0.10"}],
            "item.get": lambda: ITEMS,
            "history.get": lambda: _history(params["history"], params["itemids"]),
            "trend.get": lambda: _trends(params["itemids"]),
            "problem.get": lambda: [{"eventid": "9001", "objectid": "20001", "severity": "4", "clock": str(NOW - 600),
                                     "name": "Interface Gi1/0/1(Uplink Core): Link down"}],
            "trigger.get": lambda: [{"triggerid": "20001", "description": "Interface Gi1/0/1: Link down",
                                     "priority": "4", "value": "1", "hosts": [{"hostid": "10501", "host": "SW-ZBX-01"}]}],
            "event.get": lambda: [
                {"eventid": "9001", "name": "Interface Gi1/0/1: Link down", "severity": "4", "value": "1", "clock": str(NOW - 600)},
                {"eventid": "9002", "name": "Interface Gi1/0/1: Link down", "severity": "4", "value": "0", "clock": str(NOW - 300)},
            ],
        }[method]()
        return httpx.Response(200, json={"jsonrpc": "2.0", "result": result, "id": body["id"]})

    def methods(self) -> list[str]:
        return [c["method"] for c in self.calls]


def make_provider(fake: FakeZabbix | None = None) -> tuple[ZabbixTelemetryProvider, FakeZabbix]:
    fake = fake or FakeZabbix()
    http = httpx.Client(transport=httpx.MockTransport(fake))
    zbx = ZabbixClient("https://zabbix.exemplo.local/zabbix", TOKEN, client=http)
    return ZabbixTelemetryProvider(zbx, clock=lambda: NOW, cache_seconds=0), fake


@pytest.fixture(autouse=True)
def _restore_state(monkeypatch):
    for var in ("ZABBIX_WEBHOOK_SECRET", "ZABBIX_URL", "ZABBIX_API_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    reset_rules_settings()
    clear_incidents()
    previous = get_telemetry_provider()
    yield
    set_telemetry_provider(previous if isinstance(previous, SandboxTelemetryProvider) else SandboxTelemetryProvider())
    clear_incidents()


@pytest.fixture
def fake_diagnose(monkeypatch):
    def diagnose(*args, **kwargs):
        return Diagnosis(
            summary="Porta crítica oscilando.", probable_cause="Mau contato no cabo.",
            steps=["Inspecionar conector."], powershell="",
            sources=[Source(id="t-1", doc="Manual", section="1", excerpt="Trecho.")], refused=False,
        )
    monkeypatch.setattr("app.pipeline.diagnose", diagnose)


# ------------------------------------------------------------------ cliente / URL

def test_normalize_url_and_bearer_header():
    assert normalize_api_url("https://zbx.local/zabbix/") == "https://zbx.local/zabbix/api_jsonrpc.php"
    assert normalize_api_url("http://zbx/api_jsonrpc.php") == "http://zbx/api_jsonrpc.php"
    with pytest.raises(ValueError):
        normalize_api_url("ftp://zbx")
    provider, fake = make_provider()
    assert provider.ping() == "7.0.5"
    provider.get_triggers()
    assert fake.calls[0]["auth"] is None                     # apiinfo.version não leva token
    assert fake.calls[-1]["auth"] == f"Bearer {TOKEN}"


# ------------------------------------------------------------------ history.get (<= 3h)

def test_history_window_maps_to_health_and_triggers_preventive_rule():
    provider, fake = make_provider()
    health = provider.get_switch_health("SW-ZBX-01", window_hours=3)
    assert health["hostname"] == "SW-ZBX-01" and health["ip"] == "172.16.0.10"
    assert health["collection_mode"].startswith("history")
    assert {"item.get", "history.get", "trend.get", "problem.get"} <= set(fake.methods())
    history_types = sorted(c["params"]["history"] for c in fake.calls if c["method"] == "history.get")
    assert history_types == [0, 3]                           # float e unsigned consultados separadamente

    uplink = next(p for p in health["ports"] if p["port"] == "Gi1/0/1")
    assert uplink["critical"] is True                        # alias "Uplink Core" casa com o padrão crítico
    assert uplink["stats"]["flaps_count"] == 3
    assert uplink["stats"]["in_errors_delta"] == 0
    assert uplink["preventive_rule"]["rule_id"] == "flapping_porta_critica"
    assert uplink["stats"]["in_mbps_max"] == 150.0           # bps -> Mbps

    estacao = next(p for p in health["ports"] if p["port"] == "Gi1/0/5")
    assert estacao["critical"] is False and estacao["issues"] == []
    assert health["system_stats"]["cpu_max_pct"] == 30.0
    assert health["uptime_hours"] == 240.0


def test_port_series_returns_metrics_for_detector():
    provider, _ = make_provider()
    series = provider.get_port_series("SW-ZBX-01", "Gi1/0/1")
    assert len(series) == 36
    assert [m.t for m in series if m.oper_status == "down"] == sorted(FLAP_BUCKETS)
    assert provider.get_port_series("SW-ZBX-01", "Gi9/9/9") == []


# ------------------------------------------------------------------ trend.get (> 3h)

def test_trend_window_counts_hourly_flaps():
    provider, fake = make_provider()
    health = provider.get_switch_health("172.16.0.10", window_hours=48)   # busca por IP
    trend_call = next(c for c in fake.calls if c["method"] == "trend.get")
    assert trend_call["params"]["time_from"] == FIRST_HOUR
    assert health["collection_mode"].startswith("trends")
    uplink = next(p for p in health["ports"] if p["port"] == "Gi1/0/1")
    assert uplink["stats"]["flaps_count"] == 2               # horas 45 e 46 tiveram up e down
    assert uplink["data_source"] == "trends"


# ------------------------------------------------------------------ problem.get / trigger.get / event.get

def test_problem_get_becomes_active_triggers():
    provider, _ = make_provider()
    health = provider.get_switch_health("SW-ZBX-01")
    assert health["active_triggers"] == [{
        "trigger_id": "20001", "name": "Interface Gi1/0/1(Uplink Core): Link down",
        "severity": "high", "port": "Gi1/0/1", "critical_port": True,
    }]
    assert health["health_status"] == "critical"


def test_trigger_get_feeds_fleet_list_and_bi():
    provider, fake = make_provider()
    switches = provider.list_switches()
    assert switches[0]["hostname"] == "SW-ZBX-01"
    assert switches[0]["health_status"] == "critical"
    assert "trigger.get" in fake.methods()
    triggers = provider.get_triggers("SW-ZBX-01")
    assert triggers[0]["severity"] == "high" and triggers[0]["in_problem"] is True

    set_telemetry_provider(provider)
    summary = build_bi_summary("all", window_hours=24)
    assert summary["kpis"]["critical_count"] == 1


def test_event_get_timeline():
    provider, fake = make_provider()
    events = provider.get_events("SW-ZBX-01", window_hours=6)
    assert [e["status"] for e in events] == ["PROBLEM", "RESOLVED"]
    call = next(c for c in fake.calls if c["method"] == "event.get")
    assert call["params"]["time_from"] == NOW - 6 * 3600


# ------------------------------------------------------------------ erros / timeout -> 502

def test_zabbix_timeout_returns_502_without_leaking_token():
    provider, _ = make_provider(FakeZabbix(fail_with=httpx.ReadTimeout("timeout")))
    with pytest.raises(ZabbixError):
        provider.get_switch_health("SW-ZBX-01")
    set_telemetry_provider(provider)
    response = client.get("/api/fleet/switches/SW-ZBX-01/health")
    assert response.status_code == 502
    assert response.json()["error"] == "zabbix_unavailable"
    assert TOKEN not in response.text


def test_zabbix_api_error_returns_502():
    provider, _ = make_provider(FakeZabbix(api_error=True))
    set_telemetry_provider(provider)
    response = client.get("/api/fleet/switches")
    assert response.status_code == 502
    assert response.json()["error"] == "zabbix_api_error"
    assert TOKEN not in response.text


# ------------------------------------------------------------------ alternância Sandbox / Zabbix

def test_source_switch_requires_configuration(monkeypatch):
    assert client.get("/api/telemetry/source").json()["active"] == "sandbox"
    response = client.put("/api/telemetry/source", json={"source": "zabbix"})
    assert response.status_code == 422
    assert response.json()["error"] == "zabbix_not_configured"

    monkeypatch.setenv("ZABBIX_URL", "https://zabbix.exemplo.local")
    monkeypatch.setenv("ZABBIX_API_TOKEN", TOKEN)
    provider, _ = make_provider()
    monkeypatch.setattr(ZabbixTelemetryProvider, "from_env", classmethod(lambda cls, **kw: provider))
    response = client.put("/api/telemetry/source", json={"source": "zabbix"})
    assert response.status_code == 200
    assert response.json()["active"] == "zabbix"
    assert client.get("/api/fleet/switches").json()["provider"] == "zabbix"
    assert client.put("/api/telemetry/source", json={"source": "sandbox"}).json()["active"] == "sandbox"
    assert client.put("/api/telemetry/source", json={"source": "outro"}).status_code == 422


# ------------------------------------------------------------------ webhook

ALERT = {
    "host": "SW-IND-01", "ip": "10.20.30.1", "trigger_id": "cisco-link-flapping",
    "trigger_name": "Interface Gi1/0/4: Link flapping / oscilação repetitiva",
    "severity": "High", "item_key": "net.if.status[ifOperStatus.4]", "event_id": "777",
}


def test_webhook_accepts_alert_and_runs_diagnosis(fake_diagnose):
    response = client.post("/api/webhooks/zabbix", json=ALERT)
    assert response.status_code == 200
    body = response.json()
    assert body["accepted"] is True and body["status"] == "queued"

    incidents = client.get("/api/incidents").json()["incidents"]
    incident = incidents[0]
    assert incident["incident_id"] == body["incident_id"]
    assert incident["status"] == "diagnosed"                 # tarefa em segundo plano já executou
    assert incident["severity"] == "high"
    assert incident["critical_port"] is True
    assert incident["rule_alerts"][0]["rule_id"] == "flapping_porta_critica"
    assert incident["diagnosis"]["summary"] == "Porta crítica oscilando."
    assert incident["sources"]                               # RAG Cisco consultado


def test_webhook_resolved_alert_is_only_recorded(fake_diagnose):
    response = client.post("/api/webhooks/zabbix", json={**ALERT, "status": "RESOLVED"})
    assert response.status_code == 200
    assert response.json()["status"] == "resolved"
    assert client.get("/api/incidents").json()["incidents"][0]["status"] == "resolved"


def test_webhook_secret_is_enforced(monkeypatch, fake_diagnose):
    monkeypatch.setenv("ZABBIX_WEBHOOK_SECRET", "segredo-webhook")
    assert client.post("/api/webhooks/zabbix", json=ALERT).status_code == 401
    wrong = client.post("/api/webhooks/zabbix", json=ALERT, headers={"X-Webhook-Token": "errado"})
    assert wrong.status_code == 401
    assert wrong.json()["error"] == "unauthorized"
    # Sem token, nem um corpo inválido chega a ser validado.
    assert client.post("/api/webhooks/zabbix", json={}).status_code == 401
    ok = client.post("/api/webhooks/zabbix", json=ALERT, headers={"X-Webhook-Token": "segredo-webhook"})
    assert ok.status_code == 200


@pytest.mark.parametrize("payload", [
    {k: v for k, v in ALERT.items() if k != "trigger_name"},
    {**ALERT, "severity": "apocalipse"},
    {**ALERT, "ip": "999.1.1.1"},
    {**ALERT, "status": "talvez"},
    {**ALERT, "host": ""},
])
def test_webhook_invalid_payload_returns_422(payload):
    response = client.post("/api/webhooks/zabbix", json=payload)
    assert response.status_code == 422
    assert response.json()["error"] == "validation_error"


def test_webhook_invalid_json_returns_422():
    response = client.post("/api/webhooks/zabbix", content="{quebrado", headers={"Content-Type": "application/json"})
    assert response.status_code == 422
