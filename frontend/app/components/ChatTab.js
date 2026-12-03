"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import { triggerDesktopNotification } from "./NotificationsModal";
import { getLlmHeaders } from "../lib/llmHeaders";

const QUICK_PROMPTS = [
  { label: "Saúde SW-IND-01 (48h)", text: "Quero ver a saúde do switch SW-IND-01 nos últimos 2 dias", window: 48 },
  { label: "Saúde por IP 10.20.30.2 (3h)", text: "Como está o switch 10.20.30.2 nas últimas 3 horas?", window: 3 },
  { label: "Portas críticas com alerta", text: "Alguma porta crítica apresentou flapping ou erro nas últimas 48 horas?", window: 48 },
  { label: "Temperatura / CPU SW-IND-03", text: "Verifique a saúde de hardware e CPU do SW-IND-03 nas últimas 24 horas", window: 24 },
];

const CHAT_ERRORS = {
  llm_rate_limited: "Limite de requisições do provedor de IA atingido. Aguarde alguns segundos e tente novamente.",
  llm_unavailable: "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida e tente novamente.",
  llm_invalid_response: "A resposta do agente de IA não passou na validação. Tente reformular a pergunta.",
};

export default function ChatTab({ initialQuery, desktopEnabled }) {
  const [switches, setSwitches] = useState([]);
  const [message, setMessage] = useState("");
  const [windowHours, setWindowHours] = useState(24);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState(null);

  useEffect(() => {
    fetch("/api/fleet/switches")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.switches) setSwitches(data.switches);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialQuery?.text) {
      setMessage(initialQuery.text);
      if (initialQuery.window) setWindowHours(initialQuery.window);
    }
  }, [initialQuery]);

  async function submitQuestion(textToSend, winToSend) {
    const clean = (textToSend ?? message).trim();
    const win = winToSend ?? windowHours;
    if (!clean) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getLlmHeaders() },
        body: JSON.stringify({ message: clean, window_hours: win }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(CHAT_ERRORS[data.error] || "Não foi possível consultar o Chat Operacional.");
      setReply(data);
      if (desktopEnabled && data.severity === "critical") {
        triggerDesktopNotification("Alerta Crítico no Chat Operacional", data.answer.slice(0, 140));
      }
    } catch (err) {
      setError(err.message || "Erro de conexão com o backend.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    submitQuestion();
  }

  const swHealth = reply?.facts?.switch_health;

  return (
    <div className="workspace">
      <aside className="scenario-panel">
        <div className="panel-heading">
          <span className="section-icon" aria-hidden="true">
            ◈
          </span>
          <h2>Chat Operacional</h2>
        </div>
        <p>
          Pergunte em linguagem natural usando <strong>hostname ou IP</strong> e escolha o período. Uma única LLM usa
          Tool Calling sobre workers determinísticos em Python.
        </p>

        <form onSubmit={handleSubmit}>
          <label htmlFor="chat-window">Janela padrão</label>
          <select
            id="chat-window"
            value={windowHours}
            onChange={(e) => setWindowHours(Number(e.target.value))}
            disabled={loading}
          >
            <option value={3}>Últimas 3 horas (history detalhado)</option>
            <option value={24}>Últimas 24 horas (trends horários)</option>
            <option value={48}>Últimos 2 dias / 48h (trends horários)</option>
          </select>

          <label htmlFor="chat-input" style={{ marginTop: 14 }}>
            Pergunta operacional
          </label>
          <textarea
            id="chat-input"
            rows={4}
            placeholder="Ex.: Quero ver a saúde do switch SW-IND-01 nos últimos 2 dias ou do 10.20.30.2 nas últimas 3 horas"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={loading}
          />
          <button className="primary" type="submit" disabled={loading || !message.trim()}>
            {loading ? "Consultando tools e analisando…" : "Consultar agente"}
          </button>
        </form>

        <div className="quick-box">
          <h3>Sugestões rápidas</h3>
          <div className="chip-col">
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="chip-btn"
                disabled={loading}
                onClick={() => {
                  setMessage(item.text);
                  setWindowHours(item.window);
                  submitQuestion(item.text, item.window);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {switches.length > 0 && (
          <details className="fleet-mini">
            <summary>Switches disponíveis no parque ({switches.length})</summary>
            <ul>
              {switches.map((sw) => (
                <li key={sw.hostname}>
                  <code>{sw.hostname}</code> · {sw.ip}{" "}
                  <span className={`dot-status ${sw.health_status}`} title={sw.health_status} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </aside>

      <div className="analysis">
        <section className="result-panel" aria-busy={loading}>
          <div className="panel-heading spread">
            <div>
              <h2>Resposta do Copiloto Cisco</h2>
              <p className="muted">Fatos consolidados em Python exibidos lado a lado com a síntese da IA.</p>
            </div>
            {reply && (
              <span className={`pill sev-${reply.severity}`}>
                {reply.severity === "critical"
                  ? "Crítico"
                  : reply.severity === "warning"
                    ? "Atenção"
                    : reply.severity === "healthy"
                      ? "Saudável"
                      : "Informativo"}
              </span>
            )}
          </div>

          {loading && <p className="loading-message">Acionando ferramentas determinísticas e gerando síntese…</p>}
          {error && (
            <div className="error" role="alert">
              <strong>Não foi possível consultar</strong>
              <p>{error}</p>
            </div>
          )}

          {reply ? (
            <>
              <div className="diagnosis-intro">
                <h3>{reply.answer}</h3>
                {reply.tools_used?.length > 0 && (
                  <div className="rag-scores">
                    <span className="muted">Tools acionadas:</span>
                    {reply.tools_used.map((t, idx) => (
                      <span key={idx} className="chip">
                        {t.tool}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {swHealth && (
                <div className="facts-panel">
                  <h4>
                    Fatos Consolidados (Python) — {swHealth.hostname} ({swHealth.ip}) · {swHealth.window_hours}h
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
                  <p className="muted small-note">
                    Coleta: {swHealth.collection_mode} · Modelo: {swHealth.model} · Uptime: {swHealth.uptime_hours}h
                  </p>
                </div>
              )}

              <div className="diagnosis-grid">
                <section>
                  <h4>Destaques operacionais</h4>
                  {reply.highlights?.length ? (
                    <ul>
                      {reply.highlights.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">Nenhum destaque crítico.</p>
                  )}
                  <h4>Ações recomendadas</h4>
                  <ol>
                    {(reply.recommended_actions || []).map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </section>

                <section className="sources">
                  <h4>Fontes consultadas (RAG Cisco)</h4>
                  {reply.sources?.length ? (
                    reply.sources.map((src) => (
                      <details key={src.id}>
                        <summary>
                          {src.doc}
                          <span>{src.section}</span>
                        </summary>
                        <blockquote>{src.excerpt}</blockquote>
                        <small>Referência: {src.id}</small>
                      </details>
                    ))
                  ) : (
                    <p className="muted">Resposta baseada diretamente nas métricas consolidadas.</p>
                  )}
                </section>
              </div>

              {reply.cisco_commands?.length > 0 && (
                <section className="script">
                  <div>
                    <h4>Comandos Cisco IOS sugeridos (somente leitura)</h4>
                    <span className="warning">Revise antes de executar</span>
                  </div>
                  <pre tabIndex="0">
                    <code>{reply.cisco_commands.join("\n")}</code>
                  </pre>
                </section>
              )}

              <TransparencyCard transparency={reply.transparency} />
            </>
          ) : (
            !loading &&
            !error && (
              <p className="muted empty-result">
                Digite um hostname ou IP (ex.: <code>SW-IND-01</code> ou <code>10.20.30.1</code>) e a janela desejada, ou
                clique em uma sugestão rápida ao lado.
              </p>
            )
          )}
        </section>
      </div>
    </div>
  );
}
