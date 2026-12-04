"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import CodeTerminal from "./CodeTerminal";
import RulesPanel, { PreventiveAlerts } from "./RulesPanel";
import DiagnosisActions, { HistoryPanel } from "./DiagnosisActions";
import { Icon } from "./Icons";
import { triggerDesktopNotification } from "./NotificationsModal";
import { extractLlmErrorDetail, getLlmHeaders } from "../lib/llmHeaders";
import { saveToHistory } from "../lib/report";

export const ERRORS = {
  llm_rate_limited:
    "O limite de requisições do provedor de IA foi atingido. Aguarde um momento ou troque o provedor/chave configurada e tente novamente.",
  llm_unavailable:
    "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida na aba 'IA & Tokens' e tente novamente.",
  llm_invalid_response: "O modelo de IA retornou uma resposta que não pôde ser validada. Tente gerar o diagnóstico novamente.",
  invalid_scenario: "Este cenário não está disponível. Recarregue a lista de cenários.",
  validation_error: "Não foi possível validar o cenário escolhido. Recarregue a página.",
};

export const SERIES = {
  in_mbps: ["Tráfego de entrada", "Mbps"],
  out_mbps: ["Tráfego de saída", "Mbps"],
  in_errors: ["Erros / Descartes entrada", "eventos"],
  out_discards: ["Descartes de saída", "descartes"],
  broadcast_pps: ["Pacotes broadcast", "pacotes/s"],
  oper_status: ["Estado do link", "1 = up · 0 = down"],
};

const DEFAULT_SERIES = {
  link_flapping: "oper_status",
  crc_errors: "in_errors",
  bandwidth_saturation: "in_mbps",
  broadcast_storm: "broadcast_pps",
  pi3_packet_burst: "in_mbps",
  pi3_input_discards: "in_errors",
  pi3_traffic_surge: "in_mbps",
  pi3_normal: "in_mbps",
};

export const fmt = (value) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

export function Chart({ result, series }) {
  const metrics = result.metrics;
  const values = metrics.map((m) => (series === "oper_status" ? Number(m.oper_status === "up") : m[series]));
  const max = Math.max(...values, 1);
  const x = (i) => 56 + (i / Math.max(metrics.length - 1, 1)) * 680;
  const y = (v) => 216 - (v / max) * 178;
  const points = metrics.map((_, i) => `${x(i)},${y(values[i])}`).join(" ");
  const anomalies = new Set(result.anomaly.points);

  return (
    <figure className="chart">
      <svg viewBox="0 0 760 262" role="img" aria-labelledby="chart-title chart-description">
        <title id="chart-title">{SERIES[series][0]} ao longo da coleta</title>
        <desc id="chart-description">
          {metrics.length} amostras. Marcadores vermelhos indicam pontos anômalos. Valor máximo: {fmt(max)}{" "}
          {SERIES[series][1]}.
        </desc>
        <defs>
          <linearGradient id="diagAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--blue)" stopOpacity="0.26" />
            <stop offset="100%" stopColor="var(--blue)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => (
          <g key={ratio}>
            <line
              x1="56"
              x2="736"
              y1={y(max * ratio)}
              y2={y(max * ratio)}
              stroke="var(--chart-grid)"
              strokeDasharray="3 5"
            />
            <text x="46" y={y(max * ratio) + 4} textAnchor="end">
              {fmt(max * ratio)}
            </text>
          </g>
        ))}
        <polygon points={`56,216 ${points} 736,216`} fill="url(#diagAreaGrad)" />
        <polyline
          points={points}
          fill="none"
          stroke="var(--blue)"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {metrics.map(
          (m, i) =>
            anomalies.has(i) && (
              <g key={i}>
                <circle cx={x(i)} cy={y(values[i])} r="7" fill="rgba(239, 68, 68, 0.22)" />
                <circle cx={x(i)} cy={y(values[i])} r="3.6" fill="var(--status-crit)">
                  <title>
                    Amostra {m.t}s: {fmt(values[i])} — anomalia detectada
                  </title>
                </circle>
              </g>
            ),
        )}
        {[0, Math.floor((metrics.length - 1) / 2), metrics.length - 1].map((i) => (
          <text key={i} x={x(i)} y="244" textAnchor="middle">
            {metrics[i].t}s
          </text>
        ))}
      </svg>
      <figcaption>
        <span>
          <i className="legend-line" />
          {SERIES[series][0]} ({SERIES[series][1]})
        </span>
        <span>
          <i className="legend-dot" />
          Pontos anômalos ({result.anomaly.points.length})
        </span>
        <span>Pico observado: {fmt(max)}</span>
      </figcaption>
    </figure>
  );
}

export function DiagnosisResult({ result, title = "Diagnóstico WiseNet AI", origin = "" }) {
  const { diagnosis, cisco_commands = [], ml_details = {}, transparency } = result;
  if (!diagnosis) {
    return (
      <>
        <div className="notice">Nenhuma anomalia detectada na janela analisada. A consulta ao agente de IA foi dispensada.</div>
        <PreventiveAlerts alerts={ml_details?.rule_alerts} />
        <TransparencyCard transparency={transparency} />
        <DiagnosisActions result={result} title={title} origin={origin} />
      </>
    );
  }
  if (diagnosis.refused) {
    return (
      <section className="notice" role="status">
        <h3>Base documental insuficiente para conclusão segura</h3>
        <p>{diagnosis.summary}</p>
        <p>{diagnosis.probable_cause}</p>
      </section>
    );
  }

  return (
    <>
      <div className="diagnosis-intro">
        <div className="pill-row">
          <span className="pill">Análise concluída</span>
          {ml_details?.predicted_class && (
            <span className="pill pi3-pill">Classe ML PI III: {ml_details.predicted_class}</span>
          )}
        </div>
        <h3>{diagnosis.summary}</h3>
        <p className="muted">Diagnóstico consultivo para infraestrutura Cisco IOS. Valide os indicadores antes de intervir.</p>
      </div>

      <PreventiveAlerts alerts={ml_details?.rule_alerts} />

      <div className="diagnosis-grid">
        <section>
          <h4>Causa provável</h4>
          <p>{diagnosis.probable_cause}</p>
          <h4 style={{ marginTop: 16 }}>Plano de ação recomendado</h4>
          <ol>
            {diagnosis.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
        <section className="sources">
          <h4>Fontes técnicas validadas (RAG local)</h4>
          {diagnosis.sources.length ? (
            diagnosis.sources.map((source) => (
              <details key={source.id}>
                <summary>
                  {source.doc}
                  <span>{source.section}</span>
                </summary>
                <blockquote>{source.excerpt}</blockquote>
                <small>Ref: {source.id}</small>
              </details>
            ))
          ) : (
            <p className="muted">Nenhuma fonte documental foi retornada.</p>
          )}
        </section>
      </div>

      {cisco_commands.length > 0 && (
        <section className="script">
          <CodeTerminal
            title="Cisco IOS CLI · Somente Leitura (Allowlist)"
            badge="Revisão humana obrigatória"
            code={cisco_commands.join("\n")}
            ariaLabel="Comandos CLI Cisco IOS"
          />
        </section>
      )}

      {diagnosis.powershell && (
        <details className="script-optional">
          <summary>Complemento opcional: verificação em host Windows (PowerShell)</summary>
          <p className="muted" style={{ margin: "8px 0" }}>
            Execute manualmente em uma estação cliente para isolar a camada de acesso.
          </p>
          <CodeTerminal
            title="PowerShell · Diagnóstico de Host"
            code={diagnosis.powershell}
            ariaLabel="Script PowerShell"
          />
        </details>
      )}

      <TransparencyCard transparency={transparency} />
      <DiagnosisActions result={result} title={title} origin={origin} />
    </>
  );
}

export default function DiagnoseTab({ desktopEnabled }) {
  const [scenarios, setScenarios] = useState([]);
  const [selected, setSelected] = useState("");
  const [series, setSeries] = useState("in_mbps");
  const [result, setResult] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadScenarios() {
    setLoadingList(true);
    setError("");
    try {
      const response = await fetch("/api/scenarios?include_pi3=true", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data) || !data.length) throw new Error();
      setScenarios(data);
      setSelected(data[0].id);
      setSeries(DEFAULT_SERIES[data[0].id] || "in_mbps");
    } catch {
      setError("Não foi possível carregar os cenários. Confira se o backend está em execução e tente novamente.");
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    loadScenarios();
  }, []);

  async function handleDiagnose(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/diagnose/cisco", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getLlmHeaders() },
        body: JSON.stringify({ scenario_id: selected }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await response.json();
      if (!response.ok) {
        const detail = extractLlmErrorDetail(response);
        const baseMsg = ERRORS[data.error] || "O servidor não conseguiu concluir a análise. Tente novamente.";
        throw new Error(detail ? `${detail}` : baseMsg);
      }
      setResult(data);
      const scenarioName = scenarios.find((item) => item.id === selected)?.name || selected;
      saveToHistory(data, { title: `Diagnóstico: ${scenarioName}`, origin: `Cenário ${selected}` });
      if (desktopEnabled && data.anomaly?.detected) {
        triggerDesktopNotification(
          `Anomalia detectada (${selected})`,
          data.diagnosis?.summary || "Verifique o diagnóstico no WiseNet AI.",
        );
      }
    } catch (err) {
      setError(
        err.name === "TimeoutError"
          ? "A análise demorou mais que o esperado. Aguarde e tente novamente."
          : err.message === "Failed to fetch" || err instanceof SyntaxError
            ? "Não foi possível conectar ao servidor. Confira o backend e tente novamente."
            : err.message,
      );
    } finally {
      setLoading(false);
    }
  }

  const scenario = scenarios.find((item) => item.id === selected);
  const classicScenarios = scenarios.filter((s) => !s.id.startsWith("pi3_"));
  const pi3Scenarios = scenarios.filter((s) => s.id.startsWith("pi3_"));

  return (
    <div className="workspace">
      <aside className="scenario-panel">
        <div className="panel-heading">
          <span className="section-icon">
            <Icon name="sliders" size={16} />
          </span>
          <h2>Cenário Operacional</h2>
        </div>
        <p>Selecione um incidente Cisco IOS ou uma janela real SNMP classificada pelo modelo do PI III.</p>
        <form onSubmit={handleDiagnose}>
          <label htmlFor="scenario">Incidente / Dataset SNMP</label>
          <select
            id="scenario"
            value={selected}
            disabled={loadingList || loading || !scenarios.length}
            onChange={(e) => {
              setSelected(e.target.value);
              setSeries(DEFAULT_SERIES[e.target.value] || "in_mbps");
              setResult(null);
              setError("");
            }}
          >
            {loadingList ? (
              <option>Carregando cenários…</option>
            ) : (
              <>
                <optgroup label="Cenários Cisco IOS (Fallback IsolationForest)">
                  {classicScenarios.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
                {pi3Scenarios.length > 0 && (
                  <optgroup label="Amostras Reais SNMP Industrial (Modelo ML PI III)">
                    {pi3Scenarios.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            )}
          </select>
          <p className="scenario-description">
            {scenario?.description || "Os cenários serão carregados do servidor."}
          </p>
          <div className="device">
            <span className="device-icon">
              <Icon name="server" size={17} />
            </span>
            <div>
              <strong>{selected.startsWith("pi3_") ? "Switch Industrial (PI III)" : "Switch Cisco Catalyst"}</strong>
              <span>{selected.startsWith("pi3_") ? "15 features SNMP RMON/IF-MIB" : "Gi1/0 · 1 Gbps · Cisco IOS"}</span>
            </div>
          </div>
          <button className="primary" disabled={loading || loadingList || !selected}>
            <Icon name="activity" size={15} />
            <span>{loading ? "Analisando telemetria…" : "Executar diagnóstico"}</span>
          </button>
        </form>
        <div className="privacy">
          <h3>
            <Icon name="shield" size={14} />
            <span>Governança e Privacidade LGPD</span>
          </h3>
          <p>
            Endereços IP, MAC e hostnames são anonimizados antes do envio ao LLM, citações são auditadas localmente e
            comandos passam por allowlist somente leitura.
          </p>
        </div>
        <RulesPanel />
        <HistoryPanel />
      </aside>

      <div className="analysis">
        <section className="telemetry" aria-busy={loading}>
          <div className="panel-heading spread">
            <div>
              <h2>Telemetria da Interface</h2>
              <p className="muted">Janela temporal de 60 amostras com detecção híbrida de anomalias.</p>
            </div>
            {result && (
              <span className={result.anomaly.detected ? "pill anomaly" : "pill"}>
                {result.anomaly.detected ? "Anomalia detectada" : "Operação nominal"}
              </span>
            )}
          </div>
          {result ? (
            <>
              <div className="chart-controls">
                <label htmlFor="metric">Série exibida</label>
                <select id="metric" value={series} onChange={(e) => setSeries(e.target.value)}>
                  {Object.entries(SERIES).map(([key, [name]]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <Chart result={result} series={series} />
              <div className="detection">
                <span>
                  Motor de detecção:{" "}
                  <strong>
                    {result.anomaly.source === "pi3"
                      ? "Modelo Supervisionado PI III (Random Forest · 99,99%)"
                      : "Fallback Não Supervisionado (Isolation Forest)"}
                  </strong>
                </span>
                <span>
                  Score de anomalia: <strong className="mono">{fmt(result.anomaly.score)}</strong>
                </span>
              </div>
            </>
          ) : (
            <div className="empty-chart">
              <svg viewBox="0 0 360 88" aria-hidden="true">
                <path d="M0 70H360M0 38H360M0 6H360" stroke="var(--chart-grid)" strokeDasharray="3 5" />
                <path
                  d="M0 61L30 60 45 48 65 53 80 47 110 52 130 22 150 49 185 45 215 51 240 16 260 44 290 47 315 38 335 43 360 40"
                  fill="none"
                  stroke="var(--blue)"
                  strokeOpacity="0.55"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <h3>{loading ? "Inspecionando séries temporais…" : "Pronto para inspeção telemétrica"}</h3>
              <p>
                {loading
                  ? "Executando classificador de anomalias e recuperação documental Cisco IOS."
                  : "Selecione um cenário à esquerda e execute o diagnóstico para inspecionar curvas, anomalias e evidências."}
              </p>
            </div>
          )}
        </section>

        <section className="result-panel" aria-busy={loading}>
          <div className="panel-heading">
            <span className="section-icon">
              <Icon name="sparkles" size={16} />
            </span>
            <div>
              <h2>Laudo Técnico Assistido por IA</h2>
              <p className="muted">Síntese de causa raiz, comandos de verificação e rastreabilidade RAG.</p>
            </div>
          </div>
          <div role="status" aria-live="polite">
            {loading && <p className="loading-message">Consolidando evidências e consultando base Cisco IOS…</p>}
          </div>
          {error && (
            <div className="error" role="alert">
              <strong>Falha na execução do diagnóstico</strong>
              <p>{error}</p>
              {!scenarios.length && (
                <button type="button" style={{ marginTop: 8 }} onClick={loadScenarios}>
                  <Icon name="refresh" size={14} />
                  <span>Recarregar cenários</span>
                </button>
              )}
            </div>
          )}
          {result ? (
            <DiagnosisResult
              result={result}
              title={`Diagnóstico: ${scenario?.name || selected}`}
              origin={`Cenário ${selected}`}
            />
          ) : (
            !loading &&
            !error && (
              <p className="muted empty-result">
                O laudo estruturado com causa provável, comandos Cisco IOS read-only, fontes documentais e auditoria de
                tokens será exibido aqui após a execução.
              </p>
            )
          )}
        </section>
      </div>
    </div>
  );
}
