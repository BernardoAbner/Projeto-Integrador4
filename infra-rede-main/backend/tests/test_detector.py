import pytest

from app.detector import detect, initialize_detector
from app.scenarios import SCENARIOS, emulate_metrics


@pytest.mark.parametrize("scenario_id", SCENARIOS)
def test_detects_each_failure(scenario_id):
    anomaly = detect(emulate_metrics(scenario_id))
    assert anomaly.detected
    assert anomaly.source == "fallback"
    assert anomaly.points
    assert set(anomaly.points) <= set(range(20, 35))
    assert 0 <= anomaly.score <= 1


def test_normal_and_empty_do_not_raise_false_alarm():
    for metrics in [emulate_metrics("normal"), []]:
        anomaly = detect(metrics)
        assert not anomaly.detected
        assert anomaly.points == []


def test_training_and_results_are_reproducible():
    before = detect(emulate_metrics("crc_errors"))
    initialize_detector.cache_clear()
    assert detect(emulate_metrics("crc_errors")) == before


def test_counter_reset_does_not_create_negative_or_false_error():
    metrics = emulate_metrics("normal")
    for metric in metrics:
        metric.in_errors = 100 if metric.t < 20 else 0
        metric.out_discards = 100 if metric.t < 20 else 0
    assert not detect(metrics).detected
