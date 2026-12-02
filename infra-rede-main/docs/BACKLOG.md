# Backlog e Roadmap — Rede Clara (Projeto Integrador IV)

Backlog consolidado para o **Checkpoint C3 (04/12/2026)** e evolução pós-entrega.
Divisão de execução acordada: **Bloco 1 (Bernardo)** → push na `main` → **Bloco 2 (Samuel)**.

---

## Tier 0 — Obrigatórios da C3

- [ ] **0.1 Infraestrutura & Higiene (Bernardo):** `GET /health`, cache de `verify_model()`, CORS configurável, `.env.example`, `.gitignore`, `Dockerfile`/`render.yaml`, selo `MVP C3` e `README.md` atualizado.
- [ ] **0.2 Impacto e IA Responsável (Bernardo — base / Samuel — números finais do Eval C3):** `docs/IMPACTO_E_GOVERNANCA.md` com os 3 indicadores do Relatório C1 + pilares LGPD, segurança, ética/viés e custo/tokens.
- [ ] **0.3 Governança Acadêmica (Ambos):** commits individuais no GitHub, prompts registrados em `docs/prompts/` e professor como colaborador.
- [ ] **0.4 Vídeo Final C3 (Samuel):** gravação e publicação no YouTube demonstrando o MVP na URL pública.

---

## Tier 1 — Alto Retorno (Escopo C3)

- [ ] **#1 Modelo de ML do PI III (Bernardo):** integrar `model_rf.pkl` + `standard_scaler.pkl` + `label_encoder.pkl` (15 features SNMP RMON/IF-MIB, 8 classes) ativando `source: "pi3"` com fallback automático para `IsolationForest`.
- [ ] **#2 Especialista Cisco IOS + Triggers Zabbix (Bernardo):** expandir RAG para Cisco IOS/Catalyst, comandos CLI read-only (`show ...`), catálogo oficial de triggers Cisco do Zabbix, **Tradutor de Trigger → Português** e CRUD de triggers em linguagem natural com prévia e confirmação humana.
- [ ] **#3 Parque Cisco Sujo + Tool Calling + Chat Operacional (Bernardo):** gerador reprodutível de parque Cisco (vários switches, 48h, portas críticas e dados sujos: `null`, resets de contador, ruído), `TelemetryProvider` (Sandbox) e Chat Operacional (1 LLM com Tool Calling + workers determinísticos Python) consultando saúde por hostname/IP e janela (`3h`/`24h`/`48h`).
- [ ] **#4 Regras Preventivas + GitHub Actions CI (Samuel):** detecção preventiva de mau contato físico por *flapping* repetitivo (`up/down`) antes de gerar erros + prioridade máxima para portas críticas + `.github/workflows/ci.yml` (`pytest` + `npm run build`) + ajuste de `smoke.mjs` para Windows.
- [ ] **#5 Painel BI 2 Visões + Transparência de IA (Bernardo):** BI com Visão Geral do parque ↔ Visão Individual buscando por Hostname ou IP + período (`3h`/`24h`/`48h`) + painel de transparência (tokens, latência, anonimização, scores RAG).
- [ ] **#6 Usabilidade Operacional + Upload Próprio + Eval C3 (Samuel):** copiar comandos/script, exportar relatório de chamado (Markdown/PDF), histórico local (`localStorage`), aba "Analisar Meus Dados" (upload CSV/JSON de 6 e 15 colunas + colar log) e Eval C3 ampliado (~22–25 casos).

---

## Tier 2 — Diferenciais C3 (Bloco 2)

- [ ] **#7 LLM Mutável na Interface — BYOK (Samuel):** seletor de provedor/modelo e token próprio via `sessionStorage`/headers HTTP, allowlist contra SSRF e botão restaurar padrão Groq gratuito.
- [ ] **#8 Conector Zabbix Real (Samuel):** `ZabbixTelemetryProvider` (API JSON-RPC: `host.get`, `item.get`, `trend.get`, `history.get`, `event.get`, `problem.get`, `trigger.get`) + `POST /api/webhooks/zabbix` + alternância Sandbox ↔ Zabbix Real.

---

## Tier 3 — Backlog Pós-C3 (Fora da Entrega 04/12/2026)

- [ ] **#9 Diagnóstico Multimodal:** upload de print/screenshot de gráficos ou erros de console.
- [ ] **#10 Coletor SNMP Direto:** polling SNMPv2c/v3 em rede local para PMEs sem Zabbix.
- [ ] **#11 Integração Grafana + Prometheus + PostgreSQL + Filas:** endpoint `/metrics`, persistência histórica e filas assíncronas (Redis/Celery) para tempestades de alertas.
- [ ] **#12 LLM On-Premise + Autenticação/RBAC:** suporte corporativo a `Ollama`/`vLLM` em produção privada e controle de acesso multi-usuário.
