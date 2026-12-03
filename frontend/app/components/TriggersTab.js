"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";

const TRIGGER_ERRORS = {
  llm_rate_limited: "Limite de requisições do provedor de IA atingido. Aguarde alguns segundos e tente novamente.",
  llm_unavailable: "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida e tente novamente.",
  llm_invalid_response: "O modelo de IA retornou uma resposta que não pôde ser validada. Tente novamente.",
};

export default function TriggersTab() {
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
        headers: { "Content-Type": "application/json" },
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
        headers: { "Content-Type": "application/json" },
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
      {error && (
        <div className="error" role="alert">
          <strong>Atenção</strong>
          <p>{error}</p>
        </div>
      )}

      <div className="two-col-grid">
        {/* 1. CRUD em Linguagem Natural (Human-in-the-Loop + LLD automático) */}
        <section className="result-panel">
          <div className="panel-heading">
            <span className="section-icon" aria-hidden="true">
              ⚡
            </span>
            <div>
              <h2>Gerenciar Triggers em Linguagem Natural</h2>
              <p className="muted">
                Não precisa saber macros Zabbix: o agente identifica sozinho se é Trigger Normal ou Regra de Descoberta
                (LLD) e sempre pede confirmação.
              </p>
            </div>
          </div>

          <form onSubmit={handlePropose} style={{ marginTop: 16 }}>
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

        {/* 2. Tradutor de Trigger Zabbix -> Português */}
        <section className="result-panel">
          <div className="panel-heading">
            <span className="section-icon" aria-hidden="true">
              ⇄
            </span>
            <div>
              <h2>Tradutor de Trigger Zabbix → Português</h2>
              <p className="muted">Cole qualquer expressão Zabbix (oficial ou customizada) para entender o que ela faz.</p>
            </div>
          </div>

          <form onSubmit={handleTranslate} style={{ marginTop: 16 }}>
            <label htmlFor="zbx-expr">Expressão da Trigger</label>
            <textarea
              id="zbx-expr"
              rows={2}
              value={exprInput}
              onChange={(e) => setExprInput(e.target.value)}
              disabled={translating}
            />
            <label htmlFor="zbx-rec" style={{ marginTop: 10 }}>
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
      </div>

      {/* 3. Catálogo Oficial Cisco IOS + Customizadas */}
      <section className="result-panel">
        <div className="panel-heading spread">
          <div>
            <h2>Catálogo de Triggers — Template Oficial Cisco IOS by SNMP ({visible.length})</h2>
            <p className="muted">Inclui Triggers Normais e Trigger Prototypes vinculados às regras de descoberta (LLD).</p>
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
                    <span className={`pill sev-${t.severity === "disaster" || t.severity === "high" ? "critical" : "warning"}`}>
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
    </div>
  );
}
