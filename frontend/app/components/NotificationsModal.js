"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icons";

const WISENET_ICON_SVG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="14" fill="#09101f"/>' +
      '<path d="M12 20h40M12 44h40M22 20v24M42 20v24" stroke="#e2e8f0" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="22" cy="20" r="6" fill="#38bdf8"/>' +
      '<circle cx="42" cy="44" r="6" fill="#ef4444"/>' +
      "</svg>",
  );

export const SAMPLE_REAL_ALERT = {
  isTest: true,
  severity: "critical",
  hostname: "SW-IND-01",
  ip: "10.20.30.1",
  port: "Gi1/0/4",
  profile: "Porta Crítica · Equipamento de Campo",
  title: "[TESTE] Alerta Crítico — SW-IND-01 (Gi1/0/4)",
  body: "Simulação de caso real: 5 oscilações up/down em 10 min sem erro CRC acumulado (flapping preventivo — possível mau contato físico).",
  command: "show interfaces Gi1/0/4",
};

export function triggerDesktopNotification(title, body) {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") {
    new Notification(`WiseNet AI · ${title}`, {
      body,
      icon: WISENET_ICON_SVG,
      badge: WISENET_ICON_SVG,
      tag: "wisenet-alert",
    });
    return true;
  }
  return false;
}

export default function NotificationsModal({
  open,
  onClose,
  desktopEnabled,
  setDesktopEnabled,
  onShowToast,
}) {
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
      triggerDesktopNotification(SAMPLE_REAL_ALERT.title, SAMPLE_REAL_ALERT.body);
      if (onShowToast) onShowToast(SAMPLE_REAL_ALERT);
      setFeedback({
        type: "ok",
        text: "Pop-up de teste (caso real simulado) disparado no sistema operacional e no console NOC!",
      });
    } else {
      setDesktopEnabled(false);
      if (onShowToast) onShowToast(SAMPLE_REAL_ALERT);
      setFeedback({
        type: "err",
        text: "Permissão nativa negada no navegador; exibimos o card NOC simulado no canto inferior direito.",
      });
    }
  }

  async function sendTest(event) {
    event.preventDefault();
    setSending(true);
    setFeedback({ type: "", text: "" });
    try {
      const payload = {
        channel,
        title: SAMPLE_REAL_ALERT.title,
        message: `${SAMPLE_REAL_ALERT.body} | Comando sugerido: ${SAMPLE_REAL_ALERT.command}`,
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
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span className="section-icon">
              <Icon name="bell" size={16} />
            </span>
            <div>
              <h2 id="notify-title">Central de Alertas & Integrações NOC</h2>
              <p className="muted">Configure alertas no desktop, Telegram, Discord, Slack ou Microsoft Teams.</p>
            </div>
          </div>
          <button type="button" className="icon-only-btn" onClick={onClose} aria-label="Fechar">
            <Icon name="close" size={15} />
          </button>
        </div>

        <section className="notify-section">
          <h4>1. Alerta Desktop Nativo + Toast Operacional NOC</h4>
          <p className="muted" style={{ fontSize: 12.5 }}>
            Emite notificação nativa com identidade WiseNet AI e simulação de incidente real em porta crítica. Status:{" "}
            <strong>{permission === "granted" && desktopEnabled ? "Ativada" : permission}</strong>
          </p>
          <div className="btn-row">
            <button type="button" className="primary" onClick={enableDesktop}>
              <Icon name="bell" size={14} />
              <span>
                {desktopEnabled && permission === "granted"
                  ? "Simular incidente real (Teste)"
                  : "Ativar e testar alerta no computador"}
              </span>
            </button>
            {desktopEnabled && (
              <button type="button" className="ghost" onClick={() => setDesktopEnabled(false)}>
                Desativar
              </button>
            )}
          </div>
        </section>

        <form className="notify-section" onSubmit={sendTest}>
          <h4>2. Integração Externa (Telegram ou Webhook HTTPS)</h4>
          <label htmlFor="notify-channel">Canal de Destino</label>
          <select id="notify-channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="telegram">Telegram (Bot API oficial)</option>
            <option value="discord">Discord (Webhook oficial)</option>
            <option value="slack">Slack (Incoming Webhook)</option>
            <option value="teams">Microsoft Teams (Webhook corporativo)</option>
          </select>

          {channel === "telegram" ? (
            <div className="form-grid">
              <div>
                <label htmlFor="tg-token">Bot Token (@BotFather)</label>
                <input
                  id="tg-token"
                  className="mono"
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
                  className="mono"
                  type="text"
                  placeholder="-100123456789"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div style={{ margin: "10px 0" }}>
              <label htmlFor="webhook-url">Endpoint Webhook (somente HTTPS homologado)</label>
              <input
                id="webhook-url"
                className="mono"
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

          <label htmlFor="notify-sev" style={{ marginTop: 10 }}>
            Limiar de Severidade
          </label>
          <select id="notify-sev" value={minSeverity} onChange={(e) => setMinSeverity(e.target.value)}>
            <option value="warning">Warning ou superior</option>
            <option value="high">High / Crítico (recomendado)</option>
            <option value="disaster">Somente Disaster</option>
          </select>

          <p className="muted small-note">
            Proteção anti-SSRF ativa: credenciais e webhooks ficam restritos ao <code>sessionStorage</code> e são
            validados contra domínios oficiais no backend.
          </p>

          <div className="btn-row">
            <button type="button" onClick={saveLocal}>
              Salvar preferências
            </button>
            <button className="primary" type="submit" disabled={sending}>
              <Icon name="send" size={13} />
              <span>{sending ? "Disparando…" : "Disparar alerta de teste"}</span>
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
