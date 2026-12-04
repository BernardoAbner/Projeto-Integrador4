"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";
import {
  buildTicketMarkdown,
  clearHistory,
  commandsText,
  copyText,
  downloadText,
  readHistory,
} from "../lib/report";

function stamp() {
  return new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
}

/** Barra de ações do laudo: copiar comandos, exportar chamado (Markdown/PDF). */
export default function DiagnosisActions({ result, title, origin }) {
  const [feedback, setFeedback] = useState("");
  const [mounted, setMounted] = useState(false);
  const commands = commandsText(result);

  useEffect(() => setMounted(true), []);
  const markdown = buildTicketMarkdown(result, { title, origin });

  function flash(message) {
    setFeedback(message);
    setTimeout(() => setFeedback(""), 2200);
  }

  async function handleCopyCommands() {
    flash((await copyText(commands)) ? "Copiado! Revise cada comando antes de executar." : "Não foi possível copiar.");
  }

  async function handleCopyTicket() {
    flash((await copyText(markdown)) ? "Copiado! Cole no GLPI, Jira ou ServiceDesk." : "Não foi possível copiar.");
  }

  return (
    <section className="diagnosis-actions" aria-label="Ações do laudo">
      <div className="action-row">
        <button type="button" className="small-btn" onClick={handleCopyCommands} disabled={!commands}>
          <Icon name="copy" size={13} />
          <span>Copiar comandos/script</span>
        </button>
        <button type="button" className="small-btn" onClick={handleCopyTicket}>
          <Icon name="file" size={13} />
          <span>Copiar chamado (Markdown)</span>
        </button>
        <button
          type="button"
          className="small-btn"
          onClick={() => downloadText(`chamado-wisenet-${stamp()}.md`, markdown)}
        >
          <Icon name="download" size={13} />
          <span>Baixar .md</span>
        </button>
        <button type="button" className="small-btn" onClick={() => window.print()}>
          <Icon name="printer" size={13} />
          <span>Imprimir / PDF</span>
        </button>
      </div>
      <p className="muted action-hint" role="status" aria-live="polite">
        {feedback || "Comandos são sugestões somente leitura: revise antes de executar em produção."}
      </p>
      {/* Versão limpa usada apenas na impressão (window.print → Salvar como PDF), montada no <body>. */}
      {mounted &&
        createPortal(
          <div className="print-report" aria-hidden="true">
            <pre>{markdown}</pre>
          </div>,
          document.body,
        )}
    </section>
  );
}

/** Painel de histórico local (localStorage) com os últimos diagnósticos da sessão. */
export function HistoryPanel() {
  const [items, setItems] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const load = () => setItems(readHistory());
    load();
    window.addEventListener("wisenet-history-updated", load);
    return () => window.removeEventListener("wisenet-history-updated", load);
  }, []);

  async function copyEntry(entry) {
    setFeedback((await copyText(entry.markdown)) ? "Relatório copiado!" : "Não foi possível copiar.");
    setTimeout(() => setFeedback(""), 2000);
  }

  return (
    <details className="history-panel">
      <summary>
        <Icon name="history" size={14} />
        <span>Histórico local ({items.length})</span>
      </summary>
      {items.length === 0 ? (
        <p className="muted">Os últimos diagnósticos desta máquina aparecem aqui (guardados só no seu navegador).</p>
      ) : (
        <>
          <ul className="history-list">
            {items.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="history-item"
                  aria-expanded={openId === entry.id}
                  onClick={() => setOpenId(openId === entry.id ? null : entry.id)}
                >
                  <span className={`dot-status ${entry.detected ? "critical" : "healthy"}`} />
                  <span className="history-text">
                    <strong>{entry.title}</strong>
                    <small>
                      {new Date(entry.ts).toLocaleString("pt-BR")} · {entry.origin}
                    </small>
                  </span>
                </button>
                {openId === entry.id && (
                  <div className="history-detail">
                    <p>{entry.summary}</p>
                    <div className="action-row">
                      <button type="button" className="small-btn" onClick={() => copyEntry(entry)}>
                        <Icon name="copy" size={13} />
                        <span>Copiar chamado</span>
                      </button>
                      <button
                        type="button"
                        className="small-btn"
                        onClick={() => downloadText(`chamado-wisenet-${entry.id}.md`, entry.markdown)}
                      >
                        <Icon name="download" size={13} />
                        <span>Baixar .md</span>
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="action-row">
            <button type="button" className="small-btn" onClick={clearHistory}>
              Limpar histórico
            </button>
            {feedback && <span className="muted">{feedback}</span>}
          </div>
        </>
      )}
    </details>
  );
}
