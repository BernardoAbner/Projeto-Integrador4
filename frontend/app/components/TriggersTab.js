"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import CodeTerminal from "./CodeTerminal";
import { Icon } from "./Icons";
import { extractLlmErrorDetail, getLlmHeaders } from "../lib/llmHeaders";

const TRIGGER_ERRORS = {
  llm_rate_limited: "Limite de requisições do provedor de IA atingido. Aguarde alguns segundos e tente novamente.",
  llm_unavailable:
    "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida na aba 'IA & Tokens' e tente novamente.",
  llm_invalid_response: "O modelo de IA retornou uma resposta que não pôde ser validada. Tente novamente.",
};

const SUBTABS = [
  { id: "catalog", label: "Catálogo Cisco IOS", icon: "layers" },
  { id: "manage", label: "Criar / Gerenciar com IA", icon: "sparkles" },
  { id: "translate", label: "Tradutor Zabbix → Português", icon: "translate" },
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
      if (!res.ok) {
        const detail = extractLlmErrorDetail(res);
        throw new Error(detail || TRIGGER_ERRORS[data.error] || "Não foi possível gerar a proposta.");
      }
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
        const detail = extractLlmErrorDetail(res);
        const msg =
          detail || Object.values(data.fields || {})[0] || TRIGGER_ERRORS[data.error] || "Falha ao traduzir trigger.";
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
            <Icon name={item.icon} size={14} />
            <span>{item.label}</span>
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
                Triggers estáticas e Trigger Prototypes vinculados a regras de descoberta (LLD). Selecione Traduzir para
                inspecionar qualquer expressão.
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
                  <th>Trigger / Escopo LLD</th>
                  <th>Severidade</th>
                  <th>Expressão Zabbix</th>
                  <th>Estado</th>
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
                        )}
                        <span className="muted mono">{t.mib_oid}</span>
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
                          <Icon name="translate" size={12} />
                          <span>Traduzir</span>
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
            <span className="section-icon">
              <Icon name="zap" size={16} />
            </span>
            <div>
              <h2>Governança de Triggers em Linguagem Natural</h2>
              <p className="muted">
                Descreva a regra em português: o agente infere automaticamente escopo Normal vs. Low-Level Discovery
                (LLD) e submete a proposta para aprovação humana obrigatória.
              </p>
            </div>
          </div>

          <form onSubmit={handlePropose} style={{ marginTop: 18 }}>
            <label htmlFor="nl-trigger">Instrução operacional</label>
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
                <Icon name="sparkles" size={14} />
                <span>{proposing ? "Montando proposta…" : "Gerar proposta para revisão"}</span>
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
                Exemplo silenciamento (manutenção)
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
              <div className="pill-row" style={{ marginBottom: 10 }}>
                <span className="pill anomaly">Aprovação humana pendente</span>
                <span className="pill">Operação: {proposal.action.toUpperCase()}</span>
                {proposal.proposed_trigger && (
                  <span className="pill pi3-pill">
                    {proposal.proposed_trigger.trigger_type === "discovery_prototype"
                      ? `Regra LLD: ${proposal.proposed_trigger.discovery_rule_name}`
                      : "Trigger Normal (host/porta)"}
                  </span>
                )}
              </div>
              <p>
                <strong>Justificativa técnica:</strong> {proposal.explanation}
              </p>
              <p>
                <strong>Impacto estimado:</strong> {proposal.impact_summary}
              </p>
              {proposal.proposed_trigger && (
                <CodeTerminal
                  title="Definição Zabbix 7.0 Proposta"
                  code={`Nome: ${proposal.proposed_trigger.name}\nExpressão: ${proposal.proposed_trigger.expression}\nRecuperação: ${proposal.proposed_trigger.recovery_expression || "(nenhuma)"}`}
                />
              )}
              <div className="btn-row">
                <button
                  type="button"
                  className="primary"
                  onClick={handleConfirmProposal}
                  disabled={confirming}
                >
                  <Icon name="check" size={14} />
                  <span>{confirming ? "Aplicando…" : "Confirmar e Aplicar no Catálogo"}</span>
                </button>
                <button type="button" onClick={() => setProposal(null)} disabled={confirming}>
                  Descartar proposta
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
            <span className="section-icon">
              <Icon name="translate" size={16} />
            </span>
            <div>
              <h2>Tradutor Estrutural Zabbix → Linguagem Natural</h2>
              <p className="muted">
                Interprete expressões Zabbix complexas com detalhamento de condição de disparo, recuperação, riscos de
                falso positivo e comandos Cisco IOS correlatos.
              </p>
            </div>
          </div>

          <form onSubmit={handleTranslate} style={{ marginTop: 18 }}>
            <label htmlFor="zbx-expr">Expressão de Problema (Zabbix)</label>
            <textarea
              id="zbx-expr"
              className="mono"
              rows={3}
              value={exprInput}
              onChange={(e) => setExprInput(e.target.value)}
              disabled={translating}
            />
            <label htmlFor="zbx-rec" style={{ marginTop: 12 }}>
              Expressão de Recuperação (opcional)
            </label>
            <input
              id="zbx-rec"
              className="mono"
              type="text"
              value={recInput}
              onChange={(e) => setRecInput(e.target.value)}
              disabled={translating}
            />
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button className="primary" type="submit" disabled={translating || !exprInput.trim()}>
                <Icon name="translate" size={14} />
                <span>{translating ? "Traduzindo expressão…" : "Traduzir expressão"}</span>
              </button>
            </div>
          </form>

          {translation && (
            <div className="translation-box">
              <h3 style={{ marginBottom: 10 }}>{translation.plain_summary}</h3>
              <p>
                <strong>Objeto monitorado:</strong> {translation.monitors}
              </p>
              <p>
                <strong>Condição de disparo:</strong> {translation.fire_condition}
              </p>
              <p>
                <strong>Condição de recuperação:</strong> {translation.recovery_condition}
              </p>
              {translation.false_positive_risks?.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <strong>Riscos de falso positivo e recomendações:</strong>
                  <ul>
                    {translation.false_positive_risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {translation.cisco_commands?.length > 0 && (
                <CodeTerminal
                  title="Cisco IOS CLI · Verificação Correlata"
                  code={translation.cisco_commands.join("\n")}
                />
              )}
              <TransparencyCard transparency={translation.transparency} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
