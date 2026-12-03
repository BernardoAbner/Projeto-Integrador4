"use client";

import { useEffect, useRef, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import { triggerDesktopNotification } from "./NotificationsModal";
import { getLlmHeaders } from "../lib/llmHeaders";

const QUICK_BADGES = [
  { label: "Saúde SW-IND-01 (48h)", text: "Quero ver a saúde do switch SW-IND-01 nos últimos 2 dias", window: 48 },
  { label: "Consultar IP 10.20.30.2 (3h)", text: "Como está o switch 10.20.30.2 nas últimas 3 horas?", window: 3 },
  { label: "Portas críticas com alerta", text: "Alguma porta crítica apresentou flapping ou erro nas últimas 48 horas?", window: 48 },
  { label: "Temperatura e CPU SW-IND-03", text: "Verifique a saúde de hardware e CPU do SW-IND-03 nas últimas 24 horas", window: 24 },
];

const CHAT_ERRORS = {
  llm_rate_limited: "Limite de requisições do provedor de IA atingido. Aguarde alguns segundos e tente novamente.",
  llm_unavailable: "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key na aba 'IA & Tokens' e tente novamente.",
  llm_invalid_response: "A resposta do agente de IA não passou na validação. Tente reformular a pergunta.",
};

export default function ChatTab({ initialQuery, desktopEnabled }) {
  const [switches, setSwitches] = useState([]);
  const [fleetOpen, setFleetOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [windowHours, setWindowHours] = useState(24);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([]);
  const threadEndRef = useRef(null);
  const fleetRef = useRef(null);

  useEffect(() => {
    fetch("/api/fleet/switches")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.switches) setSwitches(data.switches);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    function onOutside(e) {
      if (fleetRef.current && !fleetRef.current.contains(e.target)) {
        setFleetOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (initialQuery?.text) {
      setMessage(initialQuery.text);
      if (initialQuery.window) setWindowHours(initialQuery.window);
    }
  }, [initialQuery]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function submitQuestion(textToSend, winToSend) {
    const clean = (textToSend ?? message).trim();
    const win = winToSend ?? windowHours;
    if (!clean || loading) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: "user",
      text: clean,
      windowHours: win,
      time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setMessage("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getLlmHeaders() },
        body: JSON.stringify({ message: clean, window_hours: win }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(CHAT_ERRORS[data.error] || "Não foi possível consultar o Chat Operacional.");
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          data,
          time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      if (desktopEnabled && data.severity === "critical") {
        triggerDesktopNotification("Alerta Crítico no Chat Operacional", data.answer.slice(0, 140));
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "error",
          text: err.message || "Erro de conexão com o backend.",
          time: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitQuestion();
    }
  }

  return (
    <section className="chat-shell" aria-label="Chat Operacional WiseNet AI">
      {/* Barra superior compacta: Janela padrão + Popover de Switches disponíveis + Limpar */}
      <header className="chat-topbar">
        <div className="chat-topbar-left">
          <div className="chat-avatar">W</div>
          <div>
            <h2>Chat Operacional Cisco</h2>
            <p className="muted">1 LLM com Tool Calling · Coleta e consolidação determinística em Python</p>
          </div>
        </div>

        <div className="chat-topbar-controls">
          <div className="chat-window-picker">
            <label htmlFor="chat-window-top">Janela padrão</label>
            <select
              id="chat-window-top"
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
              disabled={loading}
            >
              <option value={3}>3h (history detalhado)</option>
              <option value={24}>24h (trends horários)</option>
              <option value={48}>48h / 2 dias (trends)</option>
            </select>
          </div>

          <div className="fleet-popover-wrap" ref={fleetRef}>
            <button
              type="button"
              className="small-btn"
              onClick={() => setFleetOpen((v) => !v)}
              aria-expanded={fleetOpen}
            >
              Switches disponíveis ({switches.length}) ▾
            </button>
            {fleetOpen && (
              <div className="fleet-popover" role="listbox" aria-label="Switches do parque">
                <div className="fleet-popover-head">
                  <strong>Clique para consultar um switch</strong>
                  <small className="muted">Hostname ou IP</small>
                </div>
                <div className="fleet-popover-list">
                  {switches.map((sw) => (
                    <button
                      key={sw.hostname}
                      type="button"
                      className="switch-option"
                      onClick={() => {
                        setMessage(
                          `Quero ver a saúde do switch ${sw.hostname} (${sw.ip}) nas últimas ${windowHours} horas`,
                        );
                        setFleetOpen(false);
                      }}
                    >
                      <span className="switch-option-main">
                        <span className={`dot-status ${sw.health_status}`} />
                        <strong>{sw.hostname}</strong>
                        <span className="muted">{sw.ip}</span>
                      </span>
                      <span className="switch-option-sub">{sw.health_score}/100</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              className="small-btn ghost"
              onClick={() => setMessages([])}
              disabled={loading}
            >
              Nova conversa
            </button>
          )}
        </div>
      </header>

      {/* Área de conversa (padrão LLM chat) */}
      <div className="chat-thread" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-empty-icon" aria-hidden="true">
              ◈
            </div>
            <h3>Como posso ajudar na sua rede Cisco agora?</h3>
            <p className="muted">
              Consulte a saúde de qualquer switch por <strong>hostname ou IP</strong>, verifique portas críticas com
              flapping ou peça comandos Cisco IOS somente leitura.
            </p>
            <div className="chat-badges-center">
              {QUICK_BADGES.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="chat-suggestion-badge"
                  disabled={loading}
                  onClick={() => {
                    setWindowHours(item.window);
                    submitQuestion(item.text, item.window);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="msg-row user">
                  <div className="msg-bubble user">
                    <p>{msg.text}</p>
                    <span className="msg-meta">
                      Janela {msg.windowHours}h · {msg.time}
                    </span>
                  </div>
                </div>
              );
            }

            if (msg.role === "error") {
              return (
                <div key={msg.id} className="msg-row assistant">
                  <div className="chat-avatar small">W</div>
                  <div className="msg-bubble error-bubble" role="alert">
                    <strong>Não foi possível responder</strong>
                    <p>{msg.text}</p>
                    <span className="msg-meta">{msg.time}</span>
                  </div>
                </div>
              );
            }

            const reply = msg.data;
            const swHealth = reply?.facts?.switch_health;

            return (
              <div key={msg.id} className="msg-row assistant">
                <div className="chat-avatar small">W</div>
                <div className="msg-bubble assistant">
                  <div className="pill-row" style={{ marginBottom: 8 }}>
                    <span className={`pill sev-${reply.severity}`}>
                      {reply.severity === "critical"
                        ? "Crítico"
                        : reply.severity === "warning"
                          ? "Atenção"
                          : reply.severity === "healthy"
                            ? "Saudável"
                            : "Informativo"}
                    </span>
                    {(reply.tools_used || []).map((t, idx) => (
                      <span key={idx} className="chip">
                        tool: {t.tool}
                      </span>
                    ))}
                    <span className="muted" style={{ fontSize: 11.5, marginLeft: "auto" }}>
                      {msg.time}
                    </span>
                  </div>

                  <p className="assistant-lead">{reply.answer}</p>

                  {swHealth && (
                    <div className="facts-panel">
                      <h4>
                        Fatos Consolidados — {swHealth.hostname} ({swHealth.ip}) · {swHealth.window_hours}h
                      </h4>
                      <div className="kpi-grid compact">
                        <div className="kpi-card">
                          <span>Health Score</span>
                          <strong>{swHealth.health_score}/100</strong>
                        </div>
                        <div className="kpi-card">
                          <span>CPU / Temp máx.</span>
                          <strong>
                            {swHealth.system_stats.cpu_max_pct}% · {swHealth.system_stats.temp_max_c}°C
                          </strong>
                        </div>
                        <div className="kpi-card">
                          <span>Portas críticas afetadas</span>
                          <strong>{swHealth.critical_ports_affected}</strong>
                        </div>
                        <div className="kpi-card">
                          <span>Dados sujos tratados</span>
                          <strong>
                            {swHealth.data_quality.null_samples} null · {swHealth.data_quality.counter_resets} resets
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}

                  {(reply.highlights?.length > 0 || reply.recommended_actions?.length > 0) && (
                    <div className="chat-detail-grid">
                      {reply.highlights?.length > 0 && (
                        <div>
                          <h4>Destaques</h4>
                          <ul>
                            {reply.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {reply.recommended_actions?.length > 0 && (
                        <div>
                          <h4>Ações recomendadas</h4>
                          <ol>
                            {reply.recommended_actions.map((a, i) => (
                              <li key={i}>{a}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  )}

                  {reply.cisco_commands?.length > 0 && (
                    <div className="chat-cli-box">
                      <div className="panel-heading spread">
                        <h4>Cisco IOS CLI (somente leitura)</h4>
                        <span className="warning">Revise antes de executar</span>
                      </div>
                      <pre>
                        <code>{reply.cisco_commands.join("\n")}</code>
                      </pre>
                    </div>
                  )}

                  {reply.sources?.length > 0 && (
                    <details className="chat-sources">
                      <summary>Fontes consultadas no RAG Cisco ({reply.sources.length})</summary>
                      {reply.sources.map((src) => (
                        <div key={src.id} className="chat-source-item">
                          <strong>
                            {src.doc} — {src.section}
                          </strong>
                          <p className="muted">{src.excerpt}</p>
                        </div>
                      ))}
                    </details>
                  )}

                  <TransparencyCard transparency={reply.transparency} />
                </div>
              </div>
            );
          })
        )}

        {loading && (
          <div className="msg-row assistant">
            <div className="chat-avatar small">W</div>
            <div className="msg-bubble assistant typing-bubble">
              <span className="typing-dots">
                <i />
                <i />
                <i />
              </span>
              <span className="muted">Consultando telemetria consolidada e manuais Cisco…</span>
            </div>
          </div>
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Composer inferior padrão chat de LLM */}
      <footer className="chat-composer-wrap">
        {messages.length > 0 && (
          <div className="chat-badges-inline">
            {QUICK_BADGES.map((item) => (
              <button
                key={item.label}
                type="button"
                className="chat-suggestion-badge compact"
                disabled={loading}
                onClick={() => {
                  setWindowHours(item.window);
                  submitQuestion(item.text, item.window);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion();
          }}
        >
          <textarea
            aria-label="Mensagem para o Chat Operacional"
            rows={2}
            placeholder="Pergunte algo... Ex.: Saúde do switch SW-IND-01 nos últimos 2 dias (Enter envia, Shift+Enter quebra linha)"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
          />
          <button
            className="primary chat-send-btn"
            type="submit"
            disabled={loading || !message.trim()}
            aria-label="Enviar mensagem"
          >
            {loading ? "…" : "Enviar ➤"}
          </button>
        </form>
      </footer>
    </section>
  );
}
