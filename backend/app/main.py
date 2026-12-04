from contextlib import asynccontextmanager
import os
import time
from urllib.parse import quote

from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse

from app.models import (
    ChatRequest,
    DiagnoseRequest,
    DiagnoseResponse,
    EnrichedDiagnoseResponse,
    ErrorResponse,
    NotificationSendRequest,
    Scenario,
    SnmpDiagnoseRequest,
    TransparencyMeta,
    TriggerConfirmRequest,
    TriggerCreateRequest,
    TriggerProposeRequest,
    TriggerTranslateRequest,
    TelemetrySourceRequest,
    TriggerUpdateRequest,
    UploadDiagnoseResponse,
    ZabbixWebhookPayload,
)
from app.scenarios import (
    SCENARIOS,
    emulate_metrics,
    is_pi3_scenario,
    list_all_scenarios,
    load_pi3_scenario,
    snmp_rows_to_metrics,
)
from app.bi import build_bi_summary
from app.chat import run_operational_chat
from app.detector import initialize_detector, load_pi3_model
from app.diagnose import (
    DEFAULT_MODEL,
    LLM_PROVIDER_ALLOWLIST,
    DiagnosisError,
    clear_usage_log,
    get_usage_summary,
    llm_config_from_headers,
    probe_llm_connection,
    suggest_cisco_commands,
)
from app.notifications import send_notification
from app.rules import PreventiveRulesUpdate, get_rules_settings, rule_config_for, update_rules_settings
from app.upload import (
    MAX_UPLOAD_BYTES,
    UploadError,
    cli_query,
    cli_signals_to_metrics,
    parse_cli_output,
    parse_telemetry_file,
    template_csv,
)
from app.pipeline import run_pipeline
from app.rag import retrieve
from app.telemetry import SandboxTelemetryProvider, get_telemetry_provider, set_telemetry_provider
from app.zabbix import (
    ZabbixError,
    ZabbixTelemetryProvider,
    list_incidents,
    port_from_trigger,
    record_incident,
    update_incident,
    webhook_secret_ok,
)
from app.triggers import (
    CISCO_DISCOVERY_RULES,
    confirm_proposal,
    create_trigger,
    delete_trigger,
    list_triggers,
    propose_trigger_action,
    translate_trigger,
    update_trigger,
)

APP_VERSION = "0.3.0"
DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS)
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def zabbix_configured() -> bool:
    return bool(os.getenv("ZABBIX_URL") and os.getenv("ZABBIX_API_TOKEN"))


def activate_telemetry_source(source: str) -> str:
    """Troca o provedor ativo (Sandbox padrão ↔ Zabbix Real). Retorna o provider_name."""
    if source == "zabbix":
        provider = ZabbixTelemetryProvider.from_env()
        provider.ping()  # falha cedo (502) se o Zabbix estiver inacessível
    else:
        provider = SandboxTelemetryProvider()
    set_telemetry_provider(provider)
    return provider.provider_name


@asynccontextmanager
async def lifespan(_app: FastAPI):
    initialize_detector()
    if os.getenv("TELEMETRY_SOURCE", "sandbox").lower() == "zabbix" and zabbix_configured():
        try:
            activate_telemetry_source("zabbix")
        except (ZabbixError, ValueError):
            # Deploy público segue no Sandbox se o Zabbix não responder na subida.
            set_telemetry_provider(SandboxTelemetryProvider())
    yield


app = FastAPI(
    title="WiseNet AI — Observabilidade e Diagnóstico Cisco IOS",
    version=APP_VERSION,
    description="Observabilidade e diagnóstico Cisco IOS com ML do PI III, RAG, Tool Calling e Zabbix.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Content-Type",
        "Authorization",
        "X-LLM-Provider",
        "X-LLM-Model",
        "X-LLM-Api-Key",
        "X-Webhook-Token",
    ],
    expose_headers=["X-LLM-Error-Detail"],
)


@app.exception_handler(DiagnosisError)
async def diagnosis_error(_request: Request, exc: DiagnosisError):
    headers = {}
    if exc.detail:
        headers["X-LLM-Error-Detail"] = quote(str(exc.detail)[:300], safe="")
    return JSONResponse(status_code=exc.status_code, content={"error": exc.code, "fields": {}}, headers=headers)


@app.exception_handler(ZabbixError)
async def zabbix_error(_request: Request, exc: ZabbixError):
    return JSONResponse(status_code=502, content={"error": exc.code, "fields": {"zabbix": exc.detail[:200]}})


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError):
    fields = {
        ".".join(str(part) for part in error["loc"]): error["msg"]
        for error in exc.errors()
    }
    return JSONResponse(
        status_code=422, content={"error": "validation_error", "fields": fields},
    )


@app.get("/health")
def health():
    initialize_detector()
    return {
        "status": "ok",
        "service": "wisenet-ai",
        "version": APP_VERSION,
        "detector_ready": True,
        "pi3_model_ready": load_pi3_model() is not None,
        "llm_configured": bool(os.getenv("GROQ_API_KEY")),
    }


@app.get("/api/scenarios", response_model=list[Scenario])
def list_scenarios(include_pi3: bool = False):
    return list_all_scenarios(include_pi3=include_pi3)


def _extract_llm_config(request: Request):
    """Lê headers BYOK opcionais validando pela allowlist oficial contra SSRF."""
    return llm_config_from_headers(
        provider=request.headers.get("X-LLM-Provider"),
        model=request.headers.get("X-LLM-Model"),
        api_key=request.headers.get("X-LLM-Api-Key"),
    )


@app.post(
    "/api/diagnose", response_model=DiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose(payload: DiagnoseRequest, request: Request):
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    if is_pi3_scenario(payload.scenario_id):
        metrics, snmp_rows = load_pi3_scenario(payload.scenario_id)
        return run_pipeline(metrics, snmp_rows=snmp_rows, llm_config=llm_config)
    if payload.scenario_id not in SCENARIOS:
        return JSONResponse(
            status_code=422,
            content={
                "error": "invalid_scenario",
                "fields": {"scenario_id": "Cenário desconhecido."},
            },
        )
    return run_pipeline(emulate_metrics(payload.scenario_id), llm_config=llm_config)


@app.post(
    "/api/diagnose/snmp", response_model=DiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose_snmp(payload: SnmpDiagnoseRequest, request: Request):
    """Analisa amostras brutas SNMP (15 features RMON/IF-MIB) usando o modelo do PI III."""
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    raw_rows = [row.model_dump() for row in payload.rows]
    metrics = snmp_rows_to_metrics(raw_rows)
    context = {}
    if payload.device:
        context["device"] = payload.device
    if payload.interface:
        context["interface"] = payload.interface
    return run_pipeline(metrics, snmp_rows=raw_rows, context=context or None, llm_config=llm_config)


@app.post(
    "/api/diagnose/cisco", response_model=EnrichedDiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose_cisco(payload: DiagnoseRequest, request: Request):
    """Versão C3 enriquecida: inclui CLI Cisco read-only, detalhes de ML e metadados de Transparência."""
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    usage: dict = {}
    if is_pi3_scenario(payload.scenario_id):
        metrics, snmp_rows = load_pi3_scenario(payload.scenario_id)
        base = run_pipeline(metrics, snmp_rows=snmp_rows, usage=usage, llm_config=llm_config)
    elif payload.scenario_id in SCENARIOS:
        metrics = emulate_metrics(payload.scenario_id)
        base = run_pipeline(metrics, usage=usage, llm_config=llm_config)
    else:
        return JSONResponse(
            status_code=422,
            content={
                "error": "invalid_scenario",
                "fields": {"scenario_id": "Cenário desconhecido."},
            },
        )
    return EnrichedDiagnoseResponse(**_enrichment(base, usage))


def _enrichment(base: DiagnoseResponse, usage: dict) -> dict:
    """Campos C3 comuns: CLI Cisco read-only, detalhes de ML/regras e Transparência da IA."""
    cisco_cmds = usage.get("cisco_commands") or (
        suggest_cisco_commands(base.metrics, pi3_class=usage.get("predicted_class"))
        if base.anomaly.detected
        else []
    )
    transparency = TransparencyMeta(
        model=usage.get("model"),
        provider=usage.get("provider", "groq"),
        prompt_tokens=usage.get("prompt_tokens", 0),
        completion_tokens=usage.get("completion_tokens", 0),
        total_tokens=usage.get("total_tokens", 0),
        latency_ms=usage.get("latency_ms", 0.0),
        anonymized_counts=usage.get("anonymized_counts", {"IP": 0, "MAC": 0, "HOST": 0}),
        source_scores=usage.get("source_scores", {}),
    )
    ml_details = {
        "predicted_class": usage.get("predicted_class"),
        "rule_alerts": usage.get("rule_alerts", []),
    }
    return {
        "metrics": base.metrics,
        "anomaly": base.anomaly,
        "diagnosis": base.diagnosis,
        "cisco_commands": cisco_cmds,
        "ml_details": ml_details,
        "transparency": transparency,
    }


def _upload_error(exc: UploadError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"error": "invalid_upload", "fields": {exc.field_name: exc.message}})


@app.post(
    "/api/diagnose/upload", response_model=UploadDiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose_upload(
    request: Request,
    file: UploadFile | None = File(default=None),
    cli_output: str | None = Form(default=None),
    device: str | None = Form(default=None),
    interface: str | None = Form(default=None),
    critical_port: bool = Form(default=False),
    sample_interval_minutes: int = Form(default=1, ge=1, le=60),
):
    """Analisa dados próprios: CSV/JSON (6 colunas ou 15 features SNMP) e/ou log colado de CLI."""
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})

    has_cli = bool(cli_output and cli_output.strip())
    if file is None and not has_cli:
        return _upload_error(UploadError("file", "Envie um arquivo CSV/JSON ou cole a saída de um comando."))

    try:
        parsed = None
        if file is not None:
            raw = file.file.read(MAX_UPLOAD_BYTES + 1)
            parsed = parse_telemetry_file(file.filename or "", raw)
        signals = parse_cli_output(cli_output) if has_cli else None
    except UploadError as exc:
        return _upload_error(exc)

    context: dict = {}
    if device:
        context["device"] = device.strip()
    if interface or (signals and signals.get("interface")):
        context["interface"] = (interface or signals["interface"]).strip()
    if signals and signals.get("ip"):
        context["ip"] = signals["ip"]

    if parsed is not None:
        metrics, snmp_rows = parsed.metrics, parsed.snmp_rows
        interval = sample_interval_minutes
    else:
        metrics, snmp_rows = cli_signals_to_metrics(signals), None
        interval = 1
    query = cli_query(signals) if (signals and parsed is None) else None

    usage: dict = {}
    base = run_pipeline(
        metrics,
        snmp_rows=snmp_rows,
        rules_config=rule_config_for(sample_interval_minutes=interval, critical_port=critical_port),
        context=context or None,
        query=query,
        usage=usage,
        llm_config=llm_config,
    )
    upload_info: dict = {"file": parsed.summary() if parsed else None, "cli": None}
    if signals:
        # Devolve só sinais estruturados; o IP do log fica fora da resposta.
        upload_info["cli"] = {k: v for k, v in signals.items() if k != "ip"} | {"ip_detected": "ip" in signals}
        if parsed is None:
            upload_info["cli"]["note"] = (
                "Leitura pontual convertida em 2 amostras (baseline + contadores atuais) para o detector."
            )
    return UploadDiagnoseResponse(**_enrichment(base, usage), upload=upload_info)


@app.get("/api/diagnose/upload/template")
def diagnose_upload_template(format: str = "simple"):
    """Modelos de CSV para download (format=simple ou format=snmp15)."""
    if format not in {"simple", "snmp15"}:
        return JSONResponse(status_code=422, content={"error": "invalid_template", "fields": {"format": "Use simple ou snmp15."}})
    filename = "modelo_telemetria_15_features_snmp.csv" if format == "snmp15" else "modelo_telemetria_6_colunas.csv"
    return PlainTextResponse(
        template_csv(format),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


RULES_DESCRIPTION = {
    "enabled": "Liga/desliga as regras preventivas de mau contato.",
    "flapping_threshold": "Quedas de link (up→down) na janela para alertar uma porta comum.",
    "window_minutes": "Tamanho da janela deslizante em minutos (ex.: 10 min ou 1440 = 24h).",
    "critical_min_flaps": "Quedas mínimas para alerta de prioridade máxima em porta crítica.",
}


@app.get("/api/rules")
def api_get_rules():
    """Configuração atual das regras preventivas de mau contato (#4)."""
    return {"settings": get_rules_settings().model_dump(), "description": RULES_DESCRIPTION}


@app.put("/api/rules")
def api_put_rules(payload: PreventiveRulesUpdate):
    """Atualiza limiar e janela das regras preventivas (vale para diagnóstico, Chat e BI)."""
    try:
        settings = update_rules_settings(payload)
    except ValueError as exc:
        return JSONResponse(
            status_code=422,
            content={"error": "invalid_rules", "fields": {"critical_min_flaps": str(exc)}},
        )
    return {"settings": settings.model_dump(), "description": RULES_DESCRIPTION}


@app.get("/api/triggers")
def get_triggers(category: str | None = None, status: str | None = None):
    return list_triggers(category=category, status=status)


@app.post("/api/triggers", status_code=201)
def add_trigger(payload: TriggerCreateRequest):
    try:
        return create_trigger(payload.model_dump())
    except ValueError as exc:
        return JSONResponse(
            status_code=422,
            content={"error": "invalid_expression", "fields": {"expression": str(exc)}},
        )


@app.patch("/api/triggers/{trigger_id}")
def patch_trigger(trigger_id: str, payload: TriggerUpdateRequest):
    try:
        updated = update_trigger(
            trigger_id,
            status=payload.status,
            silence_minutes=payload.silence_minutes,
            reason=payload.reason,
            expression=payload.expression,
        )
    except ValueError as exc:
        return JSONResponse(
            status_code=422,
            content={"error": "invalid_expression", "fields": {"expression": str(exc)}},
        )
    if updated is None:
        return JSONResponse(
            status_code=404,
            content={"error": "trigger_not_found", "fields": {"trigger_id": "Trigger não encontrada."}},
        )
    return updated


@app.delete("/api/triggers/{trigger_id}")
def remove_trigger(trigger_id: str):
    if not delete_trigger(trigger_id):
        return JSONResponse(
            status_code=404,
            content={"error": "trigger_not_found", "fields": {"trigger_id": "Trigger não encontrada."}},
        )
    return {"deleted": True, "trigger_id": trigger_id}


@app.post("/api/triggers/translate")
def api_translate_trigger(payload: TriggerTranslateRequest, request: Request):
    try:
        llm_config = _extract_llm_config(request)
        return translate_trigger(
            payload.expression,
            recovery_expression=payload.recovery_expression,
            trigger_name=payload.trigger_name,
            llm_config=llm_config,
        )
    except ValueError as exc:
        code = "invalid_llm_provider" if "Provedor de IA" in str(exc) else "invalid_expression"
        return JSONResponse(
            status_code=422,
            content={"error": code, "fields": {"expression": str(exc)}},
        )


@app.post("/api/triggers/propose")
def api_propose_trigger(payload: TriggerProposeRequest, request: Request):
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    return propose_trigger_action(payload.instruction, llm_config=llm_config)


@app.post("/api/triggers/confirm")
def api_confirm_trigger(payload: TriggerConfirmRequest):
    result = confirm_proposal(payload.proposal_id)
    if result is None:
        return JSONResponse(
            status_code=404,
            content={"error": "proposal_not_found", "fields": {"proposal_id": "Proposta inexistente ou já aplicada."}},
        )
    return result


@app.get("/api/triggers/discovery-rules")
def api_discovery_rules():
    return CISCO_DISCOVERY_RULES


@app.get("/api/fleet/switches")
def api_list_switches():
    provider = get_telemetry_provider()
    return {"provider": provider.provider_name, "switches": provider.list_switches()}


@app.get("/api/fleet/switches/{target}/health")
def api_switch_health(target: str, window_hours: int = 24):
    provider = get_telemetry_provider()
    health = provider.get_switch_health(target, window_hours=window_hours)
    if health is None:
        return JSONResponse(
            status_code=404,
            content={"error": "switch_not_found", "fields": {"target": "Switch não encontrado."}},
        )
    return health


@app.post("/api/chat")
def api_chat(payload: ChatRequest, request: Request):
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    return run_operational_chat(payload.message, window_hours=payload.window_hours, llm_config=llm_config)


@app.get("/api/llm/providers")
def api_llm_providers():
    return {
        "server_default_configured": bool(os.getenv("GROQ_API_KEY")),
        "server_default_model": os.getenv("GROQ_MODEL", DEFAULT_MODEL),
        "providers": [
            {
                "id": pid,
                "label": meta["label"],
                "default_model": meta["default_model"],
                "suggested_models": meta["suggested_models"],
            }
            for pid, meta in LLM_PROVIDER_ALLOWLIST.items()
        ],
    }


@app.post("/api/llm/test")
def api_llm_test(request: Request):
    try:
        llm_config = _extract_llm_config(request)
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": "invalid_llm_provider", "fields": {"provider": str(exc)}})
    return probe_llm_connection(llm_config)


@app.get("/api/llm/usage")
def api_llm_usage():
    return get_usage_summary()


@app.delete("/api/llm/usage")
def api_clear_llm_usage():
    clear_usage_log()
    return {"cleared": True}


@app.get("/api/bi")
def api_bi(target: str = "all", window_hours: int = 24):
    summary = build_bi_summary(target=target, window_hours=window_hours)
    if summary is None:
        return JSONResponse(
            status_code=404,
            content={"error": "switch_not_found", "fields": {"target": "Switch não encontrado no parque."}},
        )
    return summary


@app.post("/api/notifications/send")
def api_send_notification(payload: NotificationSendRequest):
    try:
        return send_notification(
            payload.channel,
            title=payload.title,
            message=payload.message,
            severity=payload.severity,
            webhook_url=payload.webhook_url,
            telegram_bot_token=payload.telegram_bot_token,
            telegram_chat_id=payload.telegram_chat_id,
        )
    except ValueError as exc:
        return JSONResponse(
            status_code=422,
            content={"error": "invalid_notification_target", "fields": {"target": str(exc)}},
        )


# --------------------------------------------------------------------------- C3-S4 · Zabbix Real


@app.get("/api/telemetry/source")
def api_get_telemetry_source():
    provider = get_telemetry_provider()
    return {
        "active": "zabbix" if provider.provider_name == "zabbix" else "sandbox",
        "provider": provider.provider_name,
        "zabbix_configured": zabbix_configured(),
        "options": [
            {"id": "sandbox", "label": "Modo Sandbox (Parque Simulado)", "available": True},
            {"id": "zabbix", "label": "Zabbix Real (API JSON-RPC)", "available": zabbix_configured()},
        ],
    }


@app.put("/api/telemetry/source")
def api_put_telemetry_source(payload: TelemetrySourceRequest):
    if payload.source == "zabbix" and not zabbix_configured():
        return JSONResponse(
            status_code=422,
            content={"error": "zabbix_not_configured", "fields": {"source": "Defina ZABBIX_URL e ZABBIX_API_TOKEN no servidor."}},
        )
    activate_telemetry_source(payload.source)
    return api_get_telemetry_source()


@app.get("/api/fleet/switches/{target}/events")
def api_switch_events(target: str, window_hours: int = 24):
    provider = get_telemetry_provider()
    return {"provider": provider.provider_name, "events": provider.get_events(target, window_hours=window_hours)}


@app.get("/api/fleet/triggers")
def api_fleet_triggers(target: str | None = None):
    """Triggers em estado de problema no provedor ativo (trigger.get no Zabbix)."""
    provider = get_telemetry_provider()
    return {"provider": provider.provider_name, "triggers": provider.get_triggers(target)}


def _process_zabbix_alert(incident_id: str, alert: dict) -> None:
    """Executado em segundo plano: série da porta + detector híbrido + regras + RAG Cisco + LLM."""
    provider = get_telemetry_provider()
    target = alert["host"] or alert.get("ip") or ""
    port = alert.get("port") or port_from_trigger(alert["trigger_name"])
    sources = retrieve(f"Cisco IOS {alert['trigger_name']} {alert.get('item_key') or ''}")
    update_incident(incident_id, sources=[src.model_dump() for src in sources])
    try:
        metrics = provider.get_port_series(target, port) if port else []
        if not metrics:
            update_incident(incident_id, status="rag_only",
                            note="Série da porta indisponível; incidente registrado com fontes Cisco.")
            return
        raw = provider.find_switch(target)
        critical = bool(raw and any(p["name"].lower() == port.lower() and p.get("critical") for p in raw["ports"]))
        context = {"device": raw["hostname"] if raw else alert["host"], "interface": port}
        if alert.get("ip"):
            context["ip"] = alert["ip"]
        usage: dict = {}
        result = run_pipeline(
            metrics,
            rules_config=rule_config_for(sample_interval_minutes=5, critical_port=critical),
            context=context,
            usage=usage,
        )
        update_incident(
            incident_id,
            status="diagnosed",
            port=port,
            critical_port=critical,
            anomaly=result.anomaly.model_dump(),
            rule_alerts=usage.get("rule_alerts", []),
            diagnosis=result.diagnosis.model_dump() if result.diagnosis else None,
            cisco_commands=usage.get("cisco_commands") or suggest_cisco_commands(metrics, interface=port),
        )
    except DiagnosisError as exc:
        update_incident(incident_id, status="diagnosis_failed", error=exc.code)
    except ZabbixError as exc:
        update_incident(incident_id, status="zabbix_unavailable", error=exc.code)


@app.post("/api/webhooks/zabbix")
async def api_zabbix_webhook(request: Request, background: BackgroundTasks):
    """Recebe alertas da Media Type Webhook do Zabbix e dispara diagnóstico + RAG Cisco."""
    # O segredo é checado ANTES de ler o corpo: requisição sem token nem chega à validação.
    if not webhook_secret_ok(request.headers.get("X-Webhook-Token")):
        return JSONResponse(
            status_code=401,
            content={"error": "unauthorized", "fields": {"X-Webhook-Token": "Token inválido ou ausente."}},
        )
    try:
        body = await request.json()
        alert = ZabbixWebhookPayload.model_validate(body)
    except ValidationError as exc:
        fields = {".".join(str(p) for p in err["loc"]) or "body": err["msg"] for err in exc.errors()}
        return JSONResponse(status_code=422, content={"error": "validation_error", "fields": fields})
    except ValueError:
        return JSONResponse(status_code=422, content={"error": "validation_error", "fields": {"body": "JSON inválido."}})

    data = alert.model_dump()
    alert_status = data.pop("status")
    incident = record_incident({
        **data,
        "incident_id": uuid4().hex[:12],
        "received_at": int(time.time()),
        "source": "zabbix_webhook",
        "alert_status": alert_status,
        "status": "resolved" if alert_status == "RESOLVED" else "queued",
    })
    if alert.status == "PROBLEM":
        background.add_task(_process_zabbix_alert, incident["incident_id"], alert.model_dump())
    return {"accepted": True, "incident_id": incident["incident_id"], "status": incident["status"]}


@app.get("/api/incidents")
def api_incidents(limit: int = 20):
    """Incidentes recentes recebidos pelo webhook (memória do processo, últimos 50)."""
    return {"incidents": list_incidents(max(1, min(limit, 50)))}
