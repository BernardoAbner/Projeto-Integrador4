"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icons";

const SEVERITY_CLASS = { disaster: "critical", high: "critical", average: "warning", warning: "warning", info: "info" };

const STATUS_LABEL = {
  queued: "Na fila",
  diagnosed: "Diagnosticado",
  rag_only: "Registrado (sem série da porta)",
  diagnosis_failed: "Falha na IA",
  zabbix_unavailable: "Zabbix indisponível",
  resolved: "Resolvido",
};

/** Seletor de fonte de dados: Sandbox (padrão no deploy público) ↔ Zabbix Real. */
export function DataSourceSwitch() {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function load() {
    fetch("/api/telemetry/source", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setInfo(data))
      .catch(() => {});
  }

  useEffect(load, []);

  async function choose(source) {
    if (!info || info.active === source) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/telemetry/source", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.error === "zabbix_not_configured"
            ? "Zabbix não configurado no servidor (ZABBIX_URL / ZABBIX_API_TOKEN)."
            : data.fields?.zabbix || "Não foi possível conectar ao Zabbix.",
        );
      }
      setInfo(data);
      setMessage(source === "zabbix" ? "Conectado ao Zabbix Real." : "Usando o parque simulado.");
      window.dispatchEvent(new Event("wisenet-source-updated"));
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!info) return null;
  return (
    <div className="source-switch" role="group" aria-label="Fonte de dados de telemetria">
      <p className="sidebar-title">Fonte de Telemetria</p>
      <div className="source-options">
        {info.options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={info.active === opt.id ? "source-option active" : "source-option"}
            aria-pressed={info.active === opt.id}
            disabled={busy || !opt.available}
            title={opt.available ? opt.label : "Configure ZABBIX_URL e ZABBIX_API_TOKEN no backend"}
            onClick={() => choose(opt.id)}
          >
            <Icon name={opt.id === "zabbix" ? "database" : "server"} size={13} />
            <span>{opt.id === "zabbix" ? "Zabbix Real" : "Sandbox"}</span>
          </button>
        ))}
      </div>
      {message && <small className="muted source-message">{message}</small>}
    </div>
  );
}

/** Incidentes recebidos pelo webhook do Zabbix (POST /api/webhooks/zabbix). */
export function IncidentsCard({ onInvestigateInChat }) {
  const [incidents, setIncidents] = useState([]);

  useEffect(() => {
    let alive = true;
    function load() {
      fetch("/api/incidents?limit=8", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => alive && data && setIncidents(data.incidents || []))
        .catch(() => {});
    }
    load();
    const timer = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!incidents.length) return null;
  return (
    <section className="result-panel incidents-card" aria-label="Incidentes recebidos do Zabbix">
      <div className="panel-heading">
        <span className="section-icon">
          <Icon name="bell" size={16} />
        </span>
        <div>
          <h2>Incidentes recentes do Zabbix (webhook)</h2>
          <p className="muted">Cada alerta dispara detector híbrido, regras preventivas e busca na base Cisco.</p>
        </div>
      </div>
      <ul className="incident-list">
        {incidents.map((inc) => (
          <li key={inc.incident_id} className="incident-row">
            <div className="pill-row">
              <span className={`pill sev-${SEVERITY_CLASS[inc.severity] || "info"}`}>{inc.severity}</span>
              <span className="chip">{STATUS_LABEL[inc.status] || inc.status}</span>
              {inc.critical_port && <span className="pill anomaly">PORTA CRÍTICA</span>}
              {inc.rule_alerts?.length > 0 && <span className="pill sev-warning">MAU CONTATO</span>}
            </div>
            <strong className="incident-title">{inc.trigger_name}</strong>
            <small className="muted">
              {inc.host}
              {inc.ip ? ` (${inc.ip})` : ""} · {new Date(inc.received_at * 1000).toLocaleString("pt-BR")}
            </small>
            {inc.diagnosis?.summary && <p className="incident-summary">{inc.diagnosis.summary}</p>}
            {onInvestigateInChat && inc.status !== "resolved" && (
              <button
                type="button"
                className="small-btn"
                onClick={() => onInvestigateInChat(`Quero ver a saúde do switch ${inc.host} nas últimas 3 horas`, 3)}
              >
                <span>Investigar no Chat</span>
                <Icon name="arrow-right" size={12} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
