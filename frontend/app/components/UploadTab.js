"use client";

import { useRef, useState } from "react";
import { Icon } from "./Icons";
import { HistoryPanel } from "./DiagnosisActions";
import { Chart, DiagnosisResult, ERRORS, SERIES, fmt } from "./DiagnoseTab";
import { extractLlmErrorDetail, getLlmHeaders } from "../lib/llmHeaders";
import { saveToHistory } from "../lib/report";

const MAX_BYTES = 2 * 1024 * 1024;

const UPLOAD_ERRORS = {
  ...ERRORS,
  invalid_upload: "Os dados enviados não puderam ser lidos.",
};

const LOG_PLACEHOLDER = `Cole aqui a saída de "show interfaces GigabitEthernet1/0/7" (Cisco IOS)
ou de "Get-NetAdapterStatistics | Format-List *" (Windows).

IPs, MACs e hostnames são anonimizados antes de qualquer envio à IA.`;

export default function UploadTab() {
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [cliOutput, setCliOutput] = useState("");
  const [device, setDevice] = useState("");
  const [iface, setIface] = useState("");
  const [criticalPort, setCriticalPort] = useState(false);
  const [interval, setIntervalMinutes] = useState(1);
  const [series, setSeries] = useState("in_mbps");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function pickFile(event) {
    const chosen = event.target.files?.[0] || null;
    setError("");
    if (chosen && chosen.size > MAX_BYTES) {
      setError("Arquivo maior que 2 MB. Envie uma janela menor de amostras.");
      setFile(null);
      event.target.value = "";
      return;
    }
    setFile(chosen);
  }

  function clearFile() {
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!file && !cliOutput.trim()) {
      setError("Selecione um arquivo CSV/JSON ou cole a saída de um comando.");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    const form = new FormData();
    if (file) form.append("file", file);
    if (cliOutput.trim()) form.append("cli_output", cliOutput);
    if (device.trim()) form.append("device", device.trim());
    if (iface.trim()) form.append("interface", iface.trim());
    form.append("critical_port", criticalPort ? "true" : "false");
    form.append("sample_interval_minutes", String(interval));
    try {
      // Sem Content-Type manual: o navegador monta o multipart/form-data com boundary.
      const response = await fetch("/api/diagnose/upload", {
        method: "POST",
        headers: { ...getLlmHeaders() },
        body: form,
        signal: AbortSignal.timeout(90000),
      });
      const data = await response.json();
      if (!response.ok) {
        const fieldMsg = Object.values(data.fields || {})[0];
        const detail = extractLlmErrorDetail(response);
        const base = UPLOAD_ERRORS[data.error] || "O servidor não conseguiu analisar os dados.";
        throw new Error(detail || (fieldMsg ? `${base} ${fieldMsg}` : base));
      }
      setResult(data);
      setSeries(data.metrics?.some((m) => m.oper_status === "down") ? "oper_status" : "in_mbps");
      const label = file ? file.name : "Log de CLI colado";
      saveToHistory(data, { title: `Meus dados: ${label}`, origin: label });
    } catch (err) {
      setError(
        err.name === "TimeoutError"
          ? "A análise demorou mais que o esperado. Tente novamente."
          : err.message === "Failed to fetch" || err instanceof SyntaxError
            ? "Não foi possível conectar ao servidor. Confira o backend e tente novamente."
            : err.message,
      );
    } finally {
      setLoading(false);
    }
  }

  const info = result?.upload;
  const originLabel = file ? file.name : "Log de CLI colado";

  return (
    <div className="workspace">
      <aside className="scenario-panel">
        <div className="panel-heading">
          <span className="section-icon">
            <Icon name="upload" size={16} />
          </span>
          <h2>Analisar Meus Dados</h2>
        </div>
        <p>Envie telemetria própria em CSV/JSON ou cole a saída de um comando de interface.</p>

        <form onSubmit={handleSubmit} className="upload-form">
          <label htmlFor="upload-file">Arquivo de telemetria (CSV ou JSON, até 2 MB)</label>
          <input
            id="upload-file"
            ref={fileInput}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={pickFile}
            disabled={loading}
          />
          {file && (
            <div className="file-chip">
              <span className="chip mono">
                {file.name} · {fmt(file.size / 1024)} KB
              </span>
              <button type="button" className="small-btn" onClick={clearFile}>
                Remover
              </button>
            </div>
          )}
          <div className="template-links">
            <span className="muted">Modelos:</span>
            <a href="/api/diagnose/upload/template?format=simple" download>
              6 colunas (simplificado)
            </a>
            <a href="/api/diagnose/upload/template?format=snmp15" download>
              15 features SNMP (ativa modelo PI III)
            </a>
          </div>

          <label htmlFor="upload-cli">Saída de comando (opcional)</label>
          <textarea
            id="upload-cli"
            rows={7}
            value={cliOutput}
            placeholder={LOG_PLACEHOLDER}
            onChange={(e) => setCliOutput(e.target.value)}
            disabled={loading}
          />

          <div className="upload-grid">
            <div>
              <label htmlFor="upload-device">Equipamento (opcional)</label>
              <input id="upload-device" value={device} onChange={(e) => setDevice(e.target.value)} placeholder="SW-CORE-01" />
            </div>
            <div>
              <label htmlFor="upload-iface">Interface (opcional)</label>
              <input id="upload-iface" value={iface} onChange={(e) => setIface(e.target.value)} placeholder="Gi1/0/4" />
            </div>
            <div>
              <label htmlFor="upload-interval">Intervalo entre amostras</label>
              <select
                id="upload-interval"
                value={interval}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
              >
                <option value={1}>1 min</option>
                <option value={5}>5 min</option>
                <option value={15}>15 min</option>
                <option value={60}>1 h</option>
              </select>
            </div>
          </div>
          <label className="rules-check">
            <input type="checkbox" checked={criticalPort} onChange={(e) => setCriticalPort(e.target.checked)} />
            <span>Porta crítica (automação / safety / uplink)</span>
          </label>

          <button className="primary" disabled={loading}>
            <Icon name="activity" size={15} />
            <span>{loading ? "Analisando dados…" : "Analisar meus dados"}</span>
          </button>
        </form>

        <div className="privacy">
          <h3>
            <Icon name="shield" size={14} />
            <span>Privacidade</span>
          </h3>
          <p>
            O arquivo é processado em memória e não é armazenado no servidor. O texto do log não vai para a IA:
            apenas contadores estruturados e identificadores anonimizados.
          </p>
        </div>
        <HistoryPanel />
      </aside>

      <div className="analysis">
        <section className="telemetry" aria-busy={loading}>
          <div className="panel-heading spread">
            <div>
              <h2>Telemetria Enviada</h2>
              <p className="muted">
                {info?.file
                  ? `${info.file.rows} amostras · formato ${info.file.format === "snmp15" ? "15 features SNMP" : "6 colunas"}`
                  : info?.cli
                    ? "Leitura pontual de contadores da CLI"
                    : "Aguardando dados."}
              </p>
            </div>
            {result && (
              <span className={result.anomaly.detected ? "pill anomaly" : "pill"}>
                {result.anomaly.detected ? "Anomalia detectada" : "Operação nominal"}
              </span>
            )}
          </div>
          {result ? (
            <>
              {result.metrics.length > 2 && (
                <>
                  <div className="chart-controls">
                    <label htmlFor="upload-metric">Série exibida</label>
                    <select id="upload-metric" value={series} onChange={(e) => setSeries(e.target.value)}>
                      {Object.entries(SERIES).map(([key, [name]]) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Chart result={result} series={series} />
                </>
              )}
              <div className="detection">
                <span>
                  Motor de detecção:{" "}
                  <strong>
                    {result.anomaly.source === "pi3"
                      ? "Modelo Supervisionado PI III (Random Forest)"
                      : "Fallback Não Supervisionado (Isolation Forest)"}
                  </strong>
                </span>
                <span>
                  Score de anomalia: <strong className="mono">{fmt(result.anomaly.score)}</strong>
                </span>
              </div>
              {(info?.file?.warnings?.length > 0 || info?.cli) && (
                <ul className="upload-notes">
                  {info?.file?.warnings?.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                  {info?.cli && (
                    <li>
                      Log reconhecido como <strong>{info.cli.source}</strong>
                      {info.cli.interface ? ` (${info.cli.interface})` : ""}:{" "}
                      {info.cli.findings?.length ? info.cli.findings.join("; ") : "nenhum sinal de falha nos contadores"}.
                    </li>
                  )}
                  {info?.cli?.note && <li>{info.cli.note}</li>}
                </ul>
              )}
            </>
          ) : (
            <div className="empty-chart">
              <h3>{loading ? "Processando seus dados…" : "Nenhum dado enviado ainda"}</h3>
              <p>
                Baixe um dos modelos, preencha com a sua telemetria (ou exporte do Zabbix) e envie. O formato de 15
                features SNMP ativa o modelo Random Forest do PI III.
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
              <p className="muted">Mesmo pipeline do diagnóstico: detector híbrido, regras preventivas, RAG e guardrails.</p>
            </div>
          </div>
          <div role="status" aria-live="polite">
            {loading && <p className="loading-message">Validando arquivo, detectando anomalias e consultando base Cisco IOS…</p>}
          </div>
          {error && (
            <div className="error" role="alert">
              <strong>Falha na análise dos dados</strong>
              <p>{error}</p>
            </div>
          )}
          {result
            ? <DiagnosisResult result={result} title={`Meus dados: ${originLabel}`} origin={originLabel} />
            : !loading && !error && <p className="muted empty-result">O laudo aparecerá aqui após a análise.</p>}
        </section>
      </div>
    </div>
  );
}
