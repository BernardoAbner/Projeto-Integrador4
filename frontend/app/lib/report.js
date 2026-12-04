"use client";

// Relatório de chamado (GLPI / Jira / ServiceDesk) e histórico local (C3-S2).

const HISTORY_KEY = "wisenet_diag_history";
const HISTORY_LIMIT = 10;

const SOURCE_LABEL = {
  pi3: "Modelo supervisionado PI III (Random Forest)",
  fallback: "Fallback não supervisionado (Isolation Forest)",
};

export function commandsText(result) {
  const parts = [];
  if (result?.cisco_commands?.length) {
    parts.push("! Cisco IOS — somente leitura. Revise antes de executar.");
    parts.push(...result.cisco_commands);
  }
  if (result?.diagnosis?.powershell) {
    if (parts.length) parts.push("");
    parts.push("# PowerShell (host Windows) — revise antes de executar.");
    parts.push(result.diagnosis.powershell);
  }
  return parts.join("\n");
}

export function buildTicketMarkdown(result, { title = "Diagnóstico WiseNet AI", origin = "" } = {}) {
  const now = new Date().toLocaleString("pt-BR");
  const d = result?.diagnosis;
  const lines = [
    `# ${title}`,
    "",
    `- **Data/hora:** ${now}`,
    origin ? `- **Origem dos dados:** ${origin}` : null,
    `- **Anomalia detectada:** ${result?.anomaly?.detected ? "Sim" : "Não"}`,
    `- **Motor de detecção:** ${SOURCE_LABEL[result?.anomaly?.source] || result?.anomaly?.source || "—"}`,
    `- **Score de anomalia:** ${result?.anomaly?.score ?? "—"}`,
    result?.ml_details?.predicted_class ? `- **Classe ML PI III:** ${result.ml_details.predicted_class}` : null,
    "",
  ].filter((line) => line !== null);

  const alerts = result?.ml_details?.rule_alerts || [];
  if (alerts.length) {
    lines.push("## Alertas preventivos", "");
    alerts.forEach((a) => lines.push(`- **${a.severity.toUpperCase()}** (${a.rule_id}): ${a.message}`));
    lines.push("");
  }

  if (!d) {
    lines.push("## Resultado", "", "Nenhuma anomalia detectada na janela analisada. A IA não foi consultada.", "");
  } else if (d.refused) {
    lines.push("## Resultado", "", "Base documental insuficiente para uma conclusão segura.", "", d.summary, "");
  } else {
    lines.push("## Resumo", "", d.summary, "", "## Causa provável", "", d.probable_cause, "");
    if (d.steps?.length) {
      lines.push("## Plano de ação", "");
      d.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
      lines.push("");
    }
    const cmds = commandsText(result);
    if (cmds) lines.push("## Comandos de verificação (revisão humana obrigatória)", "", "```", cmds, "```", "");
    if (d.sources?.length) {
      lines.push("## Fontes técnicas (RAG local)", "");
      d.sources.forEach((s) => lines.push(`- ${s.doc} — ${s.section} (ref: ${s.id})`));
      lines.push("");
    }
  }

  const t = result?.transparency;
  if (t) {
    const c = t.anonymized_counts || {};
    lines.push(
      "## Transparência da IA",
      "",
      `- Modelo: ${t.model || "—"} · Tokens: ${t.total_tokens || 0} · Latência: ${Math.round(t.latency_ms || 0)} ms`,
      `- Identificadores anonimizados antes da LLM: IP ${c.IP || 0} · MAC ${c.MAC || 0} · Host ${c.HOST || 0}`,
      "",
    );
  }
  lines.push("---", "_Diagnóstico consultivo gerado pelo WiseNet AI. Valide antes de intervir no equipamento._", "");
  return lines.join("\n");
}

export function downloadText(filename, text, mime = "text/markdown") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback para navegadores sem Clipboard API (ex.: http sem TLS).
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function readHistory() {
  if (typeof window === "undefined") return [];
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveToHistory(result, { title, origin }) {
  if (typeof window === "undefined") return;
  try {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: new Date().toISOString(),
      title,
      origin,
      detected: Boolean(result?.anomaly?.detected),
      summary: result?.diagnosis?.summary || "Nenhuma anomalia detectada.",
      // Só o relatório em Markdown fica salvo (sem série bruta de telemetria nem chaves de API).
      markdown: buildTicketMarkdown(result, { title, origin }),
    };
    const next = [entry, ...readHistory()].slice(0, HISTORY_LIMIT);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("wisenet-history-updated"));
  } catch {
    // localStorage indisponível ou cheio: histórico é só conveniência.
  }
}

export function clearHistory() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(HISTORY_KEY);
    window.dispatchEvent(new Event("wisenet-history-updated"));
  } catch {
    // Ignora
  }
}
