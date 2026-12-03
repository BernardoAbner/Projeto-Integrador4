"""Testes da Etapa 5 C3: Painel BI (Visão Geral e Individual) e Notificações (Telegram/Webhooks + proteção SSRF)."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.notifications import send_notification, validate_webhook_url


def test_bi_fleet_overview_and_individual_switch_by_hostname_or_ip():
    client = TestClient(app)

    fleet = client.get("/api/bi?target=all&window_hours=48")
    assert fleet.status_code == 200
    body = fleet.json()
    assert body["mode"] == "fleet"
    assert body["window_hours"] == 48
    assert body["kpis"]["switches_total"] == 12
    assert body["kpis"]["critical_count"] >= 1
    assert body["kpis"]["critical_ports_affected"] >= 1
    assert body["kpis"]["dirty_data_handled"]["null_samples"] >= 1
    assert body["failure_distribution"]
    assert len(body["switches"]) == 12
    assert len(body["trend_series"]) == 48
    assert body["alerts_feed"]

    # Visão individual por hostname e por IP retornam o mesmo switch e contexto adaptado
    by_host = client.get("/api/bi?target=SW-IND-01&window_hours=3")
    by_ip = client.get("/api/bi?target=10.20.30.1&window_hours=3")
    assert by_host.status_code == 200 and by_ip.status_code == 200
    assert by_host.json()["mode"] == "switch"
    assert by_host.json()["switch"]["hostname"] == by_ip.json()["switch"]["hostname"] == "SW-IND-01"
    assert by_host.json()["collection_mode"].startswith("history")
    assert by_host.json()["ports"]

    missing = client.get("/api/bi?target=SW-NAO-EXISTE&window_hours=24")
    assert missing.status_code == 404
    assert missing.json()["error"] == "switch_not_found"


def test_notifications_telegram_and_discord_delivery_with_mock():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"ok": True})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res_tg = send_notification(
            "telegram",
            title="Flapping porta crítica Gi1/0/4",
            message="Switch SW-IND-01 apresentou 5 oscilações.",
            severity="high",
            telegram_bot_token="123456789:ABCDEF_1234567890_abcdef12345",
            telegram_chat_id="-100123456789",
            client=client,
        )
    assert res_tg["sent"] is True
    assert res_tg["channel"] == "telegram"
    assert seen["url"].startswith("https://api.telegram.org/bot123456789:")
    assert seen["body"]["chat_id"] == "-100123456789"
    assert "WiseNet AI" in seen["body"]["text"]

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res_dc = send_notification(
            "discord",
            title="Temperatura crítica",
            message="SW-IND-03 atingiu 69°C.",
            severity="disaster",
            webhook_url="https://discord.com/api/webhooks/123456/secret-token",
            client=client,
        )
    assert res_dc["sent"] is True
    assert "WiseNet AI" in seen["body"]["content"]


@pytest.mark.parametrize("channel,bad_url", [
    ("discord", "http://127.0.0.1:8000/api/scenarios"),
    ("discord", "https://169.254.169.254/latest/meta-data/"),
    ("slack", "https://evil.example.com/services/123"),
    ("teams", "https://internal.corp.local/webhook"),
])
def test_notification_webhook_blocks_ssrf_and_invalid_urls(channel, bad_url):
    with pytest.raises(ValueError):
        validate_webhook_url(channel, bad_url)

    client = TestClient(app)
    res = client.post("/api/notifications/send", json={
        "channel": channel,
        "title": "Teste SSRF",
        "message": "Bloqueado pela allowlist.",
        "webhook_url": bad_url,
    })
    assert res.status_code == 422
    assert res.json()["error"] == "invalid_notification_target"
