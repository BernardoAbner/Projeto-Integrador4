"""Testes da Etapa 4 C3: Parque Cisco simulado com dados sujos, TelemetryProvider e Chat Operacional (Tool Calling)."""

import json

import httpx
from fastapi.testclient import TestClient

from app.chat import run_operational_chat
from app.fleet import generate_cisco_fleet
from app.main import app
from app.telemetry import SandboxTelemetryProvider, consolidate_switch_health
from app.triggers import infer_trigger_scope


def test_fleet_generation_is_reproducible_and_includes_dirty_data_and_critical_ports():
    fleet = generate_cisco_fleet()
    assert len(fleet) == 12
    assert len(fleet[0]["system_trends_48h"]) == 48

    provider = SandboxTelemetryProvider()
    # Busca por hostname e por IP retorna o mesmo switch
    by_host = provider.get_switch_health("SW-IND-01", window_hours=48)
    by_ip = provider.get_switch_health("10.20.30.1", window_hours=48)
    assert by_host is not None and by_ip is not None
    assert by_host["hostname"] == by_ip["hostname"] == "SW-IND-01"
    assert by_host["health_status"] == "critical"
    assert by_host["critical_ports_affected"] >= 1
    assert by_host["collection_mode"].startswith("trends")
    assert by_host["data_quality"]["null_samples"] >= 1

    # Janela curta (3h) usa modo history detalhado
    short_health = provider.get_switch_health("SW-IND-02", window_hours=3)
    assert short_health["collection_mode"].startswith("history")
    # SW-IND-02 tem reset de contador injetado e continua calculando delta positivo
    crc_port = next(p for p in short_health["ports"] if p["port"] == "Gi1/0/2")
    assert crc_port["stats"]["in_errors_delta"] > 0
    assert crc_port["data_quality"]["counter_resets"] >= 1

    # Switch saudável com ruído benigno não vira falso alarme crítico
    noisy = provider.get_switch_health("SW-DIST-02", window_hours=48)
    assert noisy["health_status"] == "healthy"
    assert noisy["data_quality"]["null_samples"] >= 1


def test_fleet_rest_endpoints():
    client = TestClient(app)
    res = client.get("/api/fleet/switches")
    assert res.status_code == 200
    body = res.json()
    assert body["provider"] == "sandbox_cisco"
    assert len(body["switches"]) == 12

    h = client.get("/api/fleet/switches/10.20.30.1/health?window_hours=48")
    assert h.status_code == 200
    assert h.json()["hostname"] == "SW-IND-01"

    missing = client.get("/api/fleet/switches/SW-INEXISTENTE/health")
    assert missing.status_code == 404
    assert missing.json()["error"] == "switch_not_found"

    rules = client.get("/api/triggers/discovery-rules")
    assert rules.status_code == 200
    assert "net.if.discovery" in rules.json()


def test_lld_trigger_scope_inference():
    ttype, rule, rname = infer_trigger_scope(
        'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.{#SNMPINDEX}],10m,"eq","2")>=3'
    )
    assert ttype == "discovery_prototype"
    assert rule == "net.if.discovery"
    assert rname == "Network interfaces discovery"

    ttype2, rule2, rname2 = infer_trigger_scope(
        'last(/Cisco IOS by SNMP/system.uptime[sysUpTime])<10m'
    )
    assert ttype2 == "normal" and rule2 is None and rname2 is None


def test_operational_chat_tool_calling_anonymizes_and_restores_hostname_and_ip(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "fake-key")
    turn_count = {"n": 0}

    def handler(request):
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "openai/gpt-oss-120b"}]})
        payload = json.loads(request.content)
        serialized = json.dumps(payload["messages"], ensure_ascii=False)
        # Privacidade: hostname real e IP real do parque NUNCA saem para a LLM!
        assert "SW-IND-01" not in serialized
        assert "10.20.30.1" not in serialized
        turn_count["n"] += 1

        if turn_count["n"] == 1:
            assert "tools" in payload
            # Turno 1: LLM pede a tool usando marcador anonimizado HOST_1
            return httpx.Response(200, json={
                "choices": [{
                    "message": {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [{
                            "id": "call_1",
                            "type": "function",
                            "function": {
                                "name": "consultar_saude_switch",
                                "arguments": json.dumps({"target": "HOST_1", "window_hours": 48}),
                            },
                        }],
                    }
                }],
                "usage": {"prompt_tokens": 180, "completion_tokens": 30, "total_tokens": 210},
            })

        # Turno 2: LLM recebe o Pacote de Fatos anonimizado e gera resposta JSON
        tool_msg = next(m for m in payload["messages"] if m["role"] == "tool")
        tool_data = json.loads(tool_msg["content"])
        assert tool_data["found"] is True
        assert tool_data["health_status"] == "critical"
        source_id = tool_data["cisco_sources"][0]["id"]
        final_json = {
            "answer": "O switch HOST_1 (IP_1) apresenta estado crítico nas últimas 48h devido a flapping na porta crítica Gi1/0/4.",
            "severity": "critical",
            "highlights": ["Porta crítica Gi1/0/4 com oscilações repetitivas (possível mau contato)."],
            "recommended_actions": ["Inspecione conector e cabeamento da Gi1/0/4."],
            "cisco_commands": ["show interfaces Gi1/0/4", "show logging", "reload"],
            "source_ids": [source_id],
        }
        return httpx.Response(200, json={
            "choices": [{"message": {"role": "assistant", "content": json.dumps(final_json)}}],
            "usage": {"prompt_tokens": 320, "completion_tokens": 90, "total_tokens": 410},
        })

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = run_operational_chat(
            "Quero ver a saúde do switch SW-IND-01 nos últimos 2 dias",
            window_hours=48,
            client=client,
        )

    assert turn_count["n"] == 2
    assert "SW-IND-01" in result["answer"]
    assert "10.20.30.1" in result["answer"]
    assert result["severity"] == "critical"
    assert result["cisco_commands"][0] == "show interfaces Gi1/0/4"
    assert result["cisco_commands"][2].startswith("!")
    assert result["tools_used"][0]["tool"] == "consultar_saude_switch"
    assert result["facts"]["switch_health"]["hostname"] == "SW-IND-01"
    assert result["transparency"]["total_tokens"] == 620
    assert result["transparency"]["anonymized_counts"]["HOST"] >= 1
    assert result["sources"]
