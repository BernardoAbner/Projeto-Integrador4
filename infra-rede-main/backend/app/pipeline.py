"""Pipeline compartilhado pela rota HTTP e pelo eval, sem estado por requisição."""

from app.detector import detect
from app.diagnose import LLMConfig, diagnose
from app.models import DiagnoseResponse, Metric


def run_pipeline(metrics: list[Metric], *, context=None, query=None, usage=None,
                 llm_config: LLMConfig | None = None) -> DiagnoseResponse:
    metrics = [metric if isinstance(metric, Metric) else Metric.model_validate(metric) for metric in metrics]
    anomaly = detect(metrics)
    diagnosis = None
    if anomaly.detected:
        kwargs = {"context": context, "query": query, "usage": usage}
        if llm_config is not None:
            kwargs["llm_config"] = llm_config
        diagnosis = diagnose(metrics, anomaly, **kwargs)
    return DiagnoseResponse(metrics=metrics, anomaly=anomaly, diagnosis=diagnosis)
