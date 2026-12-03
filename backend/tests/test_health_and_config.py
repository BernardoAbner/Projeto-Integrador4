"""Testes da Etapa 1 C3: /health, CORS, cache de verify_model e LLMConfig."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.diagnose import (
    DiagnosisError,
    LLMConfig,
    clear_model_cache,
    diagnose,
    verify_model,
)
from app.main import app
from app.models import Anomaly
from app.pipeline import run_pipeline
from app.scenarios import emulate_metrics

ANOMALY = Anomaly(detected=True, score=0.9, points=[25], source="fallback")


def _valid_completion(source_id: str) -> str:
    return json.dumps({
        "summary": "Erros de entrada na interface.",
        "probable_cause": "Possível cabo ou conector com defeito.",
        "steps": ["Inspecione o cabo e a porta."],
        "powershell": "Get-NetAdapterStatistics",
        "source_ids": [source_id],
        "refused": False,
    })


def test_health_endpoint_reports_status_and_llm_flag(monkeypatch):
    client = TestClient(app)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    res_no_key = client.get("/health")
    assert res_no_key.status_code == 200
    body = res_no_key.json()
    assert body["status"] == "ok"
    assert body["service"] == "wisenet-ai"
    assert body["detector_ready"] is True
    assert body["llm_configured"] is False

    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    res_with_key = client.get("/health")
    assert res_with_key.status_code == 200
    assert res_with_key.json()["llm_configured"] is True


def test_cors_preflight_allows_configured_origin_and_custom_headers():
    client = TestClient(app)
    response = client.options(
        "/api/diagnose",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type,X-LLM-Provider,X-LLM-Model,X-LLM-Api-Key",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    allowed_headers = response.headers["access-control-allow-headers"].lower()
    assert "x-llm-api-key" in allowed_headers
    assert "x-llm-provider" in allowed_headers


def test_verify_model_uses_cache_on_repeated_calls(monkeypatch):
    clear_model_cache()
    monkeypatch.setenv("GROQ_API_KEY", "fake-test-key")
    monkeypatch.setenv("LLM_MODEL_CACHE_TTL_SECONDS", "600")
    calls = []

    def handler(request):
        calls.append(request.url.path)
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "openai/gpt-oss-120b"}]})
        payload = json.loads(request.content)
        source_id = json.loads(payload["messages"][1]["content"])["sources"][0]["id"]
        return httpx.Response(200, json={
            "choices": [{"message": {"content": _valid_completion(source_id)}}],
            "usage": {"prompt_tokens": 50, "completion_tokens": 30, "total_tokens": 80},
        })

    # Reutilizando o mesmo client, o segundo diagnose pula GET /models.
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        diagnose(emulate_metrics("crc_errors"), ANOMALY, client=client)
        diagnose(emulate_metrics("crc_errors"), ANOMALY, client=client)
    assert calls.count("/openai/v1/models") == 1
    assert calls.count("/openai/v1/chat/completions") == 2

    # Cache global (modo producao) tambem evita chamadas repetidas.
    global_calls = []

    def global_handler(request):
        global_calls.append(request.url.path)
        return httpx.Response(200, json={"data": [{"id": "cached-model"}]})

    with httpx.Client(transport=httpx.MockTransport(global_handler)) as c1:
        verify_model(c1, {"Authorization": "Bearer k"}, "cached-model", use_global_cache=True)
    with httpx.Client(transport=httpx.MockTransport(global_handler)) as c2:
        verify_model(c2, {"Authorization": "Bearer k"}, "cached-model", use_global_cache=True)
    assert len(global_calls) == 1
    clear_model_cache()


def test_llm_config_override_uses_custom_provider_model_and_key(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    seen = {}

    def handler(request):
        seen["host"] = request.url.host
        seen["auth"] = request.headers["Authorization"]
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "custom-model-1"}]})
        payload = json.loads(request.content)
        seen["model"] = payload["model"]
        source_id = json.loads(payload["messages"][1]["content"])["sources"][0]["id"]
        return httpx.Response(200, json={
            "choices": [{"message": {"content": _valid_completion(source_id)}}],
        })

    cfg = LLMConfig(
        provider="custom",
        model="custom-model-1",
        api_key="byok-secret-token",
        base_url="https://api.example.test/v1",
    )
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = diagnose(emulate_metrics("crc_errors"), ANOMALY, client=client, llm_config=cfg)
    assert not result.refused
    assert seen == {
        "host": "api.example.test",
        "auth": "Bearer byok-secret-token",
        "model": "custom-model-1",
    }


def test_pipeline_forwards_llm_config(monkeypatch):
    cfg = LLMConfig(provider="groq", model="m-test", api_key="k-test")
    captured = {}

    def fake(metrics, anomaly, **kwargs):
        captured["llm_config"] = kwargs.get("llm_config")
        raise DiagnosisError("llm_unavailable", 502)

    monkeypatch.setattr("app.pipeline.diagnose", fake)
    with pytest.raises(DiagnosisError, match="llm_unavailable"):
        run_pipeline(emulate_metrics("crc_errors"), llm_config=cfg)
    assert captured["llm_config"] == cfg
