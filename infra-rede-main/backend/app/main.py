from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.models import DiagnoseRequest, DiagnoseResponse, ErrorResponse, Scenario
from app.scenarios import SCENARIOS, emulate_metrics
from app.detector import initialize_detector
from app.diagnose import DiagnosisError
from app.pipeline import run_pipeline


@asynccontextmanager
async def lifespan(_app: FastAPI):
    initialize_detector()
    yield


app = FastAPI(
    title="Assistente de Diagnóstico de Redes",
    description="Métricas emuladas, detecção IsolationForest e diagnóstico com RAG/Groq.",
    lifespan=lifespan,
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


@app.get("/api/scenarios", response_model=list[Scenario])
def list_scenarios():
    return list(SCENARIOS.values())


@app.post(
    "/api/diagnose", response_model=DiagnoseResponse,
    responses={status: {"model": ErrorResponse} for status in (422, 429, 502)},
)
def diagnose(payload: DiagnoseRequest):
    if payload.scenario_id not in SCENARIOS:
        return JSONResponse(
            status_code=422,
            content={
                "error": "invalid_scenario",
                "fields": {"scenario_id": "Cenário desconhecido."},
            },
        )
    return run_pipeline(emulate_metrics(payload.scenario_id))
