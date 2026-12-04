"use client";

import { useEffect, useState } from "react";
import DiagnoseTab from "./components/DiagnoseTab";
import UploadTab from "./components/UploadTab";
import ChatTab from "./components/ChatTab";
import TriggersTab from "./components/TriggersTab";
import BiTab from "./components/BiTab";
import LlmSettingsTab from "./components/LlmSettingsTab";
import NotificationsModal from "./components/NotificationsModal";
import { DataSourceSwitch } from "./components/ZabbixPanel";
import { BrandMark, Icon } from "./components/Icons";
import { readLlmConfig } from "./lib/llmHeaders";

const TABS = [
  { id: "diagnose", label: "Diagnóstico Cisco & PI III", desc: "Análise de cenários + ML PI III" },
  { id: "upload", label: "Analisar Meus Dados", desc: "CSV/JSON próprio e log de CLI" },
  { id: "chat", label: "Chat Operacional", desc: "Consulta por switch/IP e janela" },
  { id: "triggers", label: "Triggers Cisco (Zabbix)", desc: "Catálogo, IA e tradutor LLD" },
  { id: "bi", label: "Painel BI", desc: "Visão executiva e cross-filter" },
  { id: "llm", label: "IA & Tokens (API Key)", desc: "Credenciais BYOK e telemetria" },
];

export default function Home() {
  const [activeTab, setActiveTab] = useState("diagnose");
  const [chatSeed, setChatSeed] = useState(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [desktopEnabled, setDesktopEnabled] = useState(false);
  const [criticalCount, setCriticalCount] = useState(0);
  const [theme, setTheme] = useState("dark");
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
      const initialTheme = savedTheme === "light" || savedTheme === "dark" ? savedTheme : "dark";
      setTheme(initialTheme);
      document.documentElement.dataset.theme = initialTheme;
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

  const currentTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <>
      <a className="skip-link" href="#main">
        Pular para o conteúdo
      </a>

      {/* Menu lateral FIXO na esquerda (não movimenta ao rolar a tela) */}
      <aside className="left-sidebar" aria-label="Menu principal">
        <div className="sidebar-brand-row">
          <a className="brand" href="/" aria-label="WiseNet AI, início">
            <span className="brand-emblem">
              <BrandMark size={18} />
            </span>
            <span className="brand-meta">
              <span>WiseNet AI</span>
              <small>Network Intelligence</small>
            </span>
          </a>
          <span className="prototype">C3</span>
        </div>

        <div className="sidebar-env">
          <i />
          <span>Cisco IOS · Zabbix · PI III</span>
        </div>

        <div className="sidebar-group">
          <p className="sidebar-title">Módulos Operacionais</p>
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
                  <Icon name={tab.id} size={15} />
                </span>
                <span className="nav-text">
                  <strong>{tab.label}</strong>
                  <small>{tab.desc}</small>
                </span>
              </button>
            ))}
          </nav>
        </div>

        <div className="sidebar-group">
          <DataSourceSwitch />
        </div>

        <div className="sidebar-group sidebar-tools">
          <p className="sidebar-title">Console & Governança</p>
          <button
            type="button"
            className="sidebar-action"
            onClick={() => setNotifyOpen(true)}
            aria-label="Abrir central de notificações"
          >
            <span className="sidebar-action-label">
              <Icon name="bell" size={15} />
              <span>Notificações</span>
            </span>
            {criticalCount > 0 && <span className="badge-count">{criticalCount}</span>}
          </button>
          <button type="button" className="sidebar-action" onClick={() => setActiveTab("llm")}>
            <span className="sidebar-action-label">
              <Icon name="llm" size={15} />
              <span>API Key do Agente</span>
            </span>
            <span
              className={`dot-status ${llmReady ? "healthy" : "warning"}`}
              title={llmReady ? "Credencial ativa" : "Sem chave configurada"}
            />
          </button>
          <button
            type="button"
            className="sidebar-action"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
          >
            <span className="sidebar-action-label">
              <Icon name={theme === "light" ? "moon" : "sun"} size={15} />
              <span>{theme === "light" ? "Modo escuro" : "Modo claro"}</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Conteúdo principal com barra de contexto compacta + margem da sidebar fixa */}
      <div className="app-shell">
        <header className="workspace-bar">
          <div className="workspace-breadcrumb">
            <span className="crumb-root">WiseNet Console</span>
            <span className="crumb-sep">/</span>
            <strong>{currentTabMeta.label}</strong>
          </div>

          <div className="workspace-status-group">
            <button
              type="button"
              className="status-pill-btn hide-mobile"
              onClick={() => setActiveTab("bi")}
              title="Abrir visão geral do parque no Painel BI"
            >
              <span className={`dot-status ${criticalCount > 0 ? "critical" : "healthy"}`} />
              <span>{criticalCount > 0 ? `${criticalCount} switches críticos` : "Parque operacional"}</span>
            </button>

            <button
              type="button"
              className="status-pill-btn"
              onClick={() => setActiveTab("llm")}
              title="Gerenciar API Key e monitorar tokens"
            >
              <span className={`dot-status ${llmReady ? "healthy" : "warning"}`} />
              <span>{llmReady ? "IA conectada" : "Configurar API Key"}</span>
            </button>

            <button
              type="button"
              className="icon-only-btn"
              onClick={() => setNotifyOpen(true)}
              aria-label="Central de notificações"
              title="Central de notificações"
            >
              <Icon name="bell" size={15} />
              {criticalCount > 0 && <span className="mini-badge">{criticalCount}</span>}
            </button>

            <button
              type="button"
              className="icon-only-btn"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
              title={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
            >
              <Icon name={theme === "light" ? "moon" : "sun"} size={15} />
            </button>
          </div>
        </header>

        <main id="main" className="app-content">
          <div role="tabpanel">
            {activeTab === "diagnose" && <DiagnoseTab desktopEnabled={desktopEnabled} />}
            {activeTab === "upload" && <UploadTab />}
            {activeTab === "chat" && <ChatTab initialQuery={chatSeed} desktopEnabled={desktopEnabled} />}
            {activeTab === "triggers" && <TriggersTab />}
            {activeTab === "bi" && <BiTab onInvestigateInChat={investigateInChat} />}
            {activeTab === "llm" && <LlmSettingsTab />}
          </div>

          <footer className="app-footer">
            <span>WiseNet AI · Enterprise Network Observability (FAESA · Projeto Integrador IV · 2026/2)</span>
            <span>Diagnóstico consultivo · Anonimização LGPD ativa · CLI somente leitura</span>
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
              className="icon-only-btn"
              onClick={() => setToastAlert(null)}
              aria-label="Fechar alerta"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          <p className="alert-toast-title">{toastAlert.title}</p>
          <p className="alert-toast-body">{toastAlert.body}</p>
          <div className="alert-toast-meta">
            <span className="chip mono">
              {toastAlert.hostname} ({toastAlert.ip})
            </span>
            <span className="chip mono">Porta {toastAlert.port}</span>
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
              <span>Investigar no Chat IA</span>
              <Icon name="arrow-right" size={13} />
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
