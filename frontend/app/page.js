"use client";

import { useEffect, useState } from "react";
import DiagnoseTab from "./components/DiagnoseTab";
import ChatTab from "./components/ChatTab";
import TriggersTab from "./components/TriggersTab";
import BiTab from "./components/BiTab";
import NotificationsModal from "./components/NotificationsModal";

const TABS = [
  { id: "diagnose", label: "Diagnóstico Cisco & PI III" },
  { id: "chat", label: "Chat Operacional" },
  { id: "triggers", label: "Triggers Cisco (Zabbix)" },
  { id: "bi", label: "Painel BI" },
];

export default function Home() {
  const [activeTab, setActiveTab] = useState("diagnose");
  const [chatSeed, setChatSeed] = useState(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [desktopEnabled, setDesktopEnabled] = useState(false);
  const [criticalCount, setCriticalCount] = useState(0);

  useEffect(() => {
    fetch("/api/bi?target=all&window_hours=24")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.kpis) setCriticalCount(data.kpis.critical_count || 0);
      })
      .catch(() => {});
  }, []);

  function investigateInChat(text, windowHours) {
    setChatSeed({ text, window: windowHours, ts: Date.now() });
    setActiveTab("chat");
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Pular para o conteúdo
      </a>
      <header className="topbar">
        <a className="brand" href="/" aria-label="WiseNet AI, início">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 8h22M5 24h22M10 8v16M22 8v16" stroke="currentColor" strokeWidth="2" />
            <circle cx="10" cy="8" r="4" fill="currentColor" />
            <circle cx="22" cy="24" r="4" fill="currentColor" />
          </svg>
          WiseNet AI
        </a>

        <div className="topbar-actions">
          <span className="environment">
            <i />
            Cisco IOS · Zabbix · PI III
          </span>
          <button
            type="button"
            className="notify-btn"
            onClick={() => setNotifyOpen(true)}
            aria-label="Abrir central de notificações"
          >
            Notificações
            {criticalCount > 0 && <span className="badge-count">{criticalCount}</span>}
          </button>
          {/* Ponto de extensão Bloco 2 (#7): Botão "Configurar LLM" (BYOK) */}
        </div>
      </header>

      <main id="main">
        <div className="page-heading">
          <div>
            <p className="breadcrumb">Observabilidade de Redes · Especialista Cisco IOS + Zabbix</p>
            <h1>Do alerta à causa provável.</h1>
            <p className="lead">
              Detecção híbrida (ML do PI III + IsolationForest), RAG Cisco IOS, gestão de triggers Zabbix em linguagem
              natural, Chat Operacional com Tool Calling e Painel BI.
            </p>
          </div>
          <span className="prototype">MVP C3</span>
        </div>

        <nav className="tabs" role="tablist" aria-label="Módulos do WiseNet AI">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={activeTab === tab.id}
              className={activeTab === tab.id ? "tab active" : "tab"}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div role="tabpanel">
          {activeTab === "diagnose" && <DiagnoseTab desktopEnabled={desktopEnabled} />}
          {activeTab === "chat" && <ChatTab initialQuery={chatSeed} desktopEnabled={desktopEnabled} />}
          {activeTab === "triggers" && <TriggersTab />}
          {activeTab === "bi" && <BiTab onInvestigateInChat={investigateInChat} />}
        </div>

        <footer>
          WiseNet AI — Projeto Integrador IV (FAESA 2026/2)
          <span>Diagnóstico consultivo · LGPD / Anonimização ativa · Comandos somente leitura</span>
        </footer>
      </main>

      <NotificationsModal
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        desktopEnabled={desktopEnabled}
        setDesktopEnabled={setDesktopEnabled}
      />
    </>
  );
}
