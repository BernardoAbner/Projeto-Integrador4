"""Testes da Etapa 2 C3: integração do modelo Random Forest do PI III e hook de regras."""

import warnings

import pytest
from fastapi.testclient import TestClient

from app.detector import (
    PI3_FEATURES,
    RuleAlert,
    RuleConfig,
    clear_custom_rules,
    detect,
    detect_detailed,
    load_pi3_model,
    register_rule,
)
from app.main import app
from app.models import Diagnosis, Source
from app.scenarios import emulate_metrics, load_pi3_scenario


def test_pi3_model_loads_without_sklearn_version_warnings():
    load_pi3_model.cache_clear()
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        bundle = load_pi3_model()
    assert bundle is not None
    assert bundle["metadata"]["algorithm"] == "RandomForestClassifier"
    assert bundle["metadata"]["features"] == PI3_FEATURES
    assert len(bundle["metadata"]["classes"]) == 8
    assert bundle["metadata"]["metrics"]["accuracy"] >= 0.999
    assert not [w for w in caught if "InconsistentVersionWarning" in type(w.message).__name__]


@pytest.mark.parametrize("scenario_id,expected_class", [
    ("pi3_packet_burst", "sign_b"),
    ("pi3_input_discards", "sign_f"),
    ("pi3_traffic_surge", "sign_g"),
])
def test_pi3_detects_real_industrial_anomalies(scenario_id, expected_class):
    metrics, snmp_rows = load_pi3_scenario(scenario_id)
    anomaly, details = detect_detailed(metrics, snmp_rows=snmp_rows)
    assert anomaly.source == "pi3"
    assert anomaly.detected is True
    assert anomaly.score >= 0.9
    assert len(anomaly.points) >= 10
    assert details["predicted_class"] == expected_class


def test_pi3_normal_baseline_does_not_trigger_false_alarm():
    metrics, snmp_rows = load_pi3_scenario("pi3_normal")
    anomaly, details = detect_detailed(metrics, snmp_rows=snmp_rows)
    assert anomaly.source == "pi3"
    assert anomaly.detected is False
    assert anomaly.points == []
    assert details["predicted_class"] == "normal"


def test_custom_rule_hook_merges_alerts_for_samuel_extension_point():
    clear_custom_rules()
    try:
        def sample_flapping_rule(metrics, config: RuleConfig):
            downs = [m.t for m in metrics if m.oper_status == "down"]
            if len(downs) >= config.flapping_threshold:
                return [RuleAlert("flapping_preventivo", "high", "Possível mau contato.", downs)]
            return []

        register_rule(sample_flapping_rule)
        metrics = emulate_metrics("normal")
        for idx in (10, 12, 14):
            metrics[idx].oper_status = "down"
        anomaly, details = detect_detailed(metrics, rules_config=RuleConfig(flapping_threshold=3))
        assert anomaly.detected is True
        assert {10, 12, 14}.issubset(set(anomaly.points))
        assert details["rule_alerts"][0]["rule_id"] == "flapping_preventivo"
    finally:
        clear_custom_rules()


def test_api_scenarios_include_pi3_and_diagnose_routes(monkeypatch):
    def fake_diagnose(*args, **kwargs):
        return Diagnosis(
            summary="Sobrecarga SNMP industrial detectada pelo modelo PI III.",
            probable_cause="Rajada de pacotes ou saturação de buffers na porta.",
            steps=["Verifique contadores da interface."],
            powershell="# Revise antes de executar\nGet-NetAdapterStatistics",
            sources=[Source(id="cisco-broadcast", doc="Cisco", section="Buffers", excerpt="Trecho.")],
            refused=False,
        )

    monkeypatch.setattr("app.pipeline.diagnose", fake_diagnose)
    client = TestClient(app)

    # Sem include_pi3 mantém contrato C2 (4 cenários).
    assert len(client.get("/api/scenarios").json()) == 4
    # Com include_pi3 inclui os cenários reais do PI III.
    all_scenarios = client.get("/api/scenarios?include_pi3=true").json()
    ids = {s["id"] for s in all_scenarios}
    assert {"pi3_packet_burst", "pi3_input_discards", "pi3_traffic_surge", "pi3_normal"} <= ids

    # POST /api/diagnose com cenário PI III retorna source='pi3'.
    res = client.post("/api/diagnose", json={"scenario_id": "pi3_input_discards"})
    assert res.status_code == 200
    body = res.json()
    assert body["anomaly"]["source"] == "pi3"
    assert body["anomaly"]["detected"] is True
    assert body["diagnosis"] is not None

    # Cenário normal do PI III não chama LLM.
    res_normal = client.post("/api/diagnose", json={"scenario_id": "pi3_normal"})
    assert res_normal.status_code == 200
    assert res_normal.json()["anomaly"]["source"] == "pi3"
    assert res_normal.json()["anomaly"]["detected"] is False
    assert res_normal.json()["diagnosis"] is None

    # POST /api/diagnose/snmp aceita linhas SNMP brutas (15 features).
    _, snmp_rows = load_pi3_scenario("pi3_traffic_surge")
    res_snmp = client.post(
        "/api/diagnose/snmp",
        json={"rows": snmp_rows[:35], "device": "SW-IND-01", "interface": "Gi1/0/5"},
    )
    assert res_snmp.status_code == 200
    assert res_snmp.json()["anomaly"]["source"] == "pi3"
    assert res_snmp.json()["anomaly"]["detected"] is True

    # Payload incompleto retorna 422 validation_error padronizado.
    bad = client.post("/api/diagnose/snmp", json={"rows": [{"ifHCInOctets": 100}]})
    assert bad.status_code == 422
    assert bad.json()["error"] == "validation_error"

    # /health confirma pi3_model_ready=True.
    assert client.get("/health").json()["pi3_model_ready"] is True
