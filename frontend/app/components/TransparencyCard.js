"use client";

export default function TransparencyCard({ transparency }) {
  if (!transparency) return null;
  const counts = transparency.anonymized_counts || {};
  const maskedTotal = (counts.IP || 0) + (counts.MAC || 0) + (counts.HOST || 0);
  const scores = Object.entries(transparency.source_scores || {});

  return (
    <details className="transparency-box">
      <summary>
        <span>Transparência da IA e Privacidade</span>
        <small>
          {transparency.model || "modelo padrão"} · {transparency.total_tokens || 0} tokens ·{" "}
          {Math.round(transparency.latency_ms || 0)} ms
        </small>
      </summary>
      <div className="transparency-grid">
        <div>
          <span className="muted">Provedor / Modelo</span>
          <strong>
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
          <span className="muted">Latência</span>
          <strong>{Math.round(transparency.latency_ms || 0)} ms</strong>
        </div>
        <div>
          <span className="muted">Anonimização LGPD</span>
          <strong>
            {maskedTotal
              ? `${counts.IP || 0} IP · ${counts.MAC || 0} MAC · ${counts.HOST || 0} Host`
              : "Sem identificadores sensíveis na entrada"}
          </strong>
        </div>
      </div>
      {scores.length > 0 && (
        <div className="rag-scores">
          <span className="muted">Similaridade RAG (TF-IDF):</span>
          {scores.map(([id, score]) => (
            <span key={id} className="chip">
              {id}: {(score * 100).toFixed(0)}%
            </span>
          ))}
        </div>
      )}
    </details>
  );
}
