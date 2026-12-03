"use client";

import { Icon } from "./Icons";

export default function TransparencyCard({ transparency }) {
  if (!transparency) return null;
  const counts = transparency.anonymized_counts || {};
  const maskedTotal = (counts.IP || 0) + (counts.MAC || 0) + (counts.HOST || 0);
  const scores = Object.entries(transparency.source_scores || {});

  return (
    <details className="transparency-box">
      <summary>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Icon name="shield" size={14} />
          <span>Auditoria de IA & Conformidade LGPD</span>
        </span>
        <small className="muted">
          {transparency.model || "modelo padrão"} · {transparency.total_tokens || 0} tokens ·{" "}
          {Math.round(transparency.latency_ms || 0)} ms
        </small>
      </summary>
      <div className="transparency-grid">
        <div>
          <span className="muted">Provedor / Modelo</span>
          <strong className="mono">
            {transparency.provider || "groq"} / {transparency.model || "n/a"}
          </strong>
        </div>
        <div>
          <span className="muted">Consumo de Tokens</span>
          <strong>
            {transparency.total_tokens || 0} (in: {transparency.prompt_tokens || 0} · out:{" "}
            {transparency.completion_tokens || 0})
          </strong>
        </div>
        <div>
          <span className="muted">Latência de Inferência</span>
          <strong>{Math.round(transparency.latency_ms || 0)} ms</strong>
        </div>
        <div>
          <span className="muted">Mascaramento LGPD</span>
          <strong>
            {maskedTotal
              ? `${counts.IP || 0} IP · ${counts.MAC || 0} MAC · ${counts.HOST || 0} Host`
              : "Sem PII/identificadores na entrada"}
          </strong>
        </div>
      </div>
      {scores.length > 0 && (
        <div className="rag-scores">
          <span className="muted">Relevância RAG (TF-IDF):</span>
          {scores.map(([id, score]) => (
            <span key={id} className="chip mono">
              {id}: {(score * 100).toFixed(0)}%
            </span>
          ))}
        </div>
      )}
    </details>
  );
}
