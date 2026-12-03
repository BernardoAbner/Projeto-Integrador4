"use client";

import { useEffect, useState } from "react";
import DiagnoseTab from "./components/DiagnoseTab";
import ChatTab from "./components/ChatTab";
import TriggersTab from "./components/TriggersTab";
import BiTab from "./components/BiTab";
import LlmSettingsTab from "./components/LlmSettingsTab";
import NotificationsModal from "./components/NotificationsModal";
import { readLlmConfig } from "./lib/llmHeaders";

function NavIcon({ name }) {
  const props = {
    width: 17,
    height: 17,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
  };
  if (name === "diagnose") {
    return (
      <svg {...props}>
        <path d="M3 12h4l3-7 4 14 3-7h4" />
      </svg>
    );
  }
  if (name === "chat") {
    return (
      <svg {...props}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (name === "triggers") {
    return (
      <svg {...props}>
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    );
  }
  if (name === "bi") {
    return (
      <svg {...props}>
        <rect x="3" y="12" width="4" height="9" rx="1" />
        <rect x="10" y="7" width="4" height="14" rx="1" />
        <rect x="17" y="3" width="4" height="18" rx="1" />
      </svg>
    );
  }
  if (name === "llm") {
    return (
      <svg {...props}>
        <circle cx="8" cy="15" r="4" />
        <path d="M11 12l9-9" />
        <path d="M16 7l3 3" />
        <path d="M18 5l2 2" />
      </svg>
    );
  }
  if (name === "bell") {
    return (
      <svg {...props}>
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    );
  }
  if (name === "moon") {
    return (
      <svg {...props}>
        <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

const TABS = [
  { id: "diagnose", label: "Diagnóstico Cisco & PI III", desc: "Análise de cenários + ML PI III" },
  { id: "chat", label: "Chat Operacional", desc: "Consulta por switch/IP e janela" },
  { id: "triggers", label: "Triggers Cisco (Zabbix)", desc: "Catálogo, IA e tradutor LLD" },
  { id: "bi", label: "Painel BI", desc: "Visão geral e individual" },
  { id: "llm", label: "IA & Tokens (API Key)", desc: "Token do agente e consumo" },
];

export default function Home() {
  const [activeTab, setActiveTab] = useState("diagnose");
  const [chatSeed, setChatSeed] = useState(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [desktopEnabled, setDesktopEnabled] = useState(false);
  const [criticalCount, setCriticalCount] = useState(0);
  const [theme, setTheme] = useState("light");
  const [toastAlert, setToastAlert] = useState(null);
  const [llmReady, setLlmReady] = useState(false);

  useEffect(() => {
    function syncLlmStatus(serverConfigured = null) {
      const hasLocal = Boolean(readLlmConfig().apiKey?.trim());
      if (serverConfigured !== null) {
        setLlmReady(hasLocal || serverConfigured);
      } else if (hasLocal) {
        setLlmReady(true);
      }
    }
    try {
      const savedTheme = localStorage.getItem("wisenet_theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
        document.documentElement.dataset.theme = savedTheme;
      }
    } catch {
      // Ignora localStorage indisponível
    }
    fetch("/api/bi?target=all&window_hours=24")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.kpis) setCriticalCount(data.kpis.critical_count || 0);
      })
      .catch(() => {});
    fetch("/api/llm/providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => syncLlmStatus(Boolean(data?.server_default_configured)))
      .catch(() => syncLlmStatus(false));

    const onUpdate = () => {
      fetch("/api/llm/providers")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => syncLlmStatus(Boolean(data?.server_default_configured)))
        .catch(() => syncLlmStatus(false));
    };
    window.addEventListener("wisenet-llm-updated", onUpdate);
    return () => window.removeEventListener("wisenet-llm-updated", onUpdate);
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("wisenet_theme", next);
    } catch {
      // Ignora localStorage indisponível
    }
  }

  function showToast(alertObj) {
    setToastAlert(alertObj);
  }

  function investigateInChat(text, windowHours) {
    setChatSeed({ text, window: windowHours, ts: Date.now() });
    setActiveTab("chat");
    setToastAlert(null);
    setNotifyOpen(false);
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Pular para o conteúdo
      </a>

      {/* Menu lateral FIXO na esquerda (não movimenta ao rolar a tela) */}
      <aside className="left-sidebar" aria-label="Menu principal">
        <div className="sidebar-brand-row">
          <a className="brand" href="/" aria-label="WiseNet AI, início">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M5 8h22M5 24h22M10 8v16M22 8v16" stroke="currentColor" strokeWidth="2" />
              <circle cx="10" cy="8" r="4" fill="currentColor" />
              <circle cx="22" cy="24" r="4" fill="currentColor" />
            </svg>
            WiseNet AI
          </a>
          <span className="prototype">MVP C3</span>
        </div>

        <div className="sidebar-env">
          <i />
          Cisco IOS · Zabbix · PI III
        </div>

        <div className="sidebar-group">
          <p className="sidebar-title">Módulos</p>
          <nav className="sidebar-nav" role="tablist" aria-orientation="vertical">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={activeTab === tab.id}
                className={activeTab === tab.id ? "nav-item active" : "nav-item"}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="nav-icon">
                  <NavIcon name={tab.id} />
                </span>
                <span className="nav-text">
                  <strong>{tab.label}</strong>
                  <small>{tab.desc}</small>
                </span>
              </button>
            ))}
          </nav>
        </div>

        <div className="sidebar-group sidebar-tools">
          <p className="sidebar-title">Sistema</p>
          <button
            type="button"
            className="sidebar-action"
            onClick={() => setNotifyOpen(true)}
            aria-label="Abrir central de notificações"
          >
            <span className="sidebar-action-label">
              <NavIcon name="bell" />
              Notificações
            </span>
            {criticalCount > 0 && <span className="badge-count">{criticalCount}</span>}
          </button>
          <button type="button" className="sidebar-action" onClick={() => setActiveTab("llm")}>
            <span className="sidebar-action-label">
              <NavIcon name="llm" />
              API Key do Agente
            </span>
            <span
              className={`dot-status ${llmReady ? "healthy" : "warning"}`}
              title={llmReady ? "Ativa" : "Sem chave configurada"}
            />
          </button>
          <button
            type="button"
            className="sidebar-action"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
          >
            <span className="sidebar-action-label">
              <NavIcon name={theme === "light" ? "moon" : "sun"} />
              {theme === "light" ? "Modo escuro" : "Modo claro"}
            </span>
          </button>
        </div>
      </aside>

      {/* Conteúdo principal com margem à esquerda da sidebar fixa */}
      <div className="app-shell">
        <main id="main" className="app-content">
          <div className="page-heading">
            <div>
              <p className="breadcrumb">Observabilidade de Redes · Especialista Cisco IOS + Zabbix</p>
              <h1>Do alerta à causa provável.</h1>
              <p className="lead">
                Detecção híbrida (ML do PI III + IsolationForest), RAG Cisco IOS, gestão de triggers Zabbix em linguagem
                natural, Chat Operacional com Tool Calling e Painel BI.
              </p>
            </div>
          </div>

          <div role="tabpanel">
            {activeTab === "diagnose" && <DiagnoseTab desktopEnabled={desktopEnabled} />}
            {activeTab === "chat" && <ChatTab initialQuery={chatSeed} desktopEnabled={desktopEnabled} />}
            {activeTab === "triggers" && <TriggersTab />}
            {activeTab === "bi" && <BiTab onInvestigateInChat={investigateInChat} />}
            {activeTab === "llm" && <LlmSettingsTab />}
          </div>

          <footer>
            WiseNet AI — Projeto Integrador IV (FAESA 2026/2)
            <span>Diagnóstico consultivo · LGPD / Anonimização ativa · Comandos somente leitura</span>
          </footer>
        </main>
      </div>

      <NotificationsModal
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        desktopEnabled={desktopEnabled}
        setDesktopEnabled={setDesktopEnabled}
        onShowToast={showToast}
      />

      {toastAlert && (
        <aside className="alert-toast" role="alert" aria-live="assertive">
          <div className="alert-toast-head">
            <div className="pill-row">
              {toastAlert.isTest && <span className="pill sev-warning">TESTE · SIMULAÇÃO</span>}
              <span className="pill anomaly">CRÍTICO · NOC</span>
            </div>
            <button
              type="button"
              className="ghost small-btn"
              onClick={() => setToastAlert(null)}
              aria-label="Fechar alerta"
            >
              ✕
            </button>
          </div>
          <p className="alert-toast-title">{toastAlert.title}</p>
          <p className="alert-toast-body">{toastAlert.body}</p>
          <div className="alert-toast-meta">
            <span className="chip">
              {toastAlert.hostname} ({toastAlert.ip})
            </span>
            <span className="chip">Porta {toastAlert.port}</span>
            <span className="chip">{toastAlert.profile}</span>
          </div>
          <div className="action-row">
            <button
              type="button"
              className="primary small-btn"
              style={{ width: "auto" }}
              onClick={() =>
                investigateInChat(
                  `Quero ver a saúde do switch ${toastAlert.hostname} nas últimas 3 horas`,
                  3,
                )
              }
            >
              Investigar no Chat IA
            </button>
            <button
              type="button"
              className="small-btn"
              onClick={() => {
                setActiveTab("bi");
                setToastAlert(null);
                setNotifyOpen(false);
              }}
            >
              Abrir Painel BI
            </button>
          </div>
        </aside>
      )}
    </>
  );
}
