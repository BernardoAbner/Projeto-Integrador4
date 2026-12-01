import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import Diagnosis, Source
from app.diagnose import DiagnosisError


@pytest.fixture(autouse=True)
def fake_diagnose(monkeypatch):
    def diagnose(*args, **kwargs):
        return Diagnosis(
            summary="Falha na porta identificada.", probable_cause="Falha de rede.",
            steps=["Verifique os contadores."],
            powershell="# Revise antes de executar\nGet-NetAdapterStatistics",
            sources=[Source(id="test-1", doc="Manual de teste", section="1", excerpt="Contadores da porta.")],
            refused=False,
        )
    monkeypatch.setattr("app.pipeline.diagnose", diagnose)


client = TestClient(app)
SCENARIO_IDS = [
    "link_flapping", "crc_errors", "bandwidth_saturation", "broadcast_storm",
]


def test_list_scenarios():
    response = client.get("/api/scenarios")
    assert response.status_code == 200
    scenarios = response.json()
    assert [scenario["id"] for scenario in scenarios] == SCENARIO_IDS
    assert all(set(s) == {"id", "name", "description"} for s in scenarios)
    assert all(s["name"] and s["description"] for s in scenarios)


@pytest.mark.parametrize("scenario_id", SCENARIO_IDS)
def test_diagnose_contract_and_scenario_signal(scenario_id):
    response = client.post("/api/diagnose", json={"scenario_id": scenario_id})
    assert response.status_code == 200
    result = response.json()
    assert set(result) == {"metrics", "anomaly", "diagnosis"}
    metrics = result["metrics"]
    assert len(metrics) == 60
    assert [m["t"] for m in metrics] == list(range(60))
    expected_fields = {
        "t", "in_mbps", "out_mbps", "in_errors", "out_discards",
        "broadcast_pps", "oper_status",
    }
    assert all(set(m) == expected_fields for m in metrics)
    assert all(m["oper_status"] in {"up", "down"} for m in metrics)
    assert all(m[k] >= 0 for m in metrics for k in expected_fields - {"oper_status"})
    anomaly = result["anomaly"]
    assert set(anomaly) == {"detected", "score", "points", "source"}
    assert anomaly["detected"] is True
    assert anomaly["source"] == "fallback"
    assert 0 <= anomaly["score"] <= 1
    assert anomaly["points"]
    assert all(0 <= i < len(metrics) for i in anomaly["points"])
    for i in anomaly["points"]:
        metric = metrics[i]
        if scenario_id == "link_flapping":
            assert metric["oper_status"] == "down"
            assert metric["in_mbps"] == metric["out_mbps"] == 0
        elif scenario_id == "crc_errors":
            assert metric["in_errors"] > metrics[i - 1]["in_errors"]
        elif scenario_id == "bandwidth_saturation":
            assert metric["in_mbps"] >= 970
            assert metric["out_discards"] > metrics[i - 1]["out_discards"]
        else:
            assert metric["broadcast_pps"] >= 50000
    assert metrics[0]["oper_status"] == metrics[-1]["oper_status"] == "up"
    assert metrics[-1]["in_mbps"] < 200
    assert metrics[-1]["broadcast_pps"] < 100
    diagnosis = result["diagnosis"]
    assert set(diagnosis) == {
        "summary", "probable_cause", "steps", "powershell", "sources", "refused",
    }
    assert diagnosis["summary"]
    assert diagnosis["probable_cause"] and diagnosis["steps"]
    assert "Revise antes de executar" in diagnosis["powershell"]
    assert diagnosis["sources"]
    assert diagnosis["refused"] is False
    # Requisições repetidas não acumulam contadores nem compartilham estado mutável.
    assert client.post("/api/diagnose", json={"scenario_id": scenario_id}).json() == result


@pytest.mark.parametrize("body", [
    {}, None, [], "crc_errors", {"scenario_id": None}, {"scenario_id": 123},
    {"scenario_id": True}, {"scenario_id": ""},
    {"scenario_id": "crc_errors", "unexpected": "value"},
])
def test_invalid_body(body):
    response = client.post("/api/diagnose", json=body)
    assert response.status_code == 422
    error = response.json()
    assert set(error) == {"error", "fields"}
    assert error["error"] == "validation_error"
    assert isinstance(error["fields"], dict) and error["fields"]


def test_malformed_json():
    response = client.post(
        "/api/diagnose", content='{"scenario_id":',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert response.json()["error"] == "validation_error"
    assert response.json()["fields"]


def test_unknown_scenario():
    response = client.post("/api/diagnose", json={"scenario_id": "unknown"})
    assert response.status_code == 422
    assert response.json() == {
        "error": "invalid_scenario",
        "fields": {"scenario_id": "Cenário desconhecido."},
    }


def test_openapi_documents_the_contract():
    schema = client.get("/openapi.json").json()
    responses = schema["paths"]["/api/diagnose"]["post"]["responses"]
    assert responses["200"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/DiagnoseResponse",
    }
    assert responses["422"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/ErrorResponse",
    }


@pytest.mark.parametrize("code,status", [
    ("llm_rate_limited", 429), ("llm_unavailable", 502),
    ("llm_invalid_response", 502),
])
def test_llm_error_contract(monkeypatch, code, status):
    def fail(*args, **kwargs):
        raise DiagnosisError(code, status)
    monkeypatch.setattr("app.pipeline.diagnose", fail)
    response = client.post("/api/diagnose", json={"scenario_id": "crc_errors"})
    assert response.status_code == status
    assert response.json() == {"error": code, "fields": {}}


def test_refusal_keeps_200_contract(monkeypatch):
    def refuse(*args, **kwargs):
        return Diagnosis(summary="Base sem cobertura.", probable_cause="", steps=[],
                         powershell="", sources=[], refused=True)
    monkeypatch.setattr("app.pipeline.diagnose", refuse)
    response = client.post("/api/diagnose", json={"scenario_id": "crc_errors"})
    assert response.status_code == 200
    assert response.json()["diagnosis"] == {
        "summary": "Base sem cobertura.", "probable_cause": "", "steps": [],
        "powershell": "", "sources": [], "refused": True,
    }
