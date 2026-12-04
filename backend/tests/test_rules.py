"""Testes das regras preventivas de mau contato físico (Tarefa #4 / C3-S1)."""

import pytest
from fastapi.testclient import TestClient

from app.detector import detect_detailed
from app.main import app
from app.rules import (
    RULE_CRITICAL_PORT,
    RULE_FLAPPING,
    PreventiveRulesUpdate,
    densest_window,
    flap_event_indices,
    flapping_rule,
    reset_rules_settings,
    rule_config_for,
    update_rules_settings,
)
from app.scenarios import emulate_metrics
from app.telemetry import get_telemetry_provider

client = TestClient(app)


@pytest.fixture(autouse=True)
def _default_rules():
    reset_rules_settings()
    yield
    reset_rules_settings()


def _with_flaps(down_indices):
    """Telemetria normal (sem CRC) com quedas pontuais nos índices informados."""
    metrics = emulate_metrics("normal")
    for idx in down_indices:
        metrics[idx].oper_status = "down"
        metrics[idx].in_mbps = metrics[idx].out_mbps = 0
    assert all(m.in_errors == 0 for m in metrics)
    return metrics


# (a) 3 flaps sem CRC disparam alerta preventivo
def test_three_flaps_without_crc_trigger_preventive_alert():
    metrics = _with_flaps([10, 15, 20])
    alerts = flapping_rule(metrics, rule_config_for())
    assert len(alerts) == 1
    assert alerts[0].rule_id == RULE_FLAPPING
    assert alerts[0].severity == "high"
    assert "sem erros CRC" in alerts[0].message
    assert alerts[0].points == [10, 15, 20]


def test_preventive_alert_marks_anomaly_even_when_model_is_quiet():
    anomaly, details = detect_detailed(_with_flaps([10, 15, 20]))
    assert anomaly.detected is True
    assert {10, 15, 20} <= set(anomaly.points)
    assert details["rule_alerts"][0]["rule_id"] == RULE_FLAPPING


# (b) 1 flap em porta crítica dispara alerta prioritário
def test_single_flap_on_critical_port_is_top_priority():
    metrics = _with_flaps([30])
    alerts = flapping_rule(metrics, rule_config_for(critical_port=True))
    assert len(alerts) == 1
    assert alerts[0].rule_id == RULE_CRITICAL_PORT
    assert alerts[0].severity == "critical"
    assert alerts[0].points == [30]


# (c) 1 flap isolado em porta comum não gera falso positivo
def test_single_flap_on_common_port_is_not_a_false_positive():
    metrics = _with_flaps([30])
    assert flapping_rule(metrics, rule_config_for(critical_port=False)) == []
    assert detect_detailed(metrics)[1]["rule_alerts"] == []


def test_flaps_spread_beyond_window_do_not_alert():
    update_rules_settings(PreventiveRulesUpdate(window_minutes=10))
    # 3 quedas, mas espaçadas 20 amostras (1 amostra = 1 min): nunca 3 em 10 min.
    metrics = _with_flaps([5, 25, 45])
    assert flapping_rule(metrics, rule_config_for()) == []
    # As mesmas 3 quedas concentradas em 6 min disparam.
    assert flapping_rule(_with_flaps([5, 8, 11]), rule_config_for())


def test_disabled_rules_do_not_alert():
    update_rules_settings(PreventiveRulesUpdate(enabled=False))
    assert flapping_rule(_with_flaps([10, 15, 20]), rule_config_for(critical_port=True)) == []


def test_helpers_count_only_up_to_down_transitions():
    statuses = ["up", "down", "down", "up", "down", "up", "up"]
    assert flap_event_indices(statuses) == [1, 4]
    assert densest_window([1, 4, 30], 10).count == 2
    assert densest_window([], 10).count == 0


def test_rules_api_get_and_put():
    response = client.get("/api/rules")
    assert response.status_code == 200
    assert response.json()["settings"] == {
        "enabled": True, "flapping_threshold": 3, "window_minutes": 1440, "critical_min_flaps": 1,
    }
    response = client.put("/api/rules", json={"flapping_threshold": 4, "window_minutes": 10})
    assert response.status_code == 200
    assert response.json()["settings"]["flapping_threshold"] == 4
    assert client.get("/api/rules").json()["settings"]["window_minutes"] == 10


@pytest.mark.parametrize("payload", [
    {"flapping_threshold": 1},
    {"window_minutes": 0},
    {"desconhecido": True},
    {"flapping_threshold": 2, "critical_min_flaps": 3},
])
def test_rules_api_rejects_invalid_payload(payload):
    response = client.put("/api/rules", json=payload)
    assert response.status_code == 422
    assert set(response.json()) == {"error", "fields"}


def test_fleet_and_bi_use_configured_rule():
    provider = get_telemetry_provider()
    health = provider.get_switch_health("SW-IND-01", window_hours=3)
    port = next(p for p in health["ports"] if p["port"] == "Gi1/0/4")
    assert port["preventive_rule"]["rule_id"] == RULE_CRITICAL_PORT
    assert port["severity"] == "critical"

    # Desligando as regras, a porta deixa de ser marcada por flapping.
    client.put("/api/rules", json={"enabled": False})
    health = provider.get_switch_health("SW-IND-01", window_hours=3)
    port = next(p for p in health["ports"] if p["port"] == "Gi1/0/4")
    assert port["preventive_rule"] is None
    assert not any("flapping" in issue for issue in port["issues"])
