"""Integração completa da rota até o HTTP Groq, substituído sem rede."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.diagnose import diagnose
from app.main import app


@pytest.mark.parametrize("mode,expected,code", [
    ("success", 200, None), ("rate", 429, "llm_rate_limited"),
    ("unavailable", 502, "llm_unavailable"),
    ("bad_json", 502, "llm_invalid_response"),
    ("bad_source", 502, "llm_invalid_response"),
    ("timeout", 502, "llm_unavailable"),
])
def test_route_reaches_fake_groq(monkeypatch, mode, expected, code):
    monkeypatch.setenv("GROQ_API_KEY", "fake-test-key")
    monkeypatch.setenv("GROQ_MODEL", "test-model")
    calls = []

    def handler(request):
        calls.append(request.url.path)
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "test-model"}]})
        if mode == "timeout":
            raise httpx.ReadTimeout("fake timeout", request=request)
        if mode in {"rate", "unavailable"}:
            return httpx.Response(429 if mode == "rate" else 503, json={})
        payload = json.loads(request.content)
        sources = json.loads(payload["messages"][1]["content"])["sources"]
        completion = {
            "summary": "Erros de entrada detectados.",
            "probable_cause": "Possível defeito no cabo.",
            "steps": ["Verifique a porta."],
            "powershell": "Get-NetAdapterStatistics\nRestart-NetAdapter",
            "source_ids": ["invented" if mode == "bad_source" else sources[0]["id"]],
            "refused": False,
        }
        content = "{invalid" if mode == "bad_json" else json.dumps(completion)
        return httpx.Response(200, json={
            "choices": [{"message": {"content": content}}],
            "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
        })

    with httpx.Client(transport=httpx.MockTransport(handler)) as fake:
        def invoke(metrics, anomaly, **kwargs):
            return diagnose(metrics, anomaly, client=fake, **kwargs)
        monkeypatch.setattr("app.pipeline.diagnose", invoke)
        with TestClient(app) as client:
            response = client.post("/api/diagnose", json={"scenario_id": "crc_errors"})
    assert response.status_code == expected
    assert len(calls) == 2
    if code:
        assert response.json() == {"error": code, "fields": {}}
    else:
        result = response.json()
        assert result["anomaly"]["detected"]
        assert result["diagnosis"]["sources"]
        assert "# Restart-NetAdapter" in result["diagnosis"]["powershell"]


def test_route_refuses_without_provider_when_rag_has_no_match(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setenv("RAG_MIN_SCORE", "1.1")
    with TestClient(app) as client:
        response = client.post("/api/diagnose", json={"scenario_id": "crc_errors"})
    assert response.status_code == 200
    diagnosis = response.json()["diagnosis"]
    assert diagnosis["refused"]
    assert diagnosis["steps"] == diagnosis["sources"] == []
    assert diagnosis["powershell"] == ""
