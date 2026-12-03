"use client";

import { useState } from "react";
import { Icon } from "./Icons";

export default function CodeTerminal({ title = "Cisco IOS CLI · Read-Only", badge, code = "", ariaLabel }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard indisponível
    }
  }

  return (
    <div className="terminal-card">
      <div className="terminal-head">
        <span className="terminal-title">
          <Icon name="terminal" size={14} />
          <span>{title}</span>
        </span>
        <div className="terminal-actions">
          {badge && <span className="terminal-badge">{badge}</span>}
          <button type="button" className="terminal-copy-btn" onClick={handleCopy} title="Copiar comandos">
            <Icon name={copied ? "check" : "copy"} size={13} />
            <span>{copied ? "Copiado" : "Copiar"}</span>
          </button>
        </div>
      </div>
      <pre tabIndex={0} aria-label={ariaLabel || title}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
