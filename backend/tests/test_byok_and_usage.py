"""Testes de BYOK (headers X-LLM-* com allowlist SSRF) e telemetria de uso de tokens."""

import json

import httpx
from fastapi.testclient import TestClient

from app.diagnose import (
    LLMConfig,
    clear_usage_log,
    diagnose,
    get_usage_summary,
    llm_config_from_headers,
    probe_llm_connection,
)
from app.main import app
from app.models import Anomaly
from app.scenarios import emulate_metrics


def test_byok_headers_allowlist_and_ssrf_protection():
    cfg = llm_config_from_headers(provider="openai", model="gpt-4o-mini", api_key="sk-test")
    assert cfg is not None
    assert cfg.provider == "openai"
    assert cfg.base_url == "https://api.openai.com/v1"

    assert llm_config_from_headers() is None

    client = TestClient(app)
    bad = client.post(
        "/api/llm/test",
        headers={"X-LLM-Provider": "http://169.254.169.254", "X-LLM-Api-Key": "x"},
    )
    assert bad.status_code == 422
    assert bad.json()["error"] == "invalid_llm_provider"


def test_llm_providers_and_connection_test(monkeypatch):
    client = TestClient(app)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    res = client.get("/api/llm/providers")
    assert res.status_code == 200
    body = res.json()
    assert body["server_default_configured"] is False
    ids = {p["id"] for p in body["providers"]}
    assert {"groq", "openai", "openrouter", "gemini"} <= ids

    def handler(request):
        assert request.headers["Authorization"] == "Bearer sk-user-token"
        return httpx.Response(200, json={"data": [{"id": "gpt-4o-mini"}]})

    cfg = LLMConfig(provider="openai", model="gpt-4o-mini", api_key="sk-user-token", base_url="https://api.openai.com/v1")
    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        out = probe_llm_connection(cfg, client=fake)
    assert out["ok"] is True
    assert out["model_verified"] is True


def test_usage_tracker_records_tokens_without_leaking_key(monkeypatch):
    clear_usage_log()
    monkeypatch.setenv("GROQ_API_KEY", "super-secret-key")
    anomaly = Anomaly(detected=True, score=0.9, points=[25], source="fallback")

    def handler(request):
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "openai/gpt-oss-120b"}]})
        payload = json.loads(request.content)
        source_id = json.loads(payload["messages"][1]["content"])["sources"][0]["id"]
        reply = {
            "summary": "Erros CRC detectados.",
            "probable_cause": "Cabo danificado.",
            "steps": ["Inspecione o cabo."],
            "powershell": "Get-NetAdapterStatistics",
            "source_ids": [source_id],
            "refused": False,
        }
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps(reply)}}],
            "usage": {"prompt_tokens": 210, "completion_tokens": 90, "total_tokens": 300},
        })

    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        diagnose(emulate_metrics("crc_errors"), anomaly, client=fake)

    client = TestClient(app)
    res = client.get("/api/llm/usage")
    assert res.status_code == 200
    summary = res.json()
    assert summary["kpis"]["calls"] == 1
    assert summary["kpis"]["total_tokens"] == 300
    assert summary["by_module"][0]["module"] == "diagnose"
    assert "super-secret-key" not in json.dumps(summary)

    cleared = client.delete("/api/llm/usage")
    assert cleared.status_code == 200
    assert get_usage_summary()["kpis"]["calls"] == 0


def test_gemini_models_prefix_and_json_fences():
    from app.diagnose import LLMConfig, call_llm_json, strip_json_fences

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "models/gemini-2.5-pro"}, {"id": "models/gemini-2.5-flash"}]})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "```json\n{\"ok\": true}\n```"}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70},
            },
        )

    cfg = LLMConfig(
        provider="gemini",
        model="gemini-2.5-pro",
        api_key="AIza-fake-key",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
    )
    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        raw = call_llm_json("sys", {"q": 1}, client=fake, llm_config=cfg)
    assert raw == '{"ok": true}'
    assert strip_json_fences("```json\n{\"a\": 1}\n```") == '{"a": 1}'


def test_probe_returns_live_chat_models_and_recommendations():
    from app.diagnose import LLMConfig, probe_llm_connection

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "models/text-embedding-004"},
                    {"id": "models/imagen-3.0-generate"},
                    {"id": "models/gemini-3.5-flash-lite"},
                    {"id": "models/gemini-2.5-flash"},
                    {"id": "models/gemini-2.0-flash"},
                ]
            },
        )

    cfg = LLMConfig(
        provider="gemini",
        model="gemini-3.5-flash-lite",
        api_key="AIza-fake-key",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
    )
    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        info = probe_llm_connection(cfg, client=fake)
    assert info["ok"] is True
    assert info["model_verified"] is True
    assert "text-embedding-004" not in info["available_models"]
    assert "imagen-3.0-generate" not in info["available_models"]
    assert info["recommended_models"][0]["id"] == "gemini-3.5-flash-lite"
    assert len(info["available_models"]) == 3
