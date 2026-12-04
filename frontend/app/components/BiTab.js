"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { IncidentsCard } from "./ZabbixPanel";

const fmt = (v) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(v);

const STATUS_LABELS = {
  healthy: "Saudáveis",
  warning: "Atenção",
  critical: "Críticos",
};

const ERROR_FILTER_LABELS = {
  crc_errors: "Erros CRC / Entrada",
  out_discards: "Descartes de Saída",
  flapping: "Flapping / Mau Contato",
  broadcast: "Picos de Broadcast",
};

function StatusDonut({ breakdown = [], activeStatus, onToggleStatus, centerValue, centerLabel }) {
  const total = breakdown.reduce((acc, item) => acc + item.count, 0) || 1;
  const nonZeroCount = breakdown.filter((b) => b.count > 0).length;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const colors = { healthy: "#10b981", warning: "#f59e0b", critical: "#ef4444" };
  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 148 148" className="donut-svg" role="img" aria-label="Distribuição de status (clique para filtrar)">
        <circle cx="74" cy="74" r={radius} fill="none" stroke="var(--surface-chip)" strokeWidth="14" />
        {breakdown.map((seg) => {
          const rawDash = (seg.count / total) * circumference;
          const visibleDash = nonZeroCount > 1 && rawDash > 3 ? rawDash - 2 : rawDash;
          const isSelected = activeStatus === seg.key;
          const isDimmed = Boolean(activeStatus && !isSelected);
          const el = (
            <circle
              key={seg.key}
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke={colors[seg.key] || "var(--blue)"}
              strokeWidth={isSelected ? "18" : "14"}
              strokeDasharray={`${Math.max(0, visibleDash)} ${circumference - Math.max(0, visibleDash)}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 74 74)"
              style={{
                cursor: seg.count > 0 ? "pointer" : "default",
                opacity: isDimmed ? 0.25 : 1,
                transition: "opacity .18s ease, stroke-width .18s ease",
              }}
              onClick={() => seg.count > 0 && onToggleStatus(seg.key)}
            >
              <title>
                {seg.label}: {seg.count} — clique para filtrar
              </title>
            </circle>
          );
          offset += rawDash;
          return el;
        })}
        <text x="74" y="71" textAnchor="middle" className="donut-big">
          {centerValue}
        </text>
        <text x="74" y="88" textAnchor="middle" className="donut-sub">
          {centerLabel}
        </text>
      </svg>
      <div className="donut-legend">
        {breakdown.map((seg) => {
          const isSelected = activeStatus === seg.key;
          const pct = Math.round((seg.count / total) * 100);
          return (
            <button
              key={seg.key}
              type="button"
              className={`donut-legend-btn ${isSelected ? "selected" : ""}`}
              onClick={() => seg.count > 0 && onToggleStatus(seg.key)}
              disabled={seg.count === 0}
              title={`Filtrar por ${seg.label}`}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <i className={`dot-status ${seg.key}`} />
                <span>{seg.label}</span>
              </span>
              <span>
                <small className="muted" style={{ marginRight: 6 }}>
                  {pct}%
                </small>
                <strong>{seg.count}</strong>
              </span>
            </button>
          );
        })}
        <small className="muted" style={{ fontSize: 10.75, marginTop: 2 }}>
          Selecione uma fatia para cross-filter
        </small>
      </div>
    </div>
  );
}

function TrafficChart({ series = [] }) {
  if (!series.length) return <p className="muted">Sem pontos na janela.</p>;
  const maxVal = Math.max(...series.map((s) => s.in_mbps_max || 0), 200);
  const x = (i) => 48 + (i / Math.max(series.length - 1, 1)) * 540;
  const y = (v) => 154 - (v / maxVal) * 124;
  const maxPts = series.map((s, i) => `${x(i)},${y(s.in_mbps_max || 0)}`).join(" ");
  const avgPts = series.map((s, i) => `${x(i)},${y(s.in_mbps_avg || 0)}`).join(" ");

  return (
    <figure className="chart">
      <svg viewBox="0 0 610 186" role="img" aria-label="Série temporal de tráfego em Mbps">
        <defs>
          <linearGradient id="biTrafficGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--blue)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--blue)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((r) => (
          <g key={r}>
            <line x1="48" x2="588" y1={y(maxVal * r)} y2={y(maxVal * r)} stroke="var(--chart-grid)" strokeDasharray="3 5" />
            <text x="42" y={y(maxVal * r) + 4} textAnchor="end">
              {Math.round(maxVal * r)}
            </text>
          </g>
        ))}
        <polygon points={`48,154 ${maxPts} 588,154`} fill="url(#biTrafficGrad)" />
        <polyline points={maxPts} fill="none" stroke="var(--blue)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={avgPts} fill="none" stroke="var(--status-ok)" strokeWidth="1.9" strokeDasharray="5 3" strokeLinecap="round" />
        <text x="48" y="175">{series[0].hour_offset}h</text>
        <text x="588" y="175" textAnchor="end">
          Agora
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="legend-line" />
          Pico de entrada (Mbps)
        </span>
        <span>
          <i className="legend-line green" />
          Média horária (Mbps)
        </span>
      </figcaption>
    </figure>
  );
}

function HardwareChart({ series = [] }) {
  if (!series.length) return <p className="muted">Sem pontos na janela.</p>;
  const x = (i) => 44 + (i / Math.max(series.length - 1, 1)) * 544;
  const y = (v) => 154 - (Math.min(v, 100) / 100) * 124;
  const cpuPts = series.map((s, i) => `${x(i)},${y(s.cpu_avg_pct || 0)}`).join(" ");
  const memPts = series.map((s, i) => `${x(i)},${y(s.mem_avg_pct || 0)}`).join(" ");
  const tempPts = series.map((s, i) => `${x(i)},${y(s.temp_max_c || 0)}`).join(" ");

  return (
    <figure className="chart">
      <svg viewBox="0 0 610 186" role="img" aria-label="Série temporal de CPU, Memória e Temperatura">
        <defs>
          <linearGradient id="biCpuGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--blue)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--blue)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {[0, 50, 80, 100].map((v) => (
          <g key={v}>
            <line
              x1="44"
              x2="588"
              y1={y(v)}
              y2={y(v)}
              stroke={v === 80 ? "rgba(239,68,68,0.42)" : "var(--chart-grid)"}
              strokeDasharray="3 5"
            />
            <text x="38" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <polygon points={`44,154 ${cpuPts} 588,154`} fill="url(#biCpuGrad)" />
        <polyline points={cpuPts} fill="none" stroke="var(--blue)" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={memPts} fill="none" stroke="#a855f7" strokeWidth="1.85" strokeDasharray="3 3" strokeLinecap="round" />
        <polyline points={tempPts} fill="none" stroke="var(--status-crit)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="44" y="175">{series[0].hour_offset}h</text>
        <text x="588" y="175" textAnchor="end">
          Agora
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="legend-line" />
          CPU (%)
        </span>
        <span>
          <i className="legend-line purple" />
          Memória (%)
        </span>
        <span>
          <i className="legend-dot" />
          Temp máx. (°C)
        </span>
      </figcaption>
    </figure>
  );
}

function ErrorBreakdownCard({
  title,
  unit,
  items = [],
  color = "var(--blue)",
  emptyText,
  active,
  onToggleFilter,
  onSelectLabel,
}) {
  const maxVal = Math.max(...items.map((i) => i.value), 1);
  return (
    <section className={`result-panel error-card ${active ? "error-card-active" : ""}`}>
      <div className="panel-heading spread">
        <button
          type="button"
          className="card-filter-title"
          onClick={onToggleFilter}
          title="Clique para filtrar o painel por este tipo de anomalia"
        >
          <h4>{title}</h4>
        </button>
        <button
          type="button"
          className={`chip chip-toggle ${active ? "active" : ""}`}
          onClick={onToggleFilter}
        >
          {active && <Icon name="check" size={11} />}
          <span>{active ? "Filtrado" : items.length ? `${items.length} afetado(s)` : "0"}</span>
        </button>
      </div>
      {items.length ? (
        <div className="bars">
          {items.slice(0, 5).map((item) => (
            <button
              key={item.label}
              type="button"
              className="bar-click-row"
              onClick={() => onSelectLabel && onSelectLabel(item.label)}
              disabled={!onSelectLabel}
              title={onSelectLabel ? `Abrir BI individual de ${item.label}` : item.sub}
            >
              <span className="bar-label">
                <strong>{item.label}</strong>
                {item.sub && <small className="muted">{item.sub}</small>}
              </span>
              <div className="bar-track">
                <div
                  className="bar-fill"
                  style={{ width: `${Math.max(10, (item.value / maxVal) * 100)}%`, background: color }}
                />
              </div>
              <strong className="bar-val">
                {fmt(item.value)} {unit}
              </strong>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted small-note">{emptyText}</p>
      )}
    </section>
  );
}

export default function BiTab({ onInvestigateInChat }) {
  const [target, setTarget] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [windowHours, setWindowHours] = useState(24);
  const [statusFilter, setStatusFilter] = useState(null);
  const [errorFilter, setErrorFilter] = useState(null);
  const [switchesCatalog, setSwitchesCatalog] = useState([]);
  const [bi, setBi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sourceVersion, setSourceVersion] = useState(0);
  const searchWrapRef = useRef(null);

  useEffect(() => {
    // Recarrega o painel quando a fonte muda (Sandbox ↔ Zabbix Real).
    const onSource = () => setSourceVersion((v) => v + 1);
    window.addEventListener("wisenet-source-updated", onSource);
    return () => window.removeEventListener("wisenet-source-updated", onSource);
  }, []);

  useEffect(() => {
    fetch("/api/fleet/switches")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.switches) setSwitchesCatalog(data.switches);
      })
      .catch(() => {});
  }, [sourceVersion]);

  useEffect(() => {
    function handleOutside(e) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  async function loadBi(nextTarget = target, nextWindow = windowHours) {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ target: nextTarget, window_hours: String(nextWindow) });
      const res = await fetch(`/api/bi?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.fields?.target ||
            (data.fields?.zabbix ? `Zabbix indisponível: ${data.fields.zabbix}` : "Não foi possível carregar o Painel BI."),
        );
      }
      setBi(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBi(target, windowHours);
  }, [target, windowHours, sourceVersion]);

  function applySearch(e) {
    e.preventDefault();
    const clean = searchInput.trim();
    setDropdownOpen(false);
    setStatusFilter(null);
    setErrorFilter(null);
    setTarget(clean || "all");
  }

  function pickTarget(value, display) {
    setSearchInput(display);
    setTarget(value);
    setStatusFilter(null);
    setErrorFilter(null);
    setDropdownOpen(false);
  }

  function toggleStatusFilter(key) {
    setStatusFilter((prev) => (prev === key ? null : key));
  }

  function toggleErrorFilter(key) {
    setErrorFilter((prev) => (prev === key ? null : key));
  }

  const needle = searchInput.trim().toLowerCase();
  const filteredDropdownSwitches = switchesCatalog.filter(
    (sw) =>
      !needle ||
      sw.hostname.toLowerCase().includes(needle) ||
      sw.ip.toLowerCase().includes(needle) ||
      sw.location.toLowerCase().includes(needle),
  );

  const rawErrCharts = bi?.error_charts || {};

  function matchesErrorFilterSwitch(sw) {
    if (!errorFilter) return true;
    if (errorFilter === "crc_errors") return sw.in_errors_delta > 0;
    if (errorFilter === "out_discards") return sw.out_discards_delta > 0;
    if (errorFilter === "flapping") return sw.flaps_count > 0;
    if (errorFilter === "broadcast") return sw.broadcast_pps_max > 500;
    return true;
  }

  function matchesErrorFilterPort(p) {
    if (!errorFilter) return true;
    if (errorFilter === "crc_errors") return p.stats.in_errors_delta > 0;
    if (errorFilter === "out_discards") return p.stats.out_discards_delta > 0;
    if (errorFilter === "flapping") return p.stats.flaps_count > 0;
    if (errorFilter === "broadcast") return p.stats.broadcast_pps_max > 500;
    return true;
  }

  const visibleSwitches =
    bi?.mode === "fleet"
      ? bi.switches.filter(
          (sw) => (!statusFilter || sw.health_status === statusFilter) && matchesErrorFilterSwitch(sw),
        )
      : [];

  const visiblePorts =
    bi?.mode === "switch"
      ? bi.ports.filter((p) => {
          const st = p.severity === "critical" ? "critical" : p.severity === "warning" ? "warning" : "healthy";
          return (!statusFilter || st === statusFilter) && matchesErrorFilterPort(p);
        })
      : [];

  const visibleNamesSet = new Set(
    bi?.mode === "fleet" ? visibleSwitches.map((s) => s.hostname) : visiblePorts.map((p) => p.port),
  );

  const visibleAlerts = (bi?.alerts_feed || []).filter((a) => {
    if (!statusFilter && !errorFilter) return true;
    return bi?.mode === "fleet" ? visibleNamesSet.has(a.hostname) : !a.port || visibleNamesSet.has(a.port);
  });

  const filterErrList = (list = []) =>
    statusFilter ? list.filter((item) => visibleNamesSet.has(item.label)) : list;

  const hasCrossFilter = Boolean(statusFilter || errorFilter);

  return (
    <div className="stack-layout">
      <IncidentsCard onInvestigateInChat={onInvestigateInChat} />
      <section className="result-panel bi-toolbar">
        <div className="panel-heading spread">
          <div style={{ display: "flex", gap: 11, alignItems: "center" }}>
            <span className="section-icon">
              <Icon name="bi" size={16} />
            </span>
            <div>
              <h2>
                {bi?.mode === "switch"
                  ? `Telemetria Individual — ${bi.switch.hostname} (${bi.switch.ip})`
                  : "Inteligência Operacional (BI) — Parque de Switches Cisco"}
              </h2>
              <p className="muted">
                {bi?.mode === "switch"
                  ? `${bi.switch.model} · ${bi.switch.location} · ${bi.switch.ios_version} · Uptime ${bi.switch.uptime_hours}h`
                  : "Selecione qualquer fatia do donut ou card de anomalia para filtrar todo o painel (cross-filtering)."}
              </p>
            </div>
          </div>
          <div className="pill-row">
            {bi?.mode === "switch" && (
              <>
                <button type="button" onClick={() => pickTarget("all", "")}>
                  <Icon name="arrow-left" size={14} />
                  <span>Visão do Parque</span>
                </button>
                <button
                  type="button"
                  className="primary"
                  style={{ width: "auto" }}
                  onClick={() =>
                    onInvestigateInChat(
                      `Quero ver a saúde do switch ${bi.switch.hostname} nas últimas ${windowHours} horas`,
                      windowHours,
                    )
                  }
                >
                  <span>Investigar {bi.switch.hostname} no Chat IA</span>
                  <Icon name="arrow-right" size={13} />
                </button>
              </>
            )}
            <span className="pill mono">{bi?.collection_mode || "trends"}</span>
          </div>
        </div>

        <form className="bi-controls" onSubmit={applySearch}>
          <div className="bi-search" ref={searchWrapRef}>
            <label htmlFor="bi-target">Escopo (Hostname ou Endereço IP)</label>
            <input
              id="bi-target"
              type="text"
              autoComplete="off"
              placeholder="Parque completo (ou pesquise SW-IND-01 / 10.20.30.1)"
              value={searchInput}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setDropdownOpen(false);
              }}
            />
            {dropdownOpen && (
              <div className="switch-dropdown" role="listbox" aria-label="Switches disponíveis">
                <button
                  type="button"
                  role="option"
                  aria-selected={target === "all"}
                  className={target === "all" ? "switch-option selected" : "switch-option"}
                  onClick={() => pickTarget("all", "")}
                >
                  <span className="switch-option-main">
                    <strong>Visão Executiva — Todos os switches ({switchesCatalog.length})</strong>
                  </span>
                  <span className="switch-option-sub">Parque consolidado</span>
                </button>
                {filteredDropdownSwitches.length > 0 ? (
                  filteredDropdownSwitches.map((sw) => (
                    <button
                      key={sw.hostname}
                      type="button"
                      role="option"
                      aria-selected={target === sw.hostname}
                      className={target === sw.hostname ? "switch-option selected" : "switch-option"}
                      onClick={() => pickTarget(sw.hostname, sw.hostname)}
                    >
                      <span className="switch-option-main">
                        <span className={`dot-status ${sw.health_status}`} />
                        <strong>{sw.hostname}</strong>
                        <span className="muted">{sw.ip}</span>
                      </span>
                      <span className="switch-option-sub">{sw.location}</span>
                    </button>
                  ))
                ) : (
                  <div className="switch-option muted">Nenhum ativo encontrado para "{searchInput}".</div>
                )}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="bi-window">Janela de Observação</label>
            <select
              id="bi-window"
              value={windowHours}
              onChange={(e) => setWindowHours(Number(e.target.value))}
            >
              <option value={3}>Últimas 3 horas (history)</option>
              <option value={24}>Últimas 24 horas (trends)</option>
              <option value={48}>Últimos 2 dias / 48h (trends)</option>
            </select>
          </div>

          <div className="bi-actions">
            <button className="primary" type="submit" disabled={loading}>
              Aplicar escopo
            </button>
          </div>
        </form>

        {hasCrossFilter && (
          <div className="active-filters-bar">
            <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Icon name="filter" size={12} />
              <span>Cross-filter ativo:</span>
            </span>
            {statusFilter && (
              <button type="button" className="pill pi3-pill filter-pill" onClick={() => setStatusFilter(null)}>
                <span>Status: {STATUS_LABELS[statusFilter]}</span>
                <Icon name="close" size={11} />
              </button>
            )}
            {errorFilter && (
              <button type="button" className="pill anomaly filter-pill" onClick={() => setErrorFilter(null)}>
                <span>Anomalia: {ERROR_FILTER_LABELS[errorFilter]}</span>
                <Icon name="close" size={11} />
              </button>
            )}
            <button
              type="button"
              className="small-btn ghost"
              onClick={() => {
                setStatusFilter(null);
                setErrorFilter(null);
              }}
            >
              Limpar filtros
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="error" role="alert">
          <strong>Ativo não localizado</strong>
          <p>{error}</p>
        </div>
      )}

      {bi && !loading && (
        <>
          <div className="kpi-grid kpi-6">
            <div className="kpi-card">
              <span>{bi.mode === "fleet" ? "Health Score do Parque" : "Health Score do Ativo"}</span>
              <strong>
                {bi.mode === "fleet" ? bi.kpis.avg_health_score : bi.kpis.health_score}/100
              </strong>
              <small className="muted">SLA estimado: {bi.kpis.availability_pct}%</small>
            </div>
            <div className="kpi-card">
              <span>Throughput Máx. (RX)</span>
              <strong>{fmt(bi.kpis.peak_in_mbps)} Mbps</strong>
              <small className="muted">
                {bi.mode === "fleet"
                  ? `Pico CPU ${bi.kpis.peak_cpu_pct}% · Temp ${bi.kpis.peak_temp_c}°C`
                  : `CPU ${bi.kpis.cpu_max_pct}% · Temp ${bi.kpis.temp_max_c}°C`}
              </small>
            </div>
            <div className="kpi-card">
              <span>Erros CRC / Entrada</span>
              <strong className={bi.kpis.total_in_errors > 0 ? "text-danger" : ""}>
                +{fmt(bi.kpis.total_in_errors)}
              </strong>
              <small className="muted">Delta líquido pós-resets</small>
            </div>
            <div className="kpi-card">
              <span>Descartes de Saída</span>
              <strong className={bi.kpis.total_out_discards > 0 ? "text-warn" : ""}>
                +{fmt(bi.kpis.total_out_discards)}
              </strong>
              <small className="muted">Saturação de fila / QoS</small>
            </div>
            <div className="kpi-card">
              <span>Transições Link Flap</span>
              <strong className={bi.kpis.total_flaps > 0 ? "text-danger" : ""}>
                {bi.kpis.total_flaps} eventos
              </strong>
              <small className="muted">Portas críticas afetadas: {bi.kpis.critical_ports_affected}</small>
            </div>
            <div className="kpi-card">
              <span>Broadcast & Integridade</span>
              <strong>{fmt(bi.kpis.peak_broadcast_pps)} pps</strong>
              <small className="muted">
                Saneados: {bi.kpis.dirty_data_handled.null_samples} null ·{" "}
                {bi.kpis.dirty_data_handled.counter_resets} resets
              </small>
            </div>
          </div>

          <div className="bi-main-grid">
            <section className="result-panel">
              <div className="panel-heading spread">
                <div>
                  <h3>
                    {bi.mode === "fleet"
                      ? `Ranking de Saúde Operacional (${visibleSwitches.length}/${bi.switches.length} ativos)`
                      : `Criticidade e Utilização por Interface (${visiblePorts.length}/${bi.ports.length} portas)`}
                  </h3>
                  <p className="muted">
                    {bi.mode === "fleet"
                      ? "Selecione qualquer switch para inspecionar suas interfaces individualmente."
                      : "Interfaces críticas priorizadas · Compare tráfego, oscilações e descartes."}
                  </p>
                </div>
              </div>

              {bi.mode === "fleet" ? (
                visibleSwitches.length > 0 ? (
                  <div className="ranking-chart">
                    {visibleSwitches.map((sw) => (
                      <div key={sw.hostname} className="rank-row">
                        <button
                          type="button"
                          className="rank-bar-btn"
                          onClick={() => pickTarget(sw.hostname, sw.hostname)}
                          title={`Abrir telemetria individual de ${sw.hostname} (${sw.ip})`}
                        >
                          <div className="rank-meta">
                            <span className="rank-host">
                              <i className={`dot-status ${sw.health_status}`} />
                              <strong>{sw.hostname}</strong>
                              <small className="muted">{sw.ip}</small>
                            </span>
                            <span className="rank-badges">
                              <small className="muted">{sw.location}</small>
                              {sw.critical_ports_affected > 0 && (
                                <span className="pill anomaly">{sw.critical_ports_affected} crítica</span>
                              )}
                              <strong>{sw.health_score}/100</strong>
                            </span>
                          </div>
                          <div className="rank-track">
                            <div
                              className={`rank-fill ${sw.health_status}`}
                              style={{ width: `${sw.health_score}%` }}
                            />
                          </div>
                        </button>
                        <button
                          type="button"
                          className="small-btn"
                          onClick={() =>
                            onInvestigateInChat(
                              `Quero ver a saúde do switch ${sw.hostname} nas últimas ${windowHours} horas`,
                              windowHours,
                            )
                          }
                        >
                          <span>Chat IA</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted empty-result">Nenhum ativo corresponde aos filtros aplicados.</p>
                )
              ) : visiblePorts.length > 0 ? (
                <div className="ranking-chart">
                  {visiblePorts.map((p) => {
                    const utilPct = Math.min(100, Math.round((p.stats.in_mbps_max / 1000) * 100));
                    const statusClass =
                      p.severity === "critical" ? "critical" : p.severity === "warning" ? "warning" : "healthy";
                    return (
                      <div key={p.port} className="rank-row single">
                        <div className="rank-bar-static">
                          <div className="rank-meta">
                            <span className="rank-host">
                              <i className={`dot-status ${statusClass}`} />
                              <strong className="mono">{p.port}</strong>
                              <small className="muted" style={{ fontFamily: "var(--font-sans)" }}>
                                {p.alias}
                              </small>
                              {p.critical && <span className="pill anomaly">CRÍTICA</span>}
                              {p.preventive_rule && (
                                <span
                                  className={`pill sev-${p.preventive_rule.severity === "critical" ? "critical" : "warning"}`}
                                  title={`Regra ${p.preventive_rule.rule_id}: ${p.preventive_rule.flaps_in_window} quedas na janela de ${p.preventive_rule.window_minutes} min`}
                                >
                                  PREVENTIVO · MAU CONTATO
                                </span>
                              )}
                            </span>
                            <span className="rank-badges">
                              <span className="chip mono">{p.oper_status.toUpperCase()}</span>
                              <span className="chip">{p.stats.flaps_count} flaps</span>
                              <span className="chip">+{p.stats.in_errors_delta} err</span>
                              <strong>
                                {fmt(p.stats.in_mbps_max)} Mbps ({utilPct}%)
                              </strong>
                            </span>
                          </div>
                          <div className="rank-track">
                            <div
                              className={`rank-fill ${statusClass}`}
                              style={{ width: `${Math.max(5, utilPct)}%` }}
                            />
                          </div>
                          {p.issues.length > 0 && (
                            <small className="text-danger" style={{ display: "block", marginTop: 6, fontSize: 11.5 }}>
                              {p.issues.join(" · ")}
                            </small>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted empty-result">Nenhuma interface corresponde aos filtros aplicados.</p>
              )}
            </section>

            <div className="bi-right-stack">
              <section className="result-panel">
                <h3>{bi.mode === "fleet" ? "Distribuição de Saúde do Parque" : "Estado das Interfaces"}</h3>
                <StatusDonut
                  breakdown={bi.status_breakdown}
                  activeStatus={statusFilter}
                  onToggleStatus={toggleStatusFilter}
                  centerValue={bi.mode === "fleet" ? visibleSwitches.length : visiblePorts.length}
                  centerLabel={
                    statusFilter
                      ? STATUS_LABELS[statusFilter]
                      : bi.mode === "fleet"
                        ? "ativos"
                        : "portas"
                  }
                />
                <div className="alerts-mini">
                  <h4>Incidentes Prioritários Ativos ({visibleAlerts.length})</h4>
                  {visibleAlerts.length ? (
                    <ul>
                      {visibleAlerts.slice(0, 5).map((a, idx) => (
                        <li key={idx}>
                          <span
                            className={`pill sev-${a.severity === "disaster" || a.severity === "high" ? "critical" : "warning"}`}
                          >
                            {a.severity}
                          </span>
                          <div>
                            <strong>{a.hostname}</strong>{" "}
                            {a.port ? <span className="mono muted">({a.port})</span> : ""}
                            <small className="muted" style={{ display: "block", marginTop: 1 }}>
                              {a.title}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted small-note">Nenhum incidente ativo para o escopo filtrado.</p>
                  )}
                </div>
              </section>

              <div className="error-charts-grid two-by-two">
                <ErrorBreakdownCard
                  title="Erros CRC / Entrada"
                  unit="err"
                  items={filterErrList(rawErrCharts.crc_errors)}
                  color="#ef4444"
                  emptyText="Sem erros CRC no recorte."
                  active={errorFilter === "crc_errors"}
                  onToggleFilter={() => toggleErrorFilter("crc_errors")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Descartes de Saída"
                  unit="disc"
                  items={filterErrList(rawErrCharts.out_discards)}
                  color="#f59e0b"
                  emptyText="Sem descartes de saída."
                  active={errorFilter === "out_discards"}
                  onToggleFilter={() => toggleErrorFilter("out_discards")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Flapping / Mau Contato"
                  unit="flaps"
                  items={filterErrList(rawErrCharts.flapping)}
                  color="#ec4899"
                  emptyText="Sem flapping no recorte."
                  active={errorFilter === "flapping"}
                  onToggleFilter={() => toggleErrorFilter("flapping")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Picos de Broadcast"
                  unit="pps"
                  items={filterErrList(rawErrCharts.broadcast)}
                  color="#3b82f6"
                  emptyText="Sem picos de broadcast."
                  active={errorFilter === "broadcast"}
                  onToggleFilter={() => toggleErrorFilter("broadcast")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
              </div>
            </div>
          </div>

          <div className="two-col-grid">
            <section className="result-panel">
              <h3>Curva de Tráfego de Entrada ({bi.window_hours}h · Mbps)</h3>
              <TrafficChart series={bi.traffic_series} />
            </section>
            <section className="result-panel">
              <h3>Telemetria de Hardware — CPU, Memória e Temperatura ({bi.window_hours}h)</h3>
              <HardwareChart series={bi.trend_series} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
