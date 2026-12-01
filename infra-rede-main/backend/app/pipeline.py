"""Pipeline compartilhado pela rota HTTP e pelo eval, sem estado por requisição."""

from app.detector import detect
from app.diagnose import diagnose
from app.models import DiagnoseResponse, Metric


def run_pipeline(metrics: list[Metric], *, context=None, query=None, usage=None) -> DiagnoseResponse:
    metrics = [metric if isinstance(metric, Metric) else Metric.model_validate(metric) for metric in metrics]
    anomaly = detect(metrics)
    diagnosis = None
    if anomaly.detected:
        diagnosis = diagnose(metrics, anomaly, context=context, query=query, usage=usage)
    return DiagnoseResponse(metrics=metrics, anomaly=anomaly, diagnosis=diagnosis)
