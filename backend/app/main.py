from contextlib import asynccontextmanager
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.models import (
    DiagnoseRequest,
    DiagnoseResponse,
    ErrorResponse,
    Scenario,
    SnmpDiagnoseRequest,
)
from app.scenarios import (
    SCENARIOS,
    emulate_metrics,
    is_pi3_scenario,
    list_all_scenarios,
    load_pi3_scenario,
    snmp_rows_to_metrics,
)
from app.detector import initialize_detector, load_pi3_model
from app.diagnose import DiagnosisError
from app.pipeline import run_pipeline

APP_VERSION = "0.3.0"
DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def _cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", DEFAULT_CORS_ORIGINS)
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    initialize_detector()
    yield


app = FastAPI(
    title="Rede Clara — Assistente de Diagnóstico de Redes",
    version=APP_VERSION,
    description="Observabilidade e diagnóstico Cisco IOS com ML, RAG e Groq.",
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
)


@app.exception_handler(DiagnosisError)
async def diagnosis_error(_request: Request, exc: DiagnosisError):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.code, "fields": {}})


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
        "service": "rede-clara",
        "version": APP_VERSION,
        "detector_ready": True,
        "pi3_model_ready": load_pi3_model() is not None,
        "llm_configured": bool(os.getenv("GROQ_API_KEY")),
    }


@app.get("/api/scenarios", response_model=list[Scenario])
def list_scenarios(include_pi3: bool = False):
    return list_all_scenarios(include_pi3=include_pi3)


@app.post(
    "/api/diagnose", response_model=DiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose(payload: DiagnoseRequest):
    if is_pi3_scenario(payload.scenario_id):
        metrics, snmp_rows = load_pi3_scenario(payload.scenario_id)
        return run_pipeline(metrics, snmp_rows=snmp_rows)
    if payload.scenario_id not in SCENARIOS:
        return JSONResponse(
            status_code=422,
            content={
                "error": "invalid_scenario",
                "fields": {"scenario_id": "Cenário desconhecido."},
            },
        )
    return run_pipeline(emulate_metrics(payload.scenario_id))


@app.post(
    "/api/diagnose/snmp", response_model=DiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose_snmp(payload: SnmpDiagnoseRequest):
    """Analisa amostras brutas SNMP (15 features RMON/IF-MIB) usando o modelo do PI III."""
    raw_rows = [row.model_dump() for row in payload.rows]
    metrics = snmp_rows_to_metrics(raw_rows)
    context = {}
    if payload.device:
        context["device"] = payload.device
    if payload.interface:
        context["interface"] = payload.interface
    return run_pipeline(metrics, snmp_rows=raw_rows, context=context or None)
