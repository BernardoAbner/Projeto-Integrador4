# WiseNet AI — Enterprise Network Observability (Cisco IOS + Zabbix + ML PI III)

Plataforma corporativa de observabilidade e diagnóstico assistido por IA para redes baseadas em **switches Cisco IOS** e **Zabbix**, desenvolvida no **Projeto Integrador IV (FAESA 2026/2)** (evolução do protótipo *Rede Clara* da C2 para o **MVP C3**).

---

## Links da Entrega C3

- **Aplicação Online (Deploy Gratuito — Render):** `https://wisenet-ai-frontend.onrender.com` *(atualizar com a URL final após ativar o Blueprint no Render)*
- **Vídeo Demonstrativo C3 (YouTube):** *(a preencher após gravação na etapa `[C3-S5]`)*
- **Vídeo Demonstrativo C2 (Histórico):** https://youtu.be/MBd1TQfDwa4

---

## Documentação e Rastreabilidade Acadêmica

- **Roteiro de Entregas e Commits C3:** [`docs/ROTEIRO_C3.md`](docs/ROTEIRO_C3.md)
- **Impacto na Comunidade e Governança de IA Responsável (Seção 7):** [`docs/IMPACTO_E_GOVERNANCA.md`](docs/IMPACTO_E_GOVERNANCA.md)
- **Plano Técnico e Divisão de Tarefas C3:** [`docs/Plano_Divisao_C3_Rede_Clara.md`](docs/Plano_Divisao_C3_Rede_Clara.md) ([`.docx`](docs/Plano_Divisao_C3_Rede_Clara.docx))
- **Backlog e Roadmap:** [`docs/BACKLOG.md`](docs/BACKLOG.md)
- **PRD e Contrato da API:** [`docs/PRD.md`](docs/PRD.md)
- **Relatório C1:** [`docs/Relatorio_C1_Projeto_Integrador.pdf`](docs/Relatorio_C1_Projeto_Integrador.pdf)
- **Validação e Eval:** [`docs/VALIDACAO.md`](docs/VALIDACAO.md) · [`evals/resultados.md`](evals/resultados.md)
- **Registro de Prompts de IA (Seção 11 do Edital):** [`docs/prompts/`](docs/prompts/)

---

## Módulos do MVP C3

1. **Diagnóstico Cisco & PI III (`POST /api/diagnose/cisco`, `POST /api/diagnose/snmp`):**
   - Classificação real com o **Random Forest do PI III** (`backend/models/pi3/model_rf.pkl`, 15 features SNMP RMON/IF-MIB, **99,99% de acurácia**) + fallback `IsolationForest` para séries simplificadas.
   - RAG local sobre manuais Cisco IOS/Zabbix, comandos CLI Cisco read-only sob allowlist (`show ...`) copiáveis em 1 clique e cartão de **Auditoria de IA & LGPD**.
2. **Chat Operacional com Tool Calling (`POST /api/chat`):**
   - Arquitetura econômica de **1 LLM com Tool Calling** + workers determinísticos em Python sobre parque simulado de 12 switches Cisco com dados sujos (`null`, *counter resets*, picos benignos, portas críticas) e anonimização ponta a ponta.
3. **Triggers Cisco Zabbix (`GET/POST/PATCH/DELETE /api/triggers`, `/propose`, `/confirm`, `/translate`):**
   - Catálogo oficial *Cisco IOS by SNMP* (12 triggers + LLD), criação/silenciamento em linguagem natural com inferência automática de *Trigger Normal* vs. *Discovery Prototype (LLD)* e aprovação humana obrigatória (*human-in-the-loop*), além de **Tradutor Estrutural Zabbix → Português**.
4. **Painel BI Interativo com Cross-Filtering (`GET /api/bi`):**
   - Alternância **Visão Geral do Parque ↔ Visão Individual por Hostname/IP**, 6 KPIs executivos, ranking visual de saúde, donut clicável e 4 gráficos de anomalias com *cross-filtering* estilo Power BI/Grafana, curvas de tráfego e saúde de hardware (CPU, Memória, Temperatura).
5. **IA & Tokens (BYOK) + Central de Notificações (`POST /api/llm/test`, `GET/DELETE /api/llm/usage`, `POST /api/notifications/send`):**
   - Troca de provedor/chave diretamente na interface (`sessionStorage`, allowlist anti-SSRF para **GroqCloud, OpenAI, OpenRouter e Google Gemini**), **descoberta dinâmica de modelos direto da API** com ranking recomendado para JSON + Tool Calling, gráficos em tempo real de consumo de tokens/orçamento e alertas nativos no desktop + Telegram, Discord, Slack e Teams.

---

## Arquitetura Geral

```text
Next.js 16 (UI Corporativa Dark/Light + Proxy /api/*)
        │
        ▼
FastAPI (backend/app/main.py)
  ├── ML Híbrido: Random Forest PI III (15 features SNMP) + Fallback IsolationForest
  ├── Telemetria: TelemetryProvider (Sandbox 12 switches c/ dados sujos -> pronto p/ Zabbix Real)
  ├── RAG Local: TF-IDF sobre manuais Cisco IOS / ENVMON / Zabbix + validação estrita de citações
  ├── Segurança: Anonymizer (IP/MAC/Host) + Allowlist CLI Read-Only + Anti-SSRF + Human-in-the-Loop
  └── Multi-LLM OpenAI-compatible (BYOK): GroqCloud · Google Gemini · OpenAI · OpenRouter
```

---

## Executar Localmente

Pré-requisitos: **Python 3.11+** (recomendado 3.13) e **Node.js 20.9+ / npm**.

### Windows (PowerShell)

**Terminal 1 — Backend (FastAPI na porta `8000`):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend (Next.js na porta `3000`):**

```powershell
cd frontend
npm ci
npm run dev
```

Acesse **`http://localhost:3000`** (documentação Swagger da API em `http://127.0.0.1:8000/docs`).

> **Configurar a IA:** você pode cadastrar sua API Key (GroqCloud gratuito, Google AI Studio/Gemini, OpenAI ou OpenRouter) diretamente na aba **IA & Tokens (API Key)** da interface, ou definir `GROQ_API_KEY` em um arquivo `.env` na raiz (veja `.env.example`).

### Linux / macOS

```sh
cp .env.example .env
# Opcional: preencha GROQ_API_KEY em .env (ou configure pela aba IA & Tokens)
bash scripts/dev.sh
```

---

## Deploy Gratuito na Nuvem (Render Blueprint)

O repositório inclui [`backend/Dockerfile`](backend/Dockerfile) e [`render.yaml`](render.yaml) configurados para **Render Free Tier** (Backend Docker + Frontend Node.js), permitindo deploy automático a cada push na branch `main` por qualquer colaborador do repositório:

1. Acesse [dashboard.render.com](https://dashboard.render.com) → **New** → **Blueprint**.
2. Conecte este repositório GitHub (`Projeto-Integrador4`).
3. O Render lerá `render.yaml` e criará automaticamente:
   - **`wisenet-ai-backend`** (FastAPI em Docker com `GET /health`).
   - **`wisenet-ai-frontend`** (Next.js conectado automaticamente ao backend via `BACKEND_URL`).
4. *(Opcional)* Nas variáveis de ambiente do `wisenet-ai-backend`, informe `GROQ_API_KEY` caso queira deixar uma chave padrão ativa no servidor (além do suporte BYOK na interface).

---

## Testes Automatizados e Build

```powershell
# Backend (95 testes offline — não exigem chave de API nem internet)
cd backend
.\.venv\Scripts\python.exe -m pytest -q

# Frontend (build de produção)
cd ..\frontend
npm run build
```

Para executar a avaliação real com chamadas ao LLM (`evals/run.py`):

```sh
PYTHONPATH=backend python evals/run.py
```

---

## Limites Conhecidos e Evolução (Bloco 2)

- O diagnóstico é estritamente **consultivo** e somente leitura; nenhum comando é executado automaticamente em switches.
- As métricas do parque de 12 switches vêm do `SandboxTelemetryProvider` determinístico; o conector **Zabbix JSON-RPC Real** (`#8`), **regras customizadas + CI** (`#4`) e **upload CSV/JSON/log + Eval C3 ampliado** (`#6`) compõem o Bloco 2 do roteiro ([`docs/ROTEIRO_C3.md`](docs/ROTEIRO_C3.md)).
