"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import { getLlmHeaders } from "../lib/llmHeaders";

const TRIGGER_ERRORS = {
  llm_rate_limited: "Limite de requisições do provedor de IA atingido. Aguarde alguns segundos e tente novamente.",
  llm_unavailable: "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida e tente novamente.",
  llm_invalid_response: "O modelo de IA retornou uma resposta que não pôde ser validada. Tente novamente.",
};

const SUBTABS = [
  { id: "catalog", label: "Catálogo Cisco IOS" },
  { id: "manage", label: "Criar / Gerenciar com IA" },
  { id: "translate", label: "Tradutor Zabbix → Português" },
];

export default function TriggersTab() {
  const [subTab, setSubTab] = useState("catalog");
  const [triggers, setTriggers] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState(null);
  const [proposing, setProposing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [propFeedback, setPropFeedback] = useState("");

  const [exprInput, setExprInput] = useState(
    'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.{#SNMPINDEX}],10m,"eq","2")>=3',
  );
  const [recInput, setRecInput] = useState(
    'count(/Cisco IOS by SNMP/net.if.status[ifOperStatus.{#SNMPINDEX}],15m,"eq","2")=0',
  );
  const [translation, setTranslation] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState("");

  async function loadTriggers() {
    try {
      const res = await fetch("/api/triggers", { cache: "no-store" });
      if (res.ok) setTriggers(await res.json());
    } catch {
      setError("Não foi possível carregar o catálogo de triggers Cisco.");
    }
  }

  useEffect(() => {
    loadTriggers();
  }, []);

  async function handlePropose(e) {
    e.preventDefault();
    if (!instruction.trim()) return;
    setProposing(true);
    setError("");
    setPropFeedback("");
    setProposal(null);
    try {
      const res = await fetch("/api/triggers/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getLlmHeaders() },
        body: JSON.stringify({ instruction: instruction.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(TRIGGER_ERRORS[data.error] || "Não foi possível gerar a proposta.");
      setProposal(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setProposing(false);
    }
  }

  async function handleConfirmProposal() {
    if (!proposal) return;
    setConfirming(true);
    setError("");
    try {
      const res = await fetch("/api/triggers/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal_id: proposal.proposal_id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Não foi possível aplicar a proposta.");
      setPropFeedback(`Ação "${data.action}" confirmada e aplicada no catálogo!`);
      setProposal(null);
      setInstruction("");
      await loadTriggers();
    } catch (err) {
      setError(`Falha na confirmação: ${err.message}`);
    } finally {
      setConfirming(false);
    }
  }

  async function handleTranslate(e, customExpr, customRec, customName) {
    if (e) e.preventDefault();
    const expr = (customExpr ?? exprInput).trim();
    const rec = (customRec ?? recInput).trim();
    if (!expr) return;
    setTranslating(true);
    setError("");
    try {
      const res = await fetch("/api/triggers/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getLlmHeaders() },
        body: JSON.stringify({ expression: expr, recovery_expression: rec, trigger_name: customName || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = Object.values(data.fields || {})[0] || TRIGGER_ERRORS[data.error] || "Falha ao traduzir trigger.";
        throw new Error(msg);
      }
      setTranslation(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setTranslating(false);
    }
  }

  async function toggleSilence(trigger) {
    const nextStatus = trigger.status === "silenced" ? "active" : "silenced";
    await fetch(`/api/triggers/${trigger.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus, silence_minutes: nextStatus === "silenced" ? 120 : null }),
    });
    await loadTriggers();
  }

  async function removeTrigger(id) {
    await fetch(`/api/triggers/${id}`, { method: "DELETE" });
    await loadTriggers();
  }

  const visible =
    categoryFilter === "all" ? triggers : triggers.filter((t) => t.category === categoryFilter);

  return (
    <div className="stack-layout">
      <div className="subtabs" role="tablist" aria-label="Funcionalidades de Triggers Cisco">
        {SUBTABS.map((item) => (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={subTab === item.id}
            className={subTab === item.id ? "subtab active" : "subtab"}
            onClick={() => {
              setSubTab(item.id);
              setError("");
            }}
          >
            {item.label}
            {item.id === "catalog" && <span className="chip">{triggers.length}</span>}
          </button>
        ))}
      </div>

      {error && (
        <div className="error" role="alert">
          <strong>Atenção</strong>
          <p>{error}</p>
        </div>
      )}

      {/* Sub-aba 1: Catálogo Oficial Cisco IOS + Customizadas */}
      {subTab === "catalog" && (
        <section className="result-panel">
          <div className="panel-heading spread">
            <div>
              <h2>Catálogo de Triggers — Template Oficial Cisco IOS by SNMP ({visible.length})</h2>
              <p className="muted">
                Triggers Normais e Trigger Prototypes vinculados às regras de descoberta (LLD). Clique em Traduzir para
                explicar qualquer expressão.
              </p>
            </div>
            <select
              aria-label="Filtrar por categoria"
              style={{ width: "auto" }}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">Todas as categorias</option>
              <option value="interface">Interface</option>
              <option value="bandwidth">Banda / Descartes</option>
              <option value="errors">Erros CRC</option>
              <option value="layer2">Camada 2 / Broadcast</option>
              <option value="system">CPU / Memória</option>
              <option value="hardware">Hardware / ENVMON</option>
              <option value="availability">Disponibilidade</option>
              <option value="custom">Customizadas</option>
            </select>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Trigger / Escopo</th>
                  <th>Severidade</th>
                  <th>Expressão Zabbix</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.name}</strong>
                      <div className="small-meta">
                        {t.trigger_type === "discovery_prototype" ? (
                          <span className="chip">LLD: {t.discovery_rule_name || t.discovery_rule}</span>
                        ) : (
                          <span className="chip">Trigger Normal</span>
                        )}{" "}
                        <span className="muted">{t.mib_oid}</span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`pill sev-${t.severity === "disaster" || t.severity === "high" ? "critical" : "warning"}`}
                      >
                        {t.severity}
                      </span>
                    </td>
                    <td>
                      <code className="expr-code">{t.expression}</code>
                    </td>
                    <td>
                      <span className={t.status === "active" ? "pill" : "pill anomaly"}>
                        {t.status === "active" ? "Ativa" : "Silenciada"}
                      </span>
                    </td>
                    <td>
                      <div className="action-row">
                        <button
                          type="button"
                          className="small-btn"
                          onClick={() => {
                            setExprInput(t.expression);
                            setRecInput(t.recovery_expression || "");
                            setSubTab("translate");
                            handleTranslate(null, t.expression, t.recovery_expression || "", t.name);
                          }}
                        >
                          Traduzir
                        </button>
                        <button type="button" className="small-btn" onClick={() => toggleSilence(t)}>
                          {t.status === "silenced" ? "Reativar" : "Silenciar"}
                        </button>
                        {t.origin === "custom" && (
                          <button type="button" className="small-btn danger" onClick={() => removeTrigger(t.id)}>
                            Remover
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sub-aba 2: CRUD em Linguagem Natural (Human-in-the-Loop + LLD automático) */}
      {subTab === "manage" && (
        <section className="result-panel">
          <div className="panel-heading">
            <span className="section-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            </span>
            <div>
              <h2>Criar, Silenciar ou Remover Triggers em Linguagem Natural</h2>
              <p className="muted">
                Escreva em português simples sem precisar decorar macros: o agente decide sozinho se é Trigger Normal ou
                Regra de Descoberta (LLD) e sempre pede confirmação antes de aplicar.
              </p>
            </div>
          </div>

          <form onSubmit={handlePropose} style={{ marginTop: 18 }}>
            <label htmlFor="nl-trigger">O que você deseja fazer?</label>
            <textarea
              id="nl-trigger"
              rows={3}
              placeholder="Ex.: Me avisa se qualquer porta Cisco cair e voltar 3 vezes em 10 minutos — ou: Silencie a trigger de banda alta por 2 horas"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              disabled={proposing}
            />
            <div className="btn-row">
              <button className="primary" type="submit" disabled={proposing || !instruction.trim()}>
                {proposing ? "Montando proposta…" : "Gerar proposta (revisar antes)"}
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() =>
                  setInstruction("Quero um alerta se qualquer porta Cisco cair e voltar 3 vezes em 10 minutos")
                }
              >
                Exemplo LLD (todas as portas)
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() =>
                  setInstruction("Silencie a trigger de alta utilização de banda por 2 horas para manutenção")
                }
              >
                Exemplo silenciamento
              </button>
            </div>
          </form>

          {propFeedback && (
            <div className="notice" role="status">
              {propFeedback}
            </div>
          )}

          {proposal && (
            <div className="proposal-card">
              <div className="pill-row">
                <span className="pill anomaly">Aguardando confirmação humana</span>
                <span className="pill">Ação: {proposal.action.toUpperCase()}</span>
                {proposal.proposed_trigger && (
                  <span className="pill pi3-pill">
                    {proposal.proposed_trigger.trigger_type === "discovery_prototype"
                      ? `Regra LLD: ${proposal.proposed_trigger.discovery_rule_name}`
                      : "Trigger Normal (host/porta)"}
                  </span>
                )}
              </div>
              <p>
                <strong>Explicação:</strong> {proposal.explanation}
              </p>
              <p>
                <strong>Impacto:</strong> {proposal.impact_summary}
              </p>
              {proposal.proposed_trigger && (
                <pre>
                  <code>
                    {`Nome: ${proposal.proposed_trigger.name}\nExpressão: ${proposal.proposed_trigger.expression}\nRecuperação: ${proposal.proposed_trigger.recovery_expression || "(nenhuma)"}`}
                  </code>
                </pre>
              )}
              <div className="btn-row">
                <button
                  type="button"
                  className="primary"
                  onClick={handleConfirmProposal}
                  disabled={confirming}
                >
                  {confirming ? "Aplicando…" : "Confirmar e Aplicar"}
                </button>
                <button type="button" onClick={() => setProposal(null)} disabled={confirming}>
                  Descartar
                </button>
              </div>
              <TransparencyCard transparency={proposal.transparency} />
            </div>
          )}
        </section>
      )}

      {/* Sub-aba 3: Tradutor de Trigger Zabbix -> Português */}
      {subTab === "translate" && (
        <section className="result-panel">
          <div className="panel-heading">
            <span className="section-icon" aria-hidden="true">
              ⇄
            </span>
            <div>
              <h2>Tradutor de Trigger Zabbix → Linguagem Natural</h2>
              <p className="muted">
                Cole qualquer expressão Zabbix (oficial ou customizada) para entender exatamente o que monitora, quando
                dispara, riscos de falso positivo e comandos Cisco de verificação.
              </p>
            </div>
          </div>

          <form onSubmit={handleTranslate} style={{ marginTop: 18 }}>
            <label htmlFor="zbx-expr">Expressão da Trigger</label>
            <textarea
              id="zbx-expr"
              rows={3}
              value={exprInput}
              onChange={(e) => setExprInput(e.target.value)}
              disabled={translating}
            />
            <label htmlFor="zbx-rec" style={{ marginTop: 12 }}>
              Expressão de recuperação (opcional)
            </label>
            <input
              id="zbx-rec"
              type="text"
              value={recInput}
              onChange={(e) => setRecInput(e.target.value)}
              disabled={translating}
            />
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button className="primary" type="submit" disabled={translating || !exprInput.trim()}>
                {translating ? "Traduzindo…" : "Traduzir trigger"}
              </button>
            </div>
          </form>

          {translation && (
            <div className="translation-box">
              <h4>{translation.plain_summary}</h4>
              <p>
                <strong>Monitora:</strong> {translation.monitors}
              </p>
              <p>
                <strong>Quando dispara:</strong> {translation.fire_condition}
              </p>
              <p>
                <strong>Quando resolve:</strong> {translation.recovery_condition}
              </p>
              {translation.false_positive_risks?.length > 0 && (
                <div>
                  <strong>Riscos / cuidados:</strong>
                  <ul>
                    {translation.false_positive_risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {translation.cisco_commands?.length > 0 && (
                <pre>
                  <code>{translation.cisco_commands.join("\n")}</code>
                </pre>
              )}
              <TransparencyCard transparency={translation.transparency} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
