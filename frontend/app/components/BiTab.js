"use client";

import { useEffect, useRef, useState } from "react";

function TrendMiniChart({ series }) {
  if (!series || !series.length) return <p className="muted">Sem pontos na janela.</p>;
  const cpuMax = Math.max(...series.map((s) => s.cpu_avg_pct || 0), 100);
  const tempMax = Math.max(...series.map((s) => s.temp_max_c || 0), 80);
  const x = (i) => 45 + (i / Math.max(series.length - 1, 1)) * 540;
  const yCpu = (v) => 150 - (v / cpuMax) * 120;
  const yTemp = (v) => 150 - (v / tempMax) * 120;
  const cpuPts = series.map((s, i) => `${x(i)},${yCpu(s.cpu_avg_pct || 0)}`).join(" ");
  const tempPts = series.map((s, i) => `${x(i)},${yTemp(s.temp_max_c || 0)}`).join(" ");

  return (
    <figure className="chart">
      <svg viewBox="0 0 610 185" role="img" aria-label="Tendência de CPU e Temperatura na janela selecionada">
        {[0, 0.5, 1].map((r) => (
          <line
            key={r}
            x1="45"
            x2="585"
            y1={150 - r * 120}
            y2={150 - r * 120}
            stroke="var(--chart-grid)"
            strokeDasharray="4 4"
          />
        ))}
        <polyline points={cpuPts} fill="none" stroke="var(--blue)" strokeWidth="2.4" />
        <polyline points={tempPts} fill="none" stroke="#e04d4f" strokeWidth="2.2" strokeDasharray="5 3" />
        <text x="45" y="172">{series[0].hour_offset}h</text>
        <text x="585" y="172" textAnchor="end">
          Agora
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="legend-line" />
          CPU (%)
        </span>
        <span>
          <i className="legend-dot" />
          Temperatura máx. (°C)
        </span>
      </figcaption>
    </figure>
  );
}

export default function BiTab({ onInvestigateInChat }) {
  const [target, setTarget] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [windowHours, setWindowHours] = useState(24);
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
    setTarget(clean || "all");
  }

  function pickTarget(value, display) {
    setSearchInput(display);
    setTarget(value);
    setDropdownOpen(false);
  }

  const needle = searchInput.trim().toLowerCase();
  const filteredSwitches = switchesCatalog.filter(
    (sw) =>
      !needle ||
      sw.hostname.toLowerCase().includes(needle) ||
      sw.ip.toLowerCase().includes(needle) ||
      sw.location.toLowerCase().includes(needle),
  );

  const maxDist = Math.max(...(bi?.failure_distribution || []).map((d) => d.count), 1);

  return (
    <div className="stack-layout">
      {/* Barra de controle de contexto: Visão Geral <-> Individual por Hostname ou IP */}
      <section className="result-panel bi-toolbar">
        <div className="panel-heading spread">
          <div>
            <h2>
              {bi?.mode === "switch"
                ? `BI Individual — ${bi.switch.hostname} (${bi.switch.ip})`
                : "BI Visão Geral — Parque de Switches Cisco"}
            </h2>
            <p className="muted">
              Mesma estrutura analítica adaptada ao contexto selecionado. Digite ou escolha um hostname/IP para filtrar.
            </p>
          </div>
          <div className="pill-row">
            {bi?.mode === "switch" && (
              <button type="button" onClick={() => pickTarget("all", "")}>
                ← Voltar para Visão Geral
              </button>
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
                {filteredSwitches.length > 0 ? (
                  filteredSwitches.map((sw) => (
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
              <option value={3}>Últimas 3 horas</option>
              <option value={24}>Últimas 24 horas</option>
              <option value={48}>Últimos 2 dias (48h)</option>
            </select>
          </div>

          <div className="bi-actions">
            <button className="primary" type="submit" disabled={loading}>
              Aplicar contexto
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div className="error" role="alert">
          <strong>Switch não encontrado</strong>
          <p>{error}</p>
        </div>
      )}

      {bi && !loading && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span>{bi.mode === "fleet" ? "Saúde Média do Parque" : "Health Score do Switch"}</span>
              <strong>{bi.mode === "fleet" ? `${bi.kpis.avg_health_score}/100` : `${bi.kpis.health_score}/100`}</strong>
              <small className="muted">
                {bi.mode === "fleet"
                  ? `${bi.kpis.healthy_count} OK · ${bi.kpis.warning_count} Atenção · ${bi.kpis.critical_count} Crítico`
                  : `${bi.switch.model} · Uptime ${bi.kpis.uptime_hours}h`}
              </small>
            </div>
            <div className="kpi-card">
              <span>{bi.mode === "fleet" ? "Switches Monitorados" : "CPU / Mem / Temp máx."}</span>
              <strong>
                {bi.mode === "fleet"
                  ? bi.kpis.switches_total
                  : `${bi.kpis.cpu_max_pct}% · ${bi.kpis.mem_max_pct}% · ${bi.kpis.temp_max_c}°C`}
              </strong>
              <small className="muted">{bi.mode === "fleet" ? `Fonte: ${bi.provider}` : bi.switch.location}</small>
            </div>
            <div className="kpi-card">
              <span>Portas Críticas em Alerta</span>
              <strong className={bi.kpis.critical_ports_affected > 0 ? "text-danger" : ""}>
                {bi.kpis.critical_ports_affected}
              </strong>
              <small className="muted">Triggers ativas: {bi.kpis.active_triggers_total}</small>
            </div>
            <div className="kpi-card">
              <span>Dados Sujos Tratados</span>
              <strong>
                {bi.kpis.dirty_data_handled.null_samples} null · {bi.kpis.dirty_data_handled.counter_resets} resets
              </strong>
              <small className="muted">Consolidação determinística sem falhas</small>
            </div>
          </div>

          <div className="two-col-grid">
            <section className="result-panel">
              <h3>Tendência do Período ({bi.window_hours}h)</h3>
              <TrendMiniChart series={bi.trend_series} />
            </section>
            <section className="result-panel">
              <h3>Distribuição de Anomalias</h3>
              {bi.failure_distribution?.length ? (
                <div className="bars">
                  {bi.failure_distribution.map((item) => (
                    <div key={item.category} className="bar-row">
                      <span>{item.category}</span>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: `${(item.count / maxDist) * 100}%` }} />
                      </div>
                      <strong>{item.count}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Nenhuma anomalia registrada neste contexto.</p>
              )}
            </section>
          </div>

          {bi.mode === "fleet" ? (
            <section className="result-panel">
              <div className="panel-heading spread">
                <div>
                  <h3>Ranking de Saúde dos Switches</h3>
                  <p className="muted">Clique em qualquer switch para abrir a visão individual ou investigue no Chat.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Switch / IP</th>
                      <th>Local / Modelo</th>
                      <th>Saúde</th>
                      <th>CPU / Temp</th>
                      <th>Portas Críticas</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bi.switches.map((sw) => (
                      <tr key={sw.hostname}>
                        <td>
                          <strong>{sw.hostname}</strong>
                          <div className="muted small-meta">{sw.ip}</div>
                        </td>
                        <td>
                          {sw.location}
                          <div className="muted small-meta">{sw.model}</div>
                        </td>
                        <td>
                          <span className={`pill sev-${sw.health_status}`}>
                            {sw.health_score}/100 ({sw.health_status})
                          </span>
                        </td>
                        <td>
                          {sw.cpu_max_pct}% · {sw.temp_max_c}°C
                        </td>
                        <td>{sw.critical_ports_affected}</td>
                        <td>
                          <div className="action-row">
                            <button
                              type="button"
                              className="small-btn"
                              onClick={() => pickTarget(sw.hostname, sw.hostname)}
                            >
                              Ver Individual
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
                              Investigar no Chat
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="result-panel">
              <div className="panel-heading spread">
                <div>
                  <h3>Interfaces do Switch {bi.switch.hostname}</h3>
                  <p className="muted">Portas críticas com anomalias aparecem destacadas no topo.</p>
                </div>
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
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Porta / Descrição</th>
                      <th>Perfil</th>
                      <th>Estado</th>
                      <th>Tráfego máx.</th>
                      <th>Flaps / Erros</th>
                      <th>Diagnóstico Determinístico</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bi.ports.map((p) => (
                      <tr key={p.port}>
                        <td>
                          <strong>{p.port}</strong>
                          <div className="muted small-meta">{p.alias}</div>
                        </td>
                        <td>
                          {p.critical ? (
                            <span className="pill anomaly">CRÍTICA</span>
                          ) : (
                            <span className="chip">Padrão</span>
                          )}
                        </td>
                        <td>{p.oper_status}</td>
                        <td>{p.stats.in_mbps_max} Mbps</td>
                        <td>
                          {p.stats.flaps_count} flaps · +{p.stats.in_errors_delta} err
                        </td>
                        <td>
                          {p.issues.length ? (
                            p.issues.join("; ")
                          ) : (
                            <span className="muted">Operação normal</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
