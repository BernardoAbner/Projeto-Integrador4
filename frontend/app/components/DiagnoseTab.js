"use client";

import { useEffect, useState } from "react";
import TransparencyCard from "./TransparencyCard";
import { triggerDesktopNotification } from "./NotificationsModal";
import { getLlmHeaders } from "../lib/llmHeaders";

const ERRORS = {
  llm_rate_limited: "O limite de requisições do provedor de IA foi atingido. Aguarde um momento ou troque o provedor/chave configurada e tente novamente.",
  llm_unavailable: "Nenhuma chave de API de IA está configurada ou o provedor está indisponível. Cadastre uma API Key válida no servidor e tente novamente.",
  llm_invalid_response: "O modelo de IA retornou uma resposta que não pôde ser validada. Tente gerar o diagnóstico novamente.",
  invalid_scenario: "Este cenário não está disponível. Recarregue a lista de cenários.",
  validation_error: "Não foi possível validar o cenário escolhido. Recarregue a página.",
};

const SERIES = {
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

const fmt = (value) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

function Chart({ result, series }) {
  const metrics = result.metrics;
  const values = metrics.map((m) => (series === "oper_status" ? Number(m.oper_status === "up") : m[series]));
  const max = Math.max(...values, 1);
  const x = (i) => 55 + (i / Math.max(metrics.length - 1, 1)) * 680;
  const y = (v) => 218 - (v / max) * 180;
  const points = metrics.map((_, i) => `${x(i)},${y(values[i])}`).join(" ");
  const anomalies = new Set(result.anomaly.points);

  return (
    <figure className="chart">
      <svg viewBox="0 0 760 265" role="img" aria-labelledby="chart-title chart-description">
        <title id="chart-title">{SERIES[series][0]} ao longo da coleta</title>
        <desc id="chart-description">
          {metrics.length} amostras. Marcadores vermelhos indicam pontos anômalos. Valor máximo: {fmt(max)}{" "}
          {SERIES[series][1]}.
        </desc>
        {[0, 0.5, 1].map((ratio) => (
          <g key={ratio}>
            <line
              x1="55"
              x2="735"
              y1={y(max * ratio)}
              y2={y(max * ratio)}
              stroke="var(--chart-grid)"
              strokeDasharray="4 5"
            />
            <text x="44" y={y(max * ratio) + 4} textAnchor="end">
              {fmt(max * ratio)}
            </text>
          </g>
        ))}
        <polygon points={`55,218 ${points} 735,218`} fill="var(--chart-area)" />
        <polyline points={points} fill="none" stroke="var(--blue)" strokeWidth="2.5" strokeLinejoin="round" />
        {metrics.map(
          (m, i) =>
            anomalies.has(i) && (
              <circle key={i} cx={x(i)} cy={y(values[i])} r="4" fill="#bc393b">
                <title>
                  Amostra {m.t}: {fmt(values[i])} — anomalia
                </title>
              </circle>
            ),
        )}
        {[0, Math.floor((metrics.length - 1) / 2), metrics.length - 1].map((i) => (
          <text key={i} x={x(i)} y="246" textAnchor="middle">
            {metrics[i].t} s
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
          Ponto anômalo ({result.anomaly.points.length})
        </span>
        <span>Máximo: {fmt(max)}</span>
      </figcaption>
    </figure>
  );
}

function DiagnosisResult({ result }) {
  const { diagnosis, cisco_commands = [], ml_details = {}, transparency } = result;
  if (!diagnosis) {
    return (
      <>
        <div className="notice">Nenhuma anomalia detectada. A consulta à IA não foi necessária.</div>
        <TransparencyCard transparency={transparency} />
      </>
    );
  }
  if (diagnosis.refused) {
    return (
      <section className="notice" role="status">
        <h3>Base insuficiente para concluir</h3>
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
        <p className="muted">Sugestão consultiva de diagnóstico Cisco IOS. Confirme os indícios antes de intervir.</p>
      </div>

      <div className="diagnosis-grid">
        <section>
          <h4>Causa provável</h4>
          <p>{diagnosis.probable_cause}</p>
          <h4>Próximos passos</h4>
          <ol>
            {diagnosis.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
        <section className="sources">
          <h4>Fontes consultadas (RAG local)</h4>
          {diagnosis.sources.length ? (
            diagnosis.sources.map((source) => (
              <details key={source.id}>
                <summary>
                  {source.doc}
                  <span>{source.section}</span>
                </summary>
                <blockquote>{source.excerpt}</blockquote>
                <small>Referência: {source.id}</small>
              </details>
            ))
          ) : (
            <p className="muted">Nenhuma fonte documental foi retornada.</p>
          )}
        </section>
      </div>

      {cisco_commands.length > 0 && (
        <section className="script">
          <div>
            <h4>Verificação Cisco IOS CLI (somente leitura)</h4>
            <span className="warning">Revise antes de executar</span>
          </div>
          <p>Comandos read-only validados por allowlist para execução manual no switch Cisco.</p>
          <pre tabIndex="0" aria-label="Comandos CLI Cisco IOS">
            <code>{cisco_commands.join("\n")}</code>
          </pre>
        </section>
      )}

      {diagnosis.powershell && (
        <details className="script-optional">
          <summary>Complemento opcional: verificação em host Windows (PowerShell)</summary>
          <p>Execute manualmente em um host Windows para isolar a ponta cliente. Este assistente apenas exibe o script.</p>
          <pre tabIndex="0" aria-label="Script PowerShell">
            <code>{diagnosis.powershell}</code>
          </pre>
        </details>
      )}

      <TransparencyCard transparency={transparency} />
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
        throw new Error(ERRORS[data.error] || "O servidor não conseguiu concluir a análise. Tente novamente.");
      }
      setResult(data);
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
          <span className="section-icon" aria-hidden="true">
            ⌘
          </span>
          <h2>Cenário de rede</h2>
        </div>
        <p>Escolha uma falha Cisco IOS ou amostras reais SNMP do modelo de ML do PI III.</p>
        <form onSubmit={handleDiagnose}>
          <label htmlFor="scenario">Falha / Dataset SNMP</label>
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
            <span className="device-icon" aria-hidden="true">
              ▤
            </span>
            <div>
              <strong>{selected.startsWith("pi3_") ? "Switch Industrial (PI III)" : "Switch Cisco Catalyst"}</strong>
              <span>{selected.startsWith("pi3_") ? "15 features SNMP RMON/IF-MIB" : "Porta 1 Gbps · Cisco IOS"}</span>
            </div>
          </div>
          <button className="primary" disabled={loading || loadingList || !selected}>
            {loading ? "Analisando telemetria…" : "Gerar diagnóstico"}
          </button>
        </form>
        <div className="privacy">
          <h3>Privacidade e Segurança</h3>
          <p>
            Identificadores são anonimizados antes da consulta à IA, citações são validadas localmente e nenhum comando é
            executado automaticamente.
          </p>
        </div>
        {/* Ponto de extensão Bloco 2 (#6): Upload CSV/JSON, Copiar/Exportar Chamado e Histórico */}
      </aside>

      <div className="analysis">
        <section className="telemetry" aria-busy={loading}>
          <div className="panel-heading spread">
            <div>
              <h2>Telemetria da interface</h2>
              <p className="muted">Janela de 60 amostras com marcação automática de anomalias.</p>
            </div>
            {result && (
              <span className={result.anomaly.detected ? "pill anomaly" : "pill"}>
                {result.anomaly.detected ? "Anomalia detectada" : "Sem anomalia"}
              </span>
            )}
          </div>
          {result ? (
            <>
              <div className="chart-controls">
                <label htmlFor="metric">Métrica exibida</label>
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
                  Origem:{" "}
                  <strong>
                    {result.anomaly.source === "pi3"
                      ? "Modelo do PI III (Random Forest · 99,99%)"
                      : "Fallback emulado (Isolation Forest)"}
                  </strong>
                </span>
                <span>
                  Score de anomalia: <strong>{fmt(result.anomaly.score)}</strong>
                </span>
              </div>
            </>
          ) : (
            <div className="empty-chart">
              <svg viewBox="0 0 360 88" aria-hidden="true">
                <path d="M0 68H360M0 36H360M0 4H360" stroke="#dce5eb" strokeDasharray="4 5" />
                <path
                  d="M0 61L30 60 45 48 65 53 80 47 110 52 130 24 150 49 185 45 215 51 240 17 260 44 290 47 315 38 335 43 360 40"
                  fill="none"
                  stroke="#a6bacd"
                  strokeWidth="2"
                />
              </svg>
              <h3>{loading ? "Buscando os sinais da falha" : "A investigação começa aqui"}</h3>
              <p>
                {loading
                  ? "Executando detecção de anomalias e recuperação documental Cisco IOS."
                  : "Escolha um cenário Cisco ou PI III e gere o diagnóstico para visualizar métricas e fontes."}
              </p>
            </div>
          )}
        </section>

        <section className="result-panel" aria-busy={loading}>
          <div className="panel-heading">
            <span className="section-icon" aria-hidden="true">
              ✧
            </span>
            <h2>Diagnóstico assistido por IA</h2>
          </div>
          <div role="status" aria-live="polite">
            {loading && <p className="loading-message">Análise em andamento. Isso pode levar alguns segundos.</p>}
          </div>
          {error && (
            <div className="error" role="alert">
              <strong>Não foi possível concluir</strong>
              <p>{error}</p>
              {!scenarios.length && (
                <button type="button" onClick={loadScenarios}>
                  Tentar carregar cenários
                </button>
              )}
            </div>
          )}
          {result ? (
            <DiagnosisResult result={result} />
          ) : (
            !loading &&
            !error && (
              <p className="muted empty-result">
                O resumo da falha, comandos Cisco IOS read-only, fontes e transparência da IA aparecerão aqui.
              </p>
            )
          )}
        </section>
      </div>
    </div>
  );
}
