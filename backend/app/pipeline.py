"""Pipeline compartilhado pela rota HTTP e pelo eval, sem estado por requisição."""

from app.detector import RuleConfig, detect_detailed
from app.diagnose import LLMConfig, diagnose
from app.models import DiagnoseResponse, Metric
from app.rag import metric_query


def run_pipeline(
    metrics: list[Metric],
    *,
    snmp_rows: list[dict[str, float]] | None = None,
    rules_config: RuleConfig | None = None,
    context=None,
    query=None,
    usage=None,
    llm_config: LLMConfig | None = None,
) -> DiagnoseResponse:
    metrics = [metric if isinstance(metric, Metric) else Metric.model_validate(metric) for metric in metrics]
    anomaly, details = detect_detailed(metrics, snmp_rows=snmp_rows, rules_config=rules_config)
    if usage is not None:
        usage["predicted_class"] = details.get("predicted_class")
        usage["rule_alerts"] = details.get("rule_alerts", [])
    diagnosis = None
    if anomaly.detected:
        effective_query = query
        if effective_query is None and details.get("predicted_class"):
            effective_query = metric_query(metrics, pi3_class=details["predicted_class"])
        kwargs = {"context": context, "query": effective_query, "usage": usage}
        if llm_config is not None:
            kwargs["llm_config"] = llm_config
        diagnosis = diagnose(metrics, anomaly, **kwargs)
    return DiagnoseResponse(metrics=metrics, anomaly=anomaly, diagnosis=diagnosis)
