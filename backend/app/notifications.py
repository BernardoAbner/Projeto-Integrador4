"""Envio seguro de notificações externas (Telegram, Discord, Slack e Microsoft Teams) com proteção SSRF."""

import re
from urllib.parse import urlparse

import httpx

from app.diagnose import DiagnosisError

TELEGRAM_TOKEN_RE = re.compile(r"^\d{6,15}:[A-Za-z0-9_-]{20,80}$")
TELEGRAM_CHAT_RE = re.compile(r"^-?\d{4,20}$")
TIMEOUT_SECONDS = 10


def validate_webhook_url(channel: str, url: str) -> str:
    """Permite apenas URLs HTTPS oficiais da allowlist de cada plataforma (proteção contra SSRF)."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError("A URL de webhook deve usar HTTPS válido.")
    host = parsed.hostname.lower() if parsed.hostname else ""
    path = parsed.path or ""

    if channel == "discord":
        if host not in {"discord.com", "discordapp.com"} or not path.startswith("/api/webhooks/"):
            raise ValueError("Webhook Discord deve apontar para https://discord.com/api/webhooks/...")
    elif channel == "slack":
        if host != "hooks.slack.com" or not path.startswith("/services/"):
            raise ValueError("Webhook Slack deve apontar para https://hooks.slack.com/services/...")
    elif channel == "teams":
        if not (host.endswith(".webhook.office.com") or host.endswith(".logic.azure.com")):
            raise ValueError("Webhook Teams deve usar domínio oficial *.webhook.office.com ou *.logic.azure.com.")
    else:
        raise ValueError("Canal de webhook não suportado.")
    return url.strip()


def send_notification(
    channel: str,
    *,
    title: str,
    message: str,
    severity: str = "high",
    webhook_url: str | None = None,
    telegram_bot_token: str | None = None,
    telegram_chat_id: str | None = None,
    client=None,
) -> dict:
    """Envia alerta formatado para Telegram, Discord, Slack ou Teams sem persistir segredos."""
    sev_tag = severity.upper()
    formatted = f"[{sev_tag}] WiseNet AI — {title}\n{message}"

    if channel == "telegram":
        token = (telegram_bot_token or "").strip()
        chat_id = (telegram_chat_id or "").strip()
        if not TELEGRAM_TOKEN_RE.fullmatch(token):
            raise ValueError("Token de bot Telegram inválido (formato esperado: 123456789:ABC...).")
        if not TELEGRAM_CHAT_RE.fullmatch(chat_id):
            raise ValueError("Chat ID Telegram inválido (informe o ID numérico do chat ou grupo).")
        target_url = f"https://api.telegram.org/bot{token}/sendMessage"
        payload = {"chat_id": chat_id, "text": formatted}
    else:
        target_url = validate_webhook_url(channel, webhook_url or "")
        if channel == "discord":
            payload = {"content": formatted}
        elif channel == "slack":
            payload = {"text": formatted}
        else:  # teams
            payload = {"title": f"[{sev_tag}] WiseNet AI — {title}", "text": message}

    owned = client is None
    client = client if client is not None else httpx.Client()
    try:
        response = client.post(target_url, json=payload, timeout=TIMEOUT_SECONDS)
        if response.status_code >= 400:
            raise DiagnosisError("notification_delivery_failed", 502)
        return {
            "sent": True,
            "channel": channel,
            "severity": severity,
            "status_code": response.status_code,
        }
    except httpx.RequestError:
        raise DiagnosisError("notification_delivery_failed", 502) from None
    finally:
        if owned:
            client.close()
