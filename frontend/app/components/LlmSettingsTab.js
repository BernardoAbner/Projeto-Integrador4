"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icons";
import { clearLlmConfig, readLlmConfig, saveLlmConfig } from "../lib/llmHeaders";

const MODULE_LABELS = {
  diagnose: "Diagnóstico Cisco & PI III",
  chat: "Chat Operacional (Tool Calling)",
  trigger_translate: "Tradutor de Triggers",
  trigger_propose: "Governança de Triggers",
};

const fmt = (v) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v);

function TokenHistoryChart({ history = [] }) {
  if (!history.length) {
    return (
      <div className="empty-chart" style={{ minHeight: 195 }}>
        <Icon name="bi" size={24} className="muted" />
        <h3 style={{ marginTop: 10 }}>Nenhuma requisição registrada nesta sessão</h3>
        <p>
          Configure sua API Key acima e execute um diagnóstico, consulta no chat ou tradução de trigger para acompanhar
          a curva de tokens de entrada e saída em tempo real.
        </p>
      </div>
    );
  }
  const maxTotal = Math.max(...history.map((h) => h.total_tokens || 1), 100);
  const barWidth = Math.max(18, Math.min(42, Math.floor(520 / history.length) - 8));
  const gap = 8;
  const totalWidth = Math.max(560, history.length * (barWidth + gap) + 70);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${totalWidth} 215`} role="img" aria-label="Consumo de tokens por chamada">
        {[0, 0.5, 1].map((r) => {
          const y = 175 - r * 140;
          return (
            <g key={r}>
              <line x1="50" x2={totalWidth - 15} y1={y} y2={y} stroke="var(--chart-grid)" strokeDasharray="3 5" />
              <text x="44" y={y + 4} textAnchor="end">
                {Math.round(maxTotal * r)}
              </text>
            </g>
          );
        })}
        {history.map((item, idx) => {
          const x = 58 + idx * (barWidth + gap);
          const pH = (item.prompt_tokens / maxTotal) * 140;
          const cH = (item.completion_tokens / maxTotal) * 140;
          const yComp = 175 - pH - cH;
          const yPrompt = 175 - pH;
          return (
            <g key={item.id || idx}>
              <rect x={x} y={yPrompt} width={barWidth} height={Math.max(1, pH)} fill="var(--blue)" rx="2.5">
                <title>
                  #{idx + 1} {item.module}: {item.prompt_tokens} prompt tokens
                </title>
              </rect>
              <rect x={x} y={yComp} width={barWidth} height={Math.max(1, cH)} fill="var(--status-ok)" rx="2.5">
                <title>
                  #{idx + 1} {item.module}: {item.completion_tokens} completion tokens
                </title>
              </rect>
              <text x={x + barWidth / 2} y="196" textAnchor="middle">
                #{idx + 1}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        <span>
          <i className="legend-line" />
          Tokens de entrada (Prompt)
        </span>
        <span>
          <i className="legend-line green" />
          Tokens de saída (Completion)
        </span>
      </figcaption>
    </figure>
  );
}

export default function LlmSettingsTab() {
  const [providersMeta, setProvidersMeta] = useState({
    server_default_configured: false,
    server_default_model: "openai/gpt-oss-120b",
    providers: [],
  });
  const [provider, setProvider] = useState("groq");
  const [model, setModel] = useState("openai/gpt-oss-120b");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [dailyBudget, setDailyBudget] = useState(100000);
  const [testing, setTesting] = useState(false);
  const [liveModels, setLiveModels] = useState({ provider: "", recommended: [], available: [] });
  const [statusMsg, setStatusMsg] = useState({ type: "", text: "" });
  const [usage, setUsage] = useState({
    kpis: { calls: 0, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, avg_tokens_per_call: 0, avg_latency_ms: 0 },
    by_module: [],
    history: [],
  });

  async function refreshData() {
    try {
      const [provRes, usageRes] = await Promise.all([
        fetch("/api/llm/providers", { cache: "no-store" }),
        fetch("/api/llm/usage", { cache: "no-store" }),
      ]);
      if (provRes.ok) setProvidersMeta(await provRes.json());
      if (usageRes.ok) setUsage(await usageRes.json());
    } catch {
      // Backend offline
    }
  }

  useEffect(() => {
    const saved = readLlmConfig();
    const initialProvider = saved.provider || "groq";
    const initialModel = saved.model || "openai/gpt-oss-120b";
    const initialKey = saved.apiKey || "";
    setProvider(initialProvider);
    setModel(initialModel);
    setApiKey(initialKey);
    refreshData();
    if (initialKey.trim()) {
      fetchLiveModels({ provider: initialProvider, model: initialModel, apiKey: initialKey, silent: true });
    }
  }, []);

  const activeProviderObj = providersMeta.providers.find((p) => p.id === provider);

  async function fetchLiveModels({ provider: p, model: m, apiKey: k, silent = false }) {
    setTesting(true);
    if (!silent) setStatusMsg({ type: "", text: "" });
    try {
      const headers = {};
      if (k && k.trim()) {
        headers["X-LLM-Provider"] = p || "groq";
        if (m && m.trim()) headers["X-LLM-Model"] = m.trim();
        headers["X-LLM-Api-Key"] = k.trim();
      }
      const res = await fetch("/api/llm/test", { method: "POST", headers });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          Object.values(data.fields || {})[0] ||
          "Falha ao consultar modelos na API. Verifique o token, o provedor escolhido e a conexão.";
        throw new Error(msg);
      }
      const rec = Array.isArray(data.recommended_models) ? data.recommended_models : [];
      const avail = Array.isArray(data.available_models) ? data.available_models : [];
      setLiveModels({ provider: data.provider || p, recommended: rec, available: avail });
      if (!data.model_verified && rec.length > 0 && !silent) {
        setStatusMsg({
          type: "err",
          text: `Chave aceita (${avail.length} modelos de chat carregados), mas '${data.model}' não consta na API. Escolha um dos modelos recomendados acima (ex.: ${rec[0].id}).`,
        });
      } else if (!silent) {
        setStatusMsg({
          type: "ok",
          text: `Conexão validada! ${avail.length} modelos de chat carregados da API ${data.provider} (${data.latency_ms} ms).`,
        });
      }
    } catch (err) {
      if (!silent) setStatusMsg({ type: "err", text: err.message });
    } finally {
      setTesting(false);
    }
  }

  function handleProviderChange(nextId) {
    setProvider(nextId);
    const meta = providersMeta.providers.find((p) => p.id === nextId);
    if (meta) setModel(meta.default_model);
    setLiveModels({ provider: "", recommended: [], available: [] });
    setStatusMsg({ type: "", text: "" });
  }

  function handleSelectModel(nextModel) {
    setModel(nextModel);
    if (apiKey.trim()) {
      saveLlmConfig({ provider, model: nextModel, apiKey: apiKey.trim() });
    }
  }

  function handleSave(e) {
    e.preventDefault();
    if (!apiKey.trim()) {
      setStatusMsg({ type: "err", text: "Informe uma chave de API (token) para ativar o provedor na sessão." });
      return;
    }
    saveLlmConfig({ provider, model: model.trim(), apiKey: apiKey.trim() });
    setStatusMsg({
      type: "ok",
      text: `Credencial ativada na sessão (${provider} · ${model.trim()}). Carregando catálogo real de modelos da API…`,
    });
    fetchLiveModels({ provider, model: model.trim(), apiKey: apiKey.trim(), silent: false });
  }

  function handleResetDefault() {
    clearLlmConfig();
    setApiKey("");
    setProvider("groq");
    setModel(providersMeta.server_default_model || "openai/gpt-oss-120b");
    setLiveModels({ provider: "", recommended: [], available: [] });
    setStatusMsg({
      type: "ok",
      text: "Credencial de sessão removida. O console retornou à configuração padrão do servidor.",
    });
  }

  async function handleTestConnection() {
    if (apiKey.trim()) {
      saveLlmConfig({ provider, model: model.trim(), apiKey: apiKey.trim() });
    }
    await fetchLiveModels({ provider, model: model.trim(), apiKey: apiKey.trim(), silent: false });
  }

  async function handleClearUsage() {
    await fetch("/api/llm/usage", { method: "DELETE" });
    await refreshData();
  }

  const hasSessionKey = Boolean(apiKey.trim());
  const budgetPct = Math.min(100, Math.round((usage.kpis.total_tokens / Math.max(dailyBudget, 1)) * 100));
  const maxModTokens = Math.max(...usage.by_module.map((m) => m.total_tokens), 1);

  return (
    <div className="stack-layout">
      <section className="result-panel">
        <div className="panel-heading spread">
          <div style={{ display: "flex", gap: 11, alignItems: "center" }}>
            <span className="section-icon">
              <Icon name="key" size={16} />
            </span>
            <div>
              <h2>Credenciais do Agente de IA (BYOK) & Governança de Tokens</h2>
              <p className="muted">
                Configure sua API Key na sessão do navegador com validação anti-SSRF e audite o custo operacional.
              </p>
            </div>
          </div>
          <span
            className={
              hasSessionKey || providersMeta.server_default_configured ? "pill sev-healthy" : "pill anomaly"
            }
          >
            {hasSessionKey
              ? `Sessão ativa (${provider})`
              : providersMeta.server_default_configured
                ? "Chave padrão do servidor ativa"
                : "Sem credencial configurada"}
          </span>
        </div>

        <form onSubmit={handleSave} className="llm-form-grid">
          <div>
            <label htmlFor="llm-provider">Provedor Homologado (Allowlist HTTPS)</label>
            <select
              id="llm-provider"
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
            >
              {(providersMeta.providers.length
                ? providersMeta.providers
                : [{ id: "groq", label: "GroqCloud (Free Tier / Alta Velocidade)", suggested_models: ["openai/gpt-oss-120b"] }]
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="llm-model">
              Modelo{" "}
              {liveModels.provider === provider && liveModels.available.length > 0 && (
                <span className="muted" style={{ fontWeight: 400 }}>
                  ({liveModels.available.length} disponíveis na API)
                </span>
              )}
            </label>
            {liveModels.provider === provider && liveModels.available.length > 0 ? (
              <select
                id="llm-model"
                className="mono"
                value={liveModels.available.includes(model) ? model : ""}
                onChange={(e) => {
                  if (e.target.value) handleSelectModel(e.target.value);
                }}
              >
                {!liveModels.available.includes(model) && (
                  <option value="">{model ? `${model} (atual — fora da lista)` : "Selecione um modelo…"}</option>
                )}
                {liveModels.recommended.length > 0 && (
                  <optgroup label="Recomendados para WiseNet AI (JSON + Tool Calling)">
                    {liveModels.recommended.map((item) => (
                      <option key={`rec-${item.id}`} value={item.id}>
                        ★ {item.id} — {item.reason}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={`Todos os modelos de chat da API (${liveModels.available.length})`}>
                  {liveModels.available.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
              </select>
            ) : (
              <input
                id="llm-model"
                className="mono"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Ex.: gemini-2.5-flash ou openai/gpt-oss-120b"
              />
            )}

            {liveModels.provider === provider && liveModels.recommended.length > 0 ? (
              <div className="rag-scores" style={{ marginTop: 7 }}>
                <span className="muted" style={{ fontSize: 11 }}>
                  Recomendados:
                </span>
                {liveModels.recommended.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`chip-btn mono ${model === item.id ? "chip-toggle active" : ""}`}
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    title={item.reason}
                    onClick={() => handleSelectModel(item.id)}
                  >
                    {item.id}
                  </button>
                ))}
              </div>
            ) : (
              activeProviderObj?.suggested_models?.length > 0 && (
                <div className="rag-scores" style={{ marginTop: 7 }}>
                  <span className="muted" style={{ fontSize: 11 }}>
                    Sugestões iniciais (teste a chave para listar todos da API):
                  </span>
                  {activeProviderObj.suggested_models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="chip-btn mono"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() => handleSelectModel(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>

          <div className="llm-key-field">
            <label htmlFor="llm-key">Token / API Key do Agente</label>
            <div className="key-input-row">
              <input
                id="llm-key"
                className="mono"
                type={showKey ? "text" : "password"}
                autoComplete="off"
                placeholder="Cole sua chave de API aqui (ex.: gsk_... / sk-...)"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <button type="button" className="small-btn" onClick={() => setShowKey((s) => !s)}>
                <Icon name={showKey ? "eye-off" : "eye"} size={14} />
                <span>{showKey ? "Ocultar" : "Mostrar"}</span>
              </button>
            </div>
            <p className="muted small-note">
              Isolamento de segurança: sua credencial permanece exclusivamente no <code>sessionStorage</code> do
              navegador, jamais é persistida em disco ou logs do backend e só trafega para endpoints da allowlist.
            </p>
          </div>

          <div className="btn-row" style={{ gridColumn: "1 / -1", marginTop: 4 }}>
            <button type="submit" className="primary">
              <Icon name="check" size={14} />
              <span>Ativar token na sessão</span>
            </button>
            <button type="button" onClick={handleTestConnection} disabled={testing}>
              <Icon name="activity" size={14} />
              <span>{testing ? "Validando endpoint…" : "Testar conectividade"}</span>
            </button>
            <button type="button" className="ghost" onClick={handleResetDefault}>
              Restaurar padrão do servidor
            </button>
          </div>
        </form>

        {statusMsg.text && (
          <div className={statusMsg.type === "err" ? "error" : "notice"} role="status">
            {statusMsg.text}
          </div>
        )}
      </section>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span>Volume Total de Tokens</span>
          <strong>{fmt(usage.kpis.total_tokens)}</strong>
          <small className="muted">
            Prompt: {fmt(usage.kpis.prompt_tokens)} · Completion: {fmt(usage.kpis.completion_tokens)}
          </small>
        </div>
        <div className="kpi-card">
          <span>Requisições na Sessão</span>
          <strong>{usage.kpis.calls}</strong>
          <small className="muted">Latência média: {Math.round(usage.kpis.avg_latency_ms)} ms</small>
        </div>
        <div className="kpi-card">
          <span>Consumo Médio / Requisição</span>
          <strong>{fmt(usage.kpis.avg_tokens_per_call)}</strong>
          <small className="muted">Otimizado via pré-consolidação Python</small>
        </div>
        <div className="kpi-card">
          <span>Orçamento Diário ({budgetPct}%)</span>
          <strong className={budgetPct >= 85 ? "text-danger" : budgetPct >= 60 ? "text-warn" : ""}>
            {fmt(usage.kpis.total_tokens)} / {fmt(dailyBudget)}
          </strong>
          <div className="rank-track" style={{ marginTop: 8 }}>
            <div
              className={`rank-fill ${budgetPct >= 85 ? "critical" : budgetPct >= 60 ? "warning" : "healthy"}`}
              style={{ width: `${Math.max(2, budgetPct)}%` }}
            />
          </div>
        </div>
      </div>

      <div className="two-col-grid">
        <section className="result-panel">
          <div className="panel-heading spread">
            <div>
              <h3>Curva de Consumo por Requisição (Prompt vs. Completion)</h3>
              <p className="muted">Rastreamento individual das chamadas realizadas ao provedor LLM.</p>
            </div>
            <div className="action-row">
              <button type="button" className="small-btn" onClick={refreshData}>
                <Icon name="refresh" size={12} />
                <span>Atualizar</span>
              </button>
              <button type="button" className="small-btn danger" onClick={handleClearUsage}>
                Zerar sessão
              </button>
            </div>
          </div>
          <TokenHistoryChart history={usage.history} />
        </section>

        <section className="result-panel">
          <div className="panel-heading spread">
            <div>
              <h3>Distribuição por Módulo & Teto Orçamentário</h3>
              <p className="muted">Audite o custo relativo de cada módulo operacional e ajuste sua cota diária.</p>
            </div>
          </div>

          <div style={{ marginTop: 12, marginBottom: 16 }}>
            <label htmlFor="budget-input">Cota Diária de Referência (tokens)</label>
            <input
              id="budget-input"
              type="number"
              min={5000}
              step={5000}
              value={dailyBudget}
              onChange={(e) => setDailyBudget(Math.max(5000, Number(e.target.value) || 5000))}
            />
          </div>

          {usage.by_module.length ? (
            <div className="bars">
              {usage.by_module.map((mod) => (
                <div key={mod.module} className="bar-row">
                  <span>
                    {MODULE_LABELS[mod.module] || mod.module} ({mod.calls}x)
                  </span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.max(8, (mod.total_tokens / maxModTokens) * 100)}%` }}
                    />
                  </div>
                  <strong className="mono">{fmt(mod.total_tokens)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small-note">Ainda não há consumo registrado por módulo nesta sessão.</p>
          )}
        </section>
      </div>

      {usage.history.length > 0 && (
        <section className="result-panel">
          <h3>Log de Auditoria de Inferências</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp (UTC)</th>
                  <th>Módulo</th>
                  <th>Provedor / Modelo</th>
                  <th>Prompt</th>
                  <th>Completion</th>
                  <th>Total</th>
                  <th>Latência</th>
                </tr>
              </thead>
              <tbody>
                {[...usage.history].reverse().map((row) => (
                  <tr key={row.id}>
                    <td className="mono">{row.timestamp}</td>
                    <td>{MODULE_LABELS[row.module] || row.module}</td>
                    <td>
                      <code className="expr-code">
                        {row.provider} / {row.model}
                      </code>
                    </td>
                    <td>{fmt(row.prompt_tokens)}</td>
                    <td>{fmt(row.completion_tokens)}</td>
                    <td>
                      <strong>{fmt(row.total_tokens)}</strong>
                    </td>
                    <td>{Math.round(row.latency_ms)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
