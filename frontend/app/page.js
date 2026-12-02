"use client";

import { useEffect, useState } from "react";

const ERRORS = {
  llm_rate_limited: "O limite de uso do Groq foi atingido. Aguarde um momento e tente novamente.",
  llm_unavailable: "Não foi possível consultar a IA. Confira a conexão e a chave Groq no servidor e tente novamente.",
  llm_invalid_response: "A IA retornou uma resposta que não pôde ser validada. Tente gerar o diagnóstico novamente.",
  invalid_scenario: "Este cenário não está disponível. Recarregue a lista de cenários.",
  validation_error: "Não foi possível validar o cenário escolhido. Recarregue a página.",
};
const SERIES = {
  in_mbps: ["Tráfego de entrada", "Mbps"], out_mbps: ["Tráfego de saída", "Mbps"],
  in_errors: ["Erros de entrada", "erros"], out_discards: ["Descartes de saída", "descartes"],
  broadcast_pps: ["Pacotes broadcast", "pacotes/s"], oper_status: ["Estado do link", "1 = up · 0 = down"],
};
const DEFAULT_SERIES = { link_flapping: "oper_status", crc_errors: "in_errors", bandwidth_saturation: "in_mbps", broadcast_storm: "broadcast_pps" };
const number = (value) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

function Chart({ result, series }) {
  const metrics = result.metrics;
  const values = metrics.map((m) => series === "oper_status" ? Number(m.oper_status === "up") : m[series]);
  const max = Math.max(...values, 1);
  const x = (i) => 55 + i / Math.max(metrics.length - 1, 1) * 680;
  const y = (v) => 218 - v / max * 180;
  const points = metrics.map((_, i) => `${x(i)},${y(values[i])}`).join(" ");
  const anomalies = new Set(result.anomaly.points);
  return <figure className="chart">
    <svg viewBox="0 0 760 265" role="img" aria-labelledby="chart-title chart-description">
      <title id="chart-title">{SERIES[series][0]} ao longo da coleta</title>
      <desc id="chart-description">{metrics.length} amostras. Marcadores vermelhos indicam pontos anômalos. Valor máximo: {number(max)} {SERIES[series][1]}.</desc>
      {[0, .5, 1].map((ratio) => <g key={ratio}><line x1="55" x2="735" y1={y(max * ratio)} y2={y(max * ratio)} stroke="#dce5eb" strokeDasharray="4 5" /><text x="44" y={y(max * ratio) + 4} textAnchor="end">{number(max * ratio)}</text></g>)}
      <polygon points={`55,218 ${points} 735,218`} fill="#e9f2fc" />
      <polyline points={points} fill="none" stroke="#2356bd" strokeWidth="2.5" strokeLinejoin="round" />
      {metrics.map((m, i) => anomalies.has(i) && <circle key={i} cx={x(i)} cy={y(values[i])} r="4" fill="#bc393b"><title>Amostra {m.t}: {number(values[i])} — anomalia</title></circle>)}
      {[0, Math.floor((metrics.length - 1) / 2), metrics.length - 1].map((i) => <text key={i} x={x(i)} y="246" textAnchor="middle">{metrics[i].t} s</text>)}
    </svg>
    <figcaption><span><i className="legend-line" />{SERIES[series][0]} ({SERIES[series][1]})</span><span><i className="legend-dot" />Ponto anômalo</span><span>Máximo: {number(max)}</span></figcaption>
  </figure>;
}

function Diagnosis({ diagnosis }) {
  if (!diagnosis) return <div className="notice">Nenhuma anomalia detectada. A consulta à IA não foi necessária.</div>;
  if (diagnosis.refused) return <section className="notice" role="status"><h3>Base insuficiente para concluir</h3><p>{diagnosis.summary}</p><p>{diagnosis.probable_cause}</p></section>;
  return <>
    <div className="diagnosis-intro"><span className="pill">Análise concluída</span><h3>{diagnosis.summary}</h3><p className="muted">Sugestão de diagnóstico. Confirme os indícios antes de intervir na rede.</p></div>
    <div className="diagnosis-grid"><section><h4>Causa provável</h4><p>{diagnosis.probable_cause}</p><h4>Próximos passos</h4><ol>{diagnosis.steps.map((step, i) => <li key={i}>{step}</li>)}</ol></section>
      <section className="sources"><h4>Fontes consultadas</h4>{diagnosis.sources.length ? diagnosis.sources.map((source) => <details key={source.id}><summary>{source.doc}<span>{source.section}</span></summary><blockquote>{source.excerpt}</blockquote><small>Referência: {source.id}</small></details>) : <p className="muted">Nenhuma fonte documental foi retornada.</p>}</section></div>
    {diagnosis.powershell && <section className="script"><div><h4>Verificação com PowerShell</h4><span className="warning">Revise antes de executar</span></div><p>Execute manualmente em um host Windows. Este assistente apenas exibe o script.</p><pre tabIndex="0" aria-label="Script PowerShell"><code>{diagnosis.powershell}</code></pre></section>}
  </>;
}

export default function Home() {
  const [scenarios, setScenarios] = useState([]);
  const [selected, setSelected] = useState("");
  const [series, setSeries] = useState("in_mbps");
  const [result, setResult] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadScenarios() {
    setLoadingList(true); setError("");
    try {
      const response = await fetch("/api/scenarios", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data) || !data.length) throw new Error();
      setScenarios(data); setSelected(data[0].id); setSeries(DEFAULT_SERIES[data[0].id]);
    } catch { setError("Não foi possível carregar os cenários. Confira se o backend está em execução e tente novamente."); }
    finally { setLoadingList(false); }
  }
  useEffect(() => { loadScenarios(); }, []);

  async function diagnose(event) {
    event.preventDefault(); setLoading(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/diagnose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scenario_id: selected }), signal: AbortSignal.timeout(90000) });
      const data = await response.json();
      if (!response.ok) throw new Error(ERRORS[data.error] || "O servidor não conseguiu concluir a análise. Tente novamente.");
      setResult(data);
    } catch (err) { setError(err.name === "TimeoutError" ? "A análise demorou mais que o esperado. Aguarde e tente novamente." : err.message === "Failed to fetch" || err instanceof SyntaxError ? "Não foi possível conectar ao servidor. Confira o backend e tente novamente." : err.message); }
    finally { setLoading(false); }
  }

  const scenario = scenarios.find((item) => item.id === selected);
  return <>
    <a className="skip-link" href="#main">Pular para o conteúdo</a>
    <header className="topbar"><a className="brand" href="/" aria-label="Rede Clara, início"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 8h22M5 24h22M10 8v16M22 8v16" stroke="currentColor" strokeWidth="2" /><circle cx="10" cy="8" r="4" fill="currentColor" /><circle cx="22" cy="24" r="4" fill="currentColor" /></svg>Rede Clara</a><span className="environment"><i />Ambiente de demonstração</span></header>
    <main id="main">
      <div className="page-heading"><div><p className="breadcrumb">Infraestrutura / Assistente de redes</p><h1>Do alerta à causa provável.</h1><p className="lead">Analise a telemetria, entenda a falha e decida o próximo passo com apoio de fontes técnicas.</p></div><span className="prototype">Protótipo C2</span></div>
      <div className="workspace"><aside className="scenario-panel"><div className="panel-heading"><span className="section-icon" aria-hidden="true">⌘</span><h2>Cenário de rede</h2></div><p>Escolha uma falha para simular a análise de uma porta de switch.</p><form onSubmit={diagnose}><label htmlFor="scenario">Falha emulada</label><select id="scenario" value={selected} disabled={loadingList || loading || !scenarios.length} onChange={(e) => { setSelected(e.target.value); setSeries(DEFAULT_SERIES[e.target.value]); setResult(null); setError(""); }}>{loadingList ? <option>Carregando cenários…</option> : scenarios.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><p className="scenario-description">{scenario?.description || "Os cenários serão carregados do servidor."}</p><div className="device"><span className="device-icon" aria-hidden="true">▤</span><div><strong>Switch de acesso</strong><span>Porta emulada · 1 Gbps</span></div></div><button className="primary" disabled={loading || loadingList || !selected}>{loading ? "Analisando telemetria…" : "Gerar diagnóstico"}</button></form><div className="privacy"><h3>Uma simulação segura</h3><p>Dados fictícios. Identificadores são anonimizados antes da consulta à IA. Nenhum comando é executado pelo assistente.</p></div></aside>
      <div className="analysis"><section className="telemetry" aria-busy={loading}><div className="panel-heading spread"><div><h2>Telemetria da interface</h2><p className="muted">Uma janela de 60 amostras para investigar a falha.</p></div>{result && <span className={result.anomaly.detected ? "pill anomaly" : "pill"}>{result.anomaly.detected ? "Anomalia detectada" : "Sem anomalia"}</span>}</div>
        {result ? <><div className="chart-controls"><label htmlFor="metric">Métrica exibida</label><select id="metric" value={series} onChange={(e) => setSeries(e.target.value)}>{Object.entries(SERIES).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select></div><Chart result={result} series={series} /><div className="detection"><span>Origem: <strong>{result.anomaly.source === "pi3" ? "Modelo do PI III" : "Fallback emulado (Isolation Forest)"}</strong></span><span>Score de anomalia: <strong>{number(result.anomaly.score)}</strong></span></div></> : <div className="empty-chart"><svg viewBox="0 0 360 88" aria-hidden="true"><path d="M0 68H360M0 36H360M0 4H360" stroke="#dce5eb" strokeDasharray="4 5" /><path d="M0 61L30 60 45 48 65 53 80 47 110 52 130 24 150 49 185 45 215 51 240 17 260 44 290 47 315 38 335 43 360 40" fill="none" stroke="#a6bacd" strokeWidth="2" /></svg><h3>{loading ? "Buscando os sinais da falha" : "A investigação começa aqui"}</h3><p>{loading ? "Aguarde a detecção e a consulta às fontes técnicas." : "Escolha um cenário e gere o diagnóstico para visualizar as métricas e os pontos anômalos."}</p></div>}
      </section><section className="result-panel" aria-busy={loading}><div className="panel-heading"><span className="section-icon" aria-hidden="true">✧</span><h2>Diagnóstico assistido por IA</h2></div><div role="status" aria-live="polite">{loading && <p className="loading-message">Análise em andamento. Isso pode levar alguns segundos.</p>}</div>{error && <div className="error" role="alert"><strong>Não foi possível concluir</strong><p>{error}</p>{!scenarios.length && <button type="button" onClick={loadScenarios}>Tentar carregar cenários</button>}</div>}{result ? <Diagnosis diagnosis={result.diagnosis} /> : !loading && !error && <p className="muted empty-result">O resumo da falha, as referências e as verificações recomendadas aparecerão aqui.</p>}</section></div></div>
      <footer>Projeto Integrador IV <span>Telemetria emulada · Diagnóstico consultivo</span></footer>
    </main>
  </>;
}
