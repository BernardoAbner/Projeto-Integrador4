"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icons";

const DEFAULTS = { enabled: true, flapping_threshold: 3, window_minutes: 1440, critical_min_flaps: 1 };

const WINDOW_PRESETS = [
  { value: 10, label: "10 min" },
  { value: 60, label: "1 h" },
  { value: 180, label: "3 h" },
  { value: 1440, label: "24 h" },
  { value: 2880, label: "48 h" },
];

/** Alertas das regras preventivas (mau contato) exibidos no laudo de diagnóstico. */
export function PreventiveAlerts({ alerts }) {
  if (!alerts?.length) return null;
  return (
    <section className="preventive-alerts" aria-label="Alertas preventivos de mau contato">
      {alerts.map((alert, idx) => (
        <div key={`${alert.rule_id}-${idx}`} className={`preventive-alert sev-${alert.severity === "critical" ? "critical" : "warning"}`}>
          <div className="pill-row">
            <span className={`pill sev-${alert.severity === "critical" ? "critical" : "warning"}`}>
              {alert.severity === "critical" ? "PRIORIDADE MÁXIMA · PORTA CRÍTICA" : "ALERTA PREVENTIVO"}
            </span>
            <span className="chip mono">{alert.rule_id}</span>
          </div>
          <p>{alert.message}</p>
        </div>
      ))}
    </section>
  );
}

/** Painel para ajustar limiar e janela das regras preventivas (GET/PUT /api/rules). */
export default function RulesPanel() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/rules", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data?.settings && setSettings(data.settings))
      .catch(() => setStatus("Não foi possível carregar as regras."));
  }, []);

  function update(field, value) {
    setSettings((prev) => ({ ...prev, [field]: value }));
    setStatus("");
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch("/api/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: settings.enabled,
          flapping_threshold: Number(settings.flapping_threshold),
          window_minutes: Number(settings.window_minutes),
          critical_min_flaps: Number(settings.critical_min_flaps),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const detail = Object.values(data.fields || {})[0];
        throw new Error(detail || "Valores inválidos.");
      }
      setSettings(data.settings);
      setStatus("Regras salvas. Valem para Diagnóstico, Chat e Painel BI.");
    } catch (err) {
      setStatus(`Erro ao salvar: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="rules-panel">
      <summary>
        <Icon name="shield" size={14} />
        <span>Regras preventivas de mau contato</span>
      </summary>
      <form onSubmit={save}>
        <p className="muted">
          Detecta quedas repetidas de link (up → down) mesmo sem erros CRC. Portas críticas recebem prioridade
          máxima.
        </p>
        <label className="rules-check">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => update("enabled", e.target.checked)}
          />
          <span>Regras ativas</span>
        </label>
        <label htmlFor="rules-threshold">Quedas para alertar (porta comum)</label>
        <input
          id="rules-threshold"
          type="number"
          min={2}
          max={50}
          value={settings.flapping_threshold}
          onChange={(e) => update("flapping_threshold", e.target.value)}
        />
        <label htmlFor="rules-critical">Quedas para alertar (porta crítica)</label>
        <input
          id="rules-critical"
          type="number"
          min={1}
          max={10}
          value={settings.critical_min_flaps}
          onChange={(e) => update("critical_min_flaps", e.target.value)}
        />
        <label htmlFor="rules-window">Janela de observação</label>
        <select
          id="rules-window"
          value={settings.window_minutes}
          onChange={(e) => update("window_minutes", Number(e.target.value))}
        >
          {[...WINDOW_PRESETS, ...(WINDOW_PRESETS.some((p) => p.value === Number(settings.window_minutes))
            ? []
            : [{ value: Number(settings.window_minutes), label: `${settings.window_minutes} min` }])].map((preset) => (
            <option key={preset.value} value={preset.value}>
              {preset.label}
            </option>
          ))}
        </select>
        <button type="submit" className="small-btn" disabled={saving}>
          {saving ? "Salvando…" : "Salvar regras"}
        </button>
        {status && (
          <p className="muted" role="status">
            {status}
          </p>
        )}
      </form>
    </details>
  );
}
