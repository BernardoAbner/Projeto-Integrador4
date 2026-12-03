"use client";

import { useEffect, useState } from "react";

export function triggerDesktopNotification(title, body) {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") {
    new Notification(`WiseNet AI — ${title}`, { body });
    return true;
  }
  return false;
}

export default function NotificationsModal({ open, onClose, desktopEnabled, setDesktopEnabled }) {
  const [channel, setChannel] = useState("telegram");
  const [telegramToken, setTelegramToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [minSeverity, setMinSeverity] = useState("high");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", text: "" });
  const [permission, setPermission] = useState("default");

  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("Notification" in window) setPermission(Notification.permission);
      try {
        const saved = JSON.parse(sessionStorage.getItem("wisenet_notify_cfg") || "{}");
        if (saved.channel) setChannel(saved.channel);
        if (saved.telegramToken) setTelegramToken(saved.telegramToken);
        if (saved.telegramChatId) setTelegramChatId(saved.telegramChatId);
        if (saved.webhookUrl) setWebhookUrl(saved.webhookUrl);
        if (saved.minSeverity) setMinSeverity(saved.minSeverity);
      } catch {
        // Ignora sessionStorage indisponível
      }
    }
  }, [open]);

  if (!open) return null;

  function saveLocal() {
    try {
      sessionStorage.setItem(
        "wisenet_notify_cfg",
        JSON.stringify({ channel, telegramToken, telegramChatId, webhookUrl, minSeverity }),
      );
      setFeedback({ type: "ok", text: "Preferências salvas somente nesta sessão do navegador." });
    } catch {
      setFeedback({ type: "err", text: "Não foi possível salvar no sessionStorage." });
    }
  }

  async function enableDesktop() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setFeedback({ type: "err", text: "Este navegador não suporta Web Notifications." });
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") {
      setDesktopEnabled(true);
      triggerDesktopNotification("Notificações ativadas", "Alertas críticos aparecerão no seu computador.");
      setFeedback({ type: "ok", text: "Notificações no computador ativadas com sucesso." });
    } else {
      setDesktopEnabled(false);
      setFeedback({ type: "err", text: "Permissão negada no navegador. Libere notificações nas configurações do site." });
    }
  }

  async function sendTest(event) {
    event.preventDefault();
    setSending(true);
    setFeedback({ type: "", text: "" });
    try {
      const payload = {
        channel,
        title: "Alerta de teste — Porta crítica Gi1/0/4",
        message: "Switch SW-IND-01 apresentou oscilações repetitivas (flapping preventivo). Verifique no WiseNet AI.",
        severity: minSeverity,
        webhook_url: channel === "telegram" ? null : webhookUrl,
        telegram_bot_token: channel === "telegram" ? telegramToken : null,
        telegram_chat_id: channel === "telegram" ? telegramChatId : null,
      };
      const res = await fetch("/api/notifications/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = Object.values(data.fields || {})[0] || "Não foi possível enviar a notificação.";
        throw new Error(msg);
      }
      saveLocal();
      setFeedback({ type: "ok", text: `Notificação de teste enviada via ${channel.toUpperCase()}!` });
    } catch (err) {
      setFeedback({ type: "err", text: err.message });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="notify-title">
      <div className="modal-card">
        <div className="panel-heading spread">
          <div>
            <h2 id="notify-title">Central de Notificações</h2>
            <p className="muted">Receba alertas no computador, Telegram, Discord, Slack ou Teams.</p>
          </div>
          <button type="button" className="ghost" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <section className="notify-section">
          <h4>1. Notificação nativa do computador</h4>
          <p className="muted">
            Usa a API nativa do navegador (Windows/macOS/Linux). Status:{" "}
            <strong>{permission === "granted" && desktopEnabled ? "Ativada" : permission}</strong>
          </p>
          <div className="btn-row">
            <button type="button" onClick={enableDesktop}>
              {desktopEnabled && permission === "granted" ? "Testar pop-up no PC" : "Ativar no computador"}
            </button>
            {desktopEnabled && (
              <button type="button" className="ghost" onClick={() => setDesktopEnabled(false)}>
                Desativar
              </button>
            )}
          </div>
        </section>

        <form className="notify-section" onSubmit={sendTest}>
          <h4>2. Canal externo (Telegram ou Webhook)</h4>
          <label htmlFor="notify-channel">Canal</label>
          <select id="notify-channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="telegram">Telegram (Bot API gratuito)</option>
            <option value="discord">Discord (Webhook oficial)</option>
            <option value="slack">Slack (Incoming Webhook)</option>
            <option value="teams">Microsoft Teams (Webhook)</option>
          </select>

          {channel === "telegram" ? (
            <div className="form-grid">
              <div>
                <label htmlFor="tg-token">Bot Token (@BotFather)</label>
                <input
                  id="tg-token"
                  type="password"
                  placeholder="123456789:ABCdef..."
                  value={telegramToken}
                  onChange={(e) => setTelegramToken(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="tg-chat">Chat ID</label>
                <input
                  id="tg-chat"
                  type="text"
                  placeholder="-100123456789"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="webhook-url">URL do Webhook (somente HTTPS oficial)</label>
              <input
                id="webhook-url"
                type="url"
                placeholder={
                  channel === "discord"
                    ? "https://discord.com/api/webhooks/..."
                    : channel === "slack"
                      ? "https://hooks.slack.com/services/..."
                      : "https://empresa.webhook.office.com/..."
                }
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
            </div>
          )}

          <label htmlFor="notify-sev">Severidade mínima para alertas</label>
          <select id="notify-sev" value={minSeverity} onChange={(e) => setMinSeverity(e.target.value)}>
            <option value="warning">Warning ou superior</option>
            <option value="high">High / Crítico (recomendado)</option>
            <option value="disaster">Somente Disaster</option>
          </select>

          <p className="muted small-note">
            Segurança: tokens e URLs ficam apenas na sessão do navegador e passam por allowlist anti-SSRF no backend.
          </p>

          <div className="btn-row">
            <button type="button" onClick={saveLocal}>
              Salvar na sessão
            </button>
            <button className="primary" type="submit" disabled={sending}>
              {sending ? "Enviando…" : "Enviar alerta de teste"}
            </button>
          </div>
        </form>

        {feedback.text && (
          <div className={feedback.type === "err" ? "error" : "notice"} role="status">
            {feedback.text}
          </div>
        )}
      </div>
    </div>
  );
}
