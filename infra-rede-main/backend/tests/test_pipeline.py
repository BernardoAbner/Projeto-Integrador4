from app.models import Diagnosis
from app.pipeline import run_pipeline
from app.scenarios import emulate_metrics


def test_no_anomaly_skips_llm(monkeypatch):
    def unexpected(*args, **kwargs):
        raise AssertionError("LLM não deve receber métricas normais")
    monkeypatch.setattr("app.pipeline.diagnose", unexpected)
    response = run_pipeline(emulate_metrics("normal"))
    assert not response.anomaly.detected
    assert response.diagnosis is None


def test_pipeline_forwards_request_only_data_and_usage(monkeypatch):
    metrics = emulate_metrics("crc_errors")
    context = {"host": "switch-test", "interface": "Gi1/0/1"}
    usage = {}
    def fake(received, anomaly, **kwargs):
        assert received == metrics
        assert anomaly.detected
        assert kwargs["context"] is context
        assert kwargs["query"] == "CRC na interface"
        assert kwargs["usage"] is usage
        usage.update(total_tokens=123, retrieved_ids=["rfc3635-3"])
        return Diagnosis(summary="CRC", probable_cause="Cabo", steps=[],
                         powershell="", sources=[], refused=True)
    monkeypatch.setattr("app.pipeline.diagnose", fake)
    response = run_pipeline([m.model_dump() for m in metrics], context=context,
                            query="CRC na interface", usage=usage)
    assert response.diagnosis.refused
    assert usage["total_tokens"] == 123
