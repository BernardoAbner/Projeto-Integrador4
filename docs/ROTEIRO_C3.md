# Roteiro de Implementação e Rastreabilidade — Checkpoint C3 (Rede Clara)

Este documento foi criado para facilitar o acompanhamento e a auditoria da evolução do projeto **Rede Clara** (Projeto Integrador IV — FAESA 2026/2) entre o Protótipo C2 e o **MVP C3 (entrega 04/12/2026)**.

> **Como ler os commits deste repositório:** cada commit da C3 referencia explicitamente o código da etapa correspondente (ex.: `feat(c3): [C3-B1] ...`) e o prompt utilizado fica registrado em `docs/prompts/` (Seção 11 do Edital).

---

## Quadro Geral de Etapas (Bernardo & Samuel)

| ID | Bloco | Responsável | Etapa | Prompt | Status |
|---|---|---|---|---|---|
| [`C3-B1`](#c3-b1) | Bloco 1 | Bernardo | Base Técnica, `/health`, CORS, cache `verify_model`, `LLMConfig` e Backlog | [`2026-12-02-C3-ETAPA-1.md`](prompts/2026-12-02-C3-ETAPA-1.md) | Concluída |
| [`C3-B2`](#c3-b2) | Bloco 1 | Bernardo | Integração real do Modelo de ML do PI III (`model_rf.pkl`, 15 features SNMP) | [`2026-12-02-C3-ETAPA-2.md`](prompts/2026-12-02-C3-ETAPA-2.md) | Concluída |
| [`C3-B3`](#c3-b3) | Bloco 1 | Bernardo | Especialização Cisco IOS + Catálogo, Tradutor e CRUD de Triggers Zabbix | [`2026-12-02-C3-ETAPA-3.md`](prompts/2026-12-02-C3-ETAPA-3.md) | Concluída |
| [`C3-B4`](#c3-b4) | Bloco 1 | Bernardo | Parque Cisco Simulado (Dados Sujos) + Tool Calling (1 LLM) + Chat Operacional | [`2026-12-02-C3-ETAPA-4.md`](prompts/2026-12-02-C3-ETAPA-4.md) | Concluída |
| [`C3-B5`](#c3-b5) | Bloco 1 | Bernardo | Painel BI (Visão Geral + Individual por Hostname/IP) + Notificações + Frontend 4 Abas (WiseNet AI) | [`2026-12-02-C3-ETAPA-5.md`](prompts/2026-12-02-C3-ETAPA-5.md) | Concluída |
| [`C3-B6`](#c3-b6) | Bloco 1 | Bernardo | Configuração de Deploy em Nuvem + Documentação de Impacto/Governança + README C3 | [`2026-12-02-C3-ETAPA-6.md`](prompts/2026-12-02-C3-ETAPA-6.md) | Concluída |
| [`C3-S1`](#c3-s1) | Bloco 2 | Samuel | Regras Preventivas de Mau Contato (Flapping + Portas Críticas) + GitHub Actions CI + `smoke.mjs` | [`2026-12-04-C3-S1.md`](prompts/2026-12-04-C3-S1.md) | Concluída |
| [`C3-S2`](#c3-s2) | Bloco 2 | Samuel | Usabilidade Operacional (Copiar/Exportar/Histórico) + Upload CSV/JSON/Log + Eval C3 Ampliado | [`2026-12-04-C3-S2.md`](prompts/2026-12-04-C3-S2.md) | Concluída |
| [`C3-S3`](#c3-s3) | Bloco 1 (Antecipado) | Bernardo | LLM Mutável na Interface (BYOK com allowlist anti-SSRF) + Painel Gráfico de Uso de Tokens | [`2026-12-02-C3-ETAPA-5.md`](prompts/2026-12-02-C3-ETAPA-5.md) | Concluída |
| [`C3-S4`](#c3-s4) | Bloco 2 | Samuel | Conector Zabbix Real (API JSON-RPC + Webhook `POST /api/webhooks/zabbix`) | [`2026-12-04-C3-S4.md`](prompts/2026-12-04-C3-S4.md) | Concluída |
| [`C3-S5`](#c3-s5) | Bloco 2 | Samuel | Gravação e Publicação do Vídeo Final C3 no YouTube (MVP na URL pública) | — | Aguardando Deploy |

---

## Bloco 1 — Bernardo (Fundação, Core IA/ML, Triggers, Chat, BI e Deploy)

### <a id="c3-b1"></a>`[C3-B1]` Base Técnica & Higiene (`TIER 0` parte 1)
- **Escopo:** `.gitignore`, `.env.example`, `docs/BACKLOG.md`, rota `GET /health`, `CORSMiddleware` configurável via `CORS_ORIGINS`, cache com TTL em `verify_model()` (evitando duas chamadas HTTP por diagnóstico no Groq free tier) e dataclass `LLMConfig` opcional (ponto de extensão para `#7`).
- **Validação:** 66 testes `pytest` passando offline (61 originais da C2 + 5 novos em `test_health_and_config.py`).

### <a id="c3-b2"></a>`[C3-B2]` Integração Real do Modelo de ML do PI III (`TIER 1 — #1`)
- **Escopo:** incorporar o Random Forest treinado no PI III (`model_rf.pkl`, `standard_scaler.pkl`, `label_encoder.pkl` — 15 features SNMP RMON/IF-MIB, 8 classes) compatível com o `scikit-learn` do backend; ativar `source: "pi3"` para telemetria com 15 features mantendo `IsolationForest` (`source: "fallback"`) para métricas simplificadas; expor hook `evaluate_custom_rules(...)` para o Bloco 2 (`#4`); adicionar cenários baseados em amostras reais do PI III.
- **Validação:** testes unitários e de API provando `source: "pi3"`, classes previstas e fallback íntegro.

### <a id="c3-b3"></a>`[C3-B3]` Especialista Cisco IOS + Catálogo, Tradutor e CRUD de Triggers Zabbix (`TIER 1 — #2`)
- **Escopo:** aprofundar a base RAG em `backend/data/manuais/` para switches Cisco IOS/Catalyst; adicionar comandos CLI Cisco read-only (`show ...`) sob allowlist segura (mantendo PowerShell opcional para host Windows); incluir metadados de Transparência da IA (tokens, latência, identificadores anonimizados, scores RAG); criar catálogo real das triggers do template oficial *Cisco IOS by SNMP* do Zabbix (`triggers_cisco_zabbix.json`), **Tradutor de Trigger → Português** (`POST /api/triggers/translate`) e CRUD em linguagem natural (`POST /api/triggers/propose`, `GET/POST/PATCH/DELETE /api/triggers`) com prévia e confirmação humana obrigatória (*human-in-the-loop*).
- **Validação:** testes offline cobrindo RAG Cisco, allowlist CLI, tradução de expressões Zabbix e confirmação humana no CRUD.

### <a id="c3-b4"></a>`[C3-B4]` Parque Cisco Simulado (Dados Sujos) + Tool Calling + Chat Operacional (`TIER 1 — #3`)
- **Escopo:** gerador reprodutível (`numpy`, semente fixa) de parque Cisco simulado (vários switches Catalyst, 48h, portas comuns e críticas, dados sujos reais: `null`, counter resets, picos benignos e flapping silencioso); interface `TelemetryProvider` + `SandboxTelemetryProvider` (ponto de extensão para `#8`); workers determinísticos Python de coleta (`3h` detalhado / `24h-48h` agregado) e consolidação; **Chat Operacional** (`POST /api/chat`) usando **1 única LLM com Tool Calling** e anonimização ponta a ponta para consultas por hostname ou IP e janela de tempo.
- **Validação:** testes offline de resiliência a dados sujos, execução de tools, anonimização de hostname/IP e contrato de resposta.

### <a id="c3-b5"></a>`[C3-B5]` Painel BI 2 Visões + Frontend Modularizado em 4 Abas (`TIER 1 — #5`)
- **Escopo:** endpoint `GET /api/bi?target=<all|hostname|ip>&window=<3h|24h|48h>`; refatoração do frontend Next.js em 4 abas responsivas (**Diagnóstico**, **Chat Operacional**, **Triggers Cisco** e **Painel BI** com alternância Visão Geral ↔ Visão Individual por Hostname/IP); componente de **Transparência da IA**; selo atualizado para `"MVP C3"` e espaços prontos para encaixe das entregas do Bloco 2 (`#6` e `#7`).
- **Validação:** testes de API do BI (`test_bi.py`) e build de produção do Next.js (`npm run build`) aprovado sem erros.

### <a id="c3-b6"></a>`[C3-B6]` Deploy em Nuvem + Impacto/Governança + README C3 (`TIER 0` parte 2)
- **Escopo:** arquivos de deploy (`Dockerfile` / `render.yaml`), criação de `docs/IMPACTO_E_GOVERNANCA.md` (os 3 indicadores do Relatório C1 + pilares LGPD, segurança, ética/viés e custo/tokens), atualização do `README.md` com URL pública e instruções Windows/Linux, e revisão completa da suíte de testes e prompts.
- **Validação:** `pytest` 100% verde, `npm run build` verde e checklist de deploy pronto.

---

## Bloco 2 — Samuel (Regras/CI, Usabilidade/Upload/Eval, BYOK, Zabbix Real e Vídeo C3)

### <a id="c3-s1"></a>`[C3-S1]` Regras Preventivas de Mau Contato + GitHub Actions CI + `smoke.mjs` (`TIER 1 — #4`)
- **Escopo:** regra determinística configurável (`GET/PUT /api/rules`) para detectar *flapping* repetitivo (`up → down → up`) indicando mau contato físico antes de erros críticos + prioridade máxima para portas críticas; workflow `.github/workflows/ci.yml` (`pytest` + `npm run build`); correção de `frontend/tests/smoke.mjs` para Windows (`os.tmpdir()`).

### <a id="c3-s2"></a>`[C3-S2]` Usabilidade Operacional + Upload de Dados Próprios + Eval C3 Ampliado (`TIER 1 — #6`)
- **Escopo:** copiar comandos/script, exportar relatório de chamado (Markdown/PDF), histórico local (`localStorage`), aba "Analisar Meus Dados" (`POST /api/diagnose/upload` com CSV/JSON de 6 e 15 colunas + colar log) e ampliação do eval (`evals/resultados-c3.md`, ~22–25 casos) atualizando as métricas finais em `docs/IMPACTO_E_GOVERNANCA.md`.

### <a id="c3-s3"></a>`[C3-S3]` LLM Mutável na Interface — BYOK (`TIER 2 — #7`)
- **Escopo:** seletor de provedor/modelo e token próprio na UI (`sessionStorage` + headers `X-LLM-*`, nunca armazenado no servidor nem em logs), com allowlist de provedores no backend contra SSRF e botão para restaurar o Groq gratuito padrão.

### <a id="c3-s4"></a>`[C3-S4]` Conector Zabbix Real — API JSON-RPC + Webhook (`TIER 2 — #8`)
- **Escopo:** `ZabbixTelemetryProvider` em `backend/app/zabbix.py` (`host.get`, `item.get`, `trend.get`, `history.get`, `event.get`, `problem.get`, `trigger.get`) + endpoint `POST /api/webhooks/zabbix` + alternância Sandbox ↔ Zabbix Real + testes offline com `httpx.MockTransport`.

### <a id="c3-s5"></a>`[C3-S5]` Vídeo Final da C3 no YouTube (`TIER 0`)
- **Escopo:** gravação e publicação do vídeo demonstrando o MVP completo em execução na URL pública de deploy e atualização do link no `README.md`.

---

## Fora do Escopo da C3 (Preservado no Backlog Pós-C3)

- **`#9`** Diagnóstico Multimodal por imagem/print.
- **`#10`** Coletor SNMP direto (SNMPv2c/v3) em rede local.
- **`#11`** Integração Grafana + Prometheus + PostgreSQL + Filas assíncronas.
- **`#12`** LLM On-Premise (`Ollama`/`vLLM`) + Autenticação/RBAC multi-usuário.
