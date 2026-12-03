"use client";

import { useEffect, useRef, useState } from "react";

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
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const colors = { healthy: "#28a07a", warning: "#f2b43b", critical: "#e04d4f" };
  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 148 148" className="donut-svg" role="img" aria-label="Distribuição de status (clique para filtrar)">
        <circle cx="74" cy="74" r={radius} fill="none" stroke="var(--surface-chip)" strokeWidth="16" />
        {breakdown.map((seg) => {
          const dash = (seg.count / total) * circumference;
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
              strokeWidth={isSelected ? "21" : "16"}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 74 74)"
              style={{
                cursor: seg.count > 0 ? "pointer" : "default",
                opacity: isDimmed ? 0.3 : 1,
                transition: "opacity .18s ease, stroke-width .18s ease",
              }}
              onClick={() => seg.count > 0 && onToggleStatus(seg.key)}
            >
              <title>
                {seg.label}: {seg.count} — clique para filtrar
              </title>
            </circle>
          );
          offset += dash;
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
          return (
            <button
              key={seg.key}
              type="button"
              className={`donut-legend-btn ${isSelected ? "selected" : ""}`}
              onClick={() => seg.count > 0 && onToggleStatus(seg.key)}
              disabled={seg.count === 0}
              title={`Filtrar por ${seg.label}`}
            >
              <span>
                <i className={`dot-status ${seg.key}`} /> {seg.label}
              </span>
              <strong>{seg.count}</strong>
            </button>
          );
        })}
        <small className="muted" style={{ fontSize: 11 }}>
          Clique no gráfico ou legenda para filtrar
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
        {[0, 0.5, 1].map((r) => (
          <g key={r}>
            <line x1="48" x2="588" y1={y(maxVal * r)} y2={y(maxVal * r)} stroke="var(--chart-grid)" strokeDasharray="4 4" />
            <text x="42" y={y(maxVal * r) + 4} textAnchor="end">
              {Math.round(maxVal * r)}
            </text>
          </g>
        ))}
        <polygon points={`48,154 ${maxPts} 588,154`} fill="var(--chart-area)" />
        <polyline points={maxPts} fill="none" stroke="var(--blue)" strokeWidth="2.4" />
        <polyline points={avgPts} fill="none" stroke="#28a07a" strokeWidth="2" strokeDasharray="5 3" />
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
          Média (Mbps)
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
        {[0, 50, 80, 100].map((v) => (
          <g key={v}>
            <line
              x1="44"
              x2="588"
              y1={y(v)}
              y2={y(v)}
              stroke={v === 80 ? "rgba(224,77,79,0.45)" : "var(--chart-grid)"}
              strokeDasharray="4 4"
            />
            <text x="38" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <polyline points={cpuPts} fill="none" stroke="var(--blue)" strokeWidth="2.3" />
        <polyline points={memPts} fill="none" stroke="#8b6be8" strokeWidth="1.9" strokeDasharray="3 3" />
        <polyline points={tempPts} fill="none" stroke="#e04d4f" strokeWidth="2.2" />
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
          title="Clique para filtrar o painel por este tipo de erro"
        >
          <h4>{title}</h4>
        </button>
        <button
          type="button"
          className={`chip chip-toggle ${active ? "active" : ""}`}
          onClick={onToggleFilter}
        >
          {active ? "Filtrado ✓" : items.length ? `${items.length} afetado(s)` : "0"}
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
  const [statusFilter, setStatusFilter] = useState(null); // Cross-filter Power BI: healthy | warning | critical
  const [errorFilter, setErrorFilter] = useState(null); // Cross-filter: crc_errors | out_discards | flapping | broadcast
  const [switchesCatalog, setSwitchesCatalog] = useState([]);
  const [bi, setBi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const searchWrapRef = useRef(null);

  useEffect(() => {
    fetch("/api/fleet/switches")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.switches) setSwitchesCatalog(data.switches);
      })
      .catch(() => {});
  }, []);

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
      if (!res.ok) throw new Error(data.fields?.target || "Não foi possível carregar o Painel BI.");
      setBi(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBi(target, windowHours);
  }, [target, windowHours]);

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

  // Aplica Cross-Filtering dinâmico estilo Power BI / Grafana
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
      {/* Barra de controle de contexto */}
      <section className="result-panel bi-toolbar">
        <div className="panel-heading spread">
          <div>
            <h2>
              {bi?.mode === "switch"
                ? `BI Individual — ${bi.switch.hostname} (${bi.switch.ip})`
                : "BI Visão Geral — Parque de Switches Cisco"}
            </h2>
            <p className="muted">
              {bi?.mode === "switch"
                ? `${bi.switch.model} · ${bi.switch.location} · ${bi.switch.ios_version} · Uptime ${bi.switch.uptime_hours}h`
                : "Clique em qualquer fatia do gráfico ou card de erro para filtrar todo o painel (cross-filtering)."}
            </p>
          </div>
          <div className="pill-row">
            {bi?.mode === "switch" && (
              <>
                <button type="button" onClick={() => pickTarget("all", "")}>
                  ← Voltar para Visão Geral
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
                  Investigar {bi.switch.hostname} no Chat IA
                </button>
              </>
            )}
            <span className="pill">{bi?.collection_mode || "trends"}</span>
          </div>
        </div>

        <form className="bi-controls" onSubmit={applySearch}>
          <div className="bi-search" ref={searchWrapRef}>
            <label htmlFor="bi-target">Switch (Hostname ou IP)</label>
            <input
              id="bi-target"
              type="text"
              autoComplete="off"
              placeholder="Todos os switches (ou digite SW-IND-01 / 10.20.30.1)"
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
                    <strong>Visão Geral — Todos os switches ({switchesCatalog.length})</strong>
                  </span>
                  <span className="switch-option-sub">Parque completo</span>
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
                  <div className="switch-option muted">Nenhum switch encontrado para "{searchInput}".</div>
                )}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="bi-window">Período</label>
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
              Aplicar contexto
            </button>
          </div>
        </form>

        {hasCrossFilter && (
          <div className="active-filters-bar">
            <span className="muted">Filtro interativo ativo:</span>
            {statusFilter && (
              <button type="button" className="pill pi3-pill filter-pill" onClick={() => setStatusFilter(null)}>
                Status: {STATUS_LABELS[statusFilter]} ✕
              </button>
            )}
            {errorFilter && (
              <button type="button" className="pill anomaly filter-pill" onClick={() => setErrorFilter(null)}>
                Erro: {ERROR_FILTER_LABELS[errorFilter]} ✕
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
          <strong>Switch não encontrado</strong>
          <p>{error}</p>
        </div>
      )}

      {bi && !loading && (
        <>
          {/* 6 KPIs executivos e de rede */}
          <div className="kpi-grid kpi-6">
            <div className="kpi-card">
              <span>{bi.mode === "fleet" ? "Saúde & SLA do Parque" : "Saúde & SLA do Switch"}</span>
              <strong>
                {bi.mode === "fleet" ? bi.kpis.avg_health_score : bi.kpis.health_score}/100
              </strong>
              <small className="muted">Disponibilidade est.: {bi.kpis.availability_pct}%</small>
            </div>
            <div className="kpi-card">
              <span>Tráfego Máx. (Entrada)</span>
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
              <small className="muted">Incremento líquido (resets tratados)</small>
            </div>
            <div className="kpi-card">
              <span>Descartes de Saída</span>
              <strong className={bi.kpis.total_out_discards > 0 ? "text-warn" : ""}>
                +{fmt(bi.kpis.total_out_discards)}
              </strong>
              <small className="muted">Buffers / congestionamento</small>
            </div>
            <div className="kpi-card">
              <span>Flapping (up/down)</span>
              <strong className={bi.kpis.total_flaps > 0 ? "text-danger" : ""}>
                {bi.kpis.total_flaps} quedas
              </strong>
              <small className="muted">Portas críticas afetadas: {bi.kpis.critical_ports_affected}</small>
            </div>
            <div className="kpi-card">
              <span>Broadcast & Qualidade</span>
              <strong>{fmt(bi.kpis.peak_broadcast_pps)} pps</strong>
              <small className="muted">
                Dados sujos: {bi.kpis.dirty_data_handled.null_samples} null ·{" "}
                {bi.kpis.dirty_data_handled.counter_resets} resets
              </small>
            </div>
          </div>

          {/* Grid Principal Balanceado (sem lacuna!): Esquerda = Ranking | Direita = Donut + Alertas + Grid 2x2 de Erros */}
          <div className="bi-main-grid">
            <section className="result-panel">
              <div className="panel-heading spread">
                <div>
                  <h3>
                    {bi.mode === "fleet"
                      ? `Ranking Visual de Saúde (${visibleSwitches.length}/${bi.switches.length} switches)`
                      : `Utilização e Criticidade por Porta (${visiblePorts.length}/${bi.ports.length} portas)`}
                  </h3>
                  <p className="muted">
                    {bi.mode === "fleet"
                      ? "Clique em qualquer barra para abrir o BI individual do switch."
                      : "Portas críticas aparecem destacadas · Compare tráfego, flaps e erros."}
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
                          title={`Abrir visão individual de ${sw.hostname} (${sw.ip})`}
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
                                <span className="pill anomaly">{sw.critical_ports_affected} porta crítica</span>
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
                          Chat IA
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted empty-result">Nenhum switch corresponde aos filtros selecionados.</p>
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
                              <strong>{p.port}</strong>
                              <small className="muted">{p.alias}</small>
                              {p.critical && <span className="pill anomaly">CRÍTICA</span>}
                            </span>
                            <span className="rank-badges">
                              <span className="chip">{p.oper_status.toUpperCase()}</span>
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
                          {p.issues.length > 0 && <small className="text-danger">{p.issues.join(" · ")}</small>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted empty-result">Nenhuma porta corresponde aos filtros selecionados.</p>
              )}
            </section>

            {/* Coluna direita empilhada: Donut/Alertas + 4 Mini-Gráficos de Erros (preenche 100% da altura!) */}
            <div className="bi-right-stack">
              <section className="result-panel">
                <h3>{bi.mode === "fleet" ? "Composição de Saúde do Parque" : "Status das Interfaces"}</h3>
                <StatusDonut
                  breakdown={bi.status_breakdown}
                  activeStatus={statusFilter}
                  onToggleStatus={toggleStatusFilter}
                  centerValue={bi.mode === "fleet" ? visibleSwitches.length : visiblePorts.length}
                  centerLabel={
                    statusFilter
                      ? STATUS_LABELS[statusFilter]
                      : bi.mode === "fleet"
                        ? "switches"
                        : "portas"
                  }
                />
                <div className="alerts-mini">
                  <h4>Alertas Prioritários Ativos ({visibleAlerts.length})</h4>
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
                            <strong>{a.hostname}</strong> {a.port ? `(${a.port})` : ""}
                            <small className="muted" style={{ display: "block" }}>
                              {a.title}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted small-note">Nenhum alerta ativo para o recorte atual.</p>
                  )}
                </div>
              </section>

              <div className="error-charts-grid two-by-two">
                <ErrorBreakdownCard
                  title="Erros CRC / Entrada"
                  unit="err"
                  items={filterErrList(rawErrCharts.crc_errors)}
                  color="#e04d4f"
                  emptyText="Sem erros CRC no recorte."
                  active={errorFilter === "crc_errors"}
                  onToggleFilter={() => toggleErrorFilter("crc_errors")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Descartes de Saída"
                  unit="disc"
                  items={filterErrList(rawErrCharts.out_discards)}
                  color="#f2b43b"
                  emptyText="Sem descartes de saída."
                  active={errorFilter === "out_discards"}
                  onToggleFilter={() => toggleErrorFilter("out_discards")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Flapping / Mau Contato"
                  unit="flaps"
                  items={filterErrList(rawErrCharts.flapping)}
                  color="#c84b9d"
                  emptyText="Sem flapping no recorte."
                  active={errorFilter === "flapping"}
                  onToggleFilter={() => toggleErrorFilter("flapping")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
                <ErrorBreakdownCard
                  title="Picos de Broadcast"
                  unit="pps"
                  items={filterErrList(rawErrCharts.broadcast)}
                  color="#2356bd"
                  emptyText="Sem picos de broadcast."
                  active={errorFilter === "broadcast"}
                  onToggleFilter={() => toggleErrorFilter("broadcast")}
                  onSelectLabel={bi.mode === "fleet" ? (host) => pickTarget(host, host) : null}
                />
              </div>
            </div>
          </div>

          {/* Linha Inferior: 2 Gráficos Temporais lado a lado */}
          <div className="two-col-grid">
            <section className="result-panel">
              <h3>Tráfego de Entrada ({bi.window_hours}h · Mbps)</h3>
              <TrafficChart series={bi.traffic_series} />
            </section>
            <section className="result-panel">
              <h3>Saúde de Hardware — CPU, Memória e Temperatura ({bi.window_hours}h)</h3>
              <HardwareChart series={bi.trend_series} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
