# WiseNet AI — Enterprise Network Observability (Cisco IOS + Zabbix + ML PI III)

Plataforma corporativa de observabilidade e diagnóstico assistido por IA para redes baseadas em **switches Cisco IOS** e **Zabbix**, desenvolvida no **Projeto Integrador IV (FAESA 2026/2)** (evolução do protótipo *Rede Clara* da C2 para o **MVP C3**).

---

## Links da Entrega C3

- **Aplicação Online (Deploy Gratuito — Render):** `https://wisenet-ai-frontend.onrender.com` *(atualizar caso o Render gere outro subdomínio)*
- **Vídeo Demonstrativo C3 (YouTube):** *(a preencher após gravação na etapa `[C3-S5]`)*
- **Vídeo Demonstrativo C2 (Histórico):** https://youtu.be/MBd1TQfDwa4

---

## Configuração da API de IA (Feita Diretamente na Interface Web)

> **Não é necessário editar código nem criar arquivo `.env` para testar a aplicação!**  
> A chave de API do provedor de IA (BYOK — *Bring Your Own Key*) é configurada **diretamente pela interface web**, na aba **`IA & Tokens (API Key)`** do menu lateral esquerdo.

### Passo a passo rápido na interface web
1. Acesse a aplicação (no link público do Render ou em `http://localhost:3000`).
2. No menu lateral esquerdo, clique em **`IA & Tokens (API Key)`** (ou no botão **`Configurar API Key`** na barra superior).
3. Escolha um dos provedores oficiais suportados pela allowlist anti-SSRF:
   - **GroqCloud** *(plano gratuito disponível)*
   - **Google Gemini / Google AI Studio** *(plano gratuito disponível)*
   - **OpenAI**
   - **OpenRouter** *(possui modelos `:free`)*
4. Cole sua **API Key** no campo **Token / API Key do Agente** e clique em **`Ativar token na sessão`**.
5. O WiseNet AI consulta automaticamente a API oficial do provedor escolhido, **carrega os modelos reais disponíveis para a sua chave** e destaca no topo os **modelos recomendados** para JSON estruturado + Tool Calling.
6. Pronto! Todos os módulos (**Diagnóstico**, **Chat Operacional** e **Triggers Cisco**) passam a usar imediatamente a credencial configurada, e os gráficos da própria aba **`IA & Tokens`** passam a exibir o consumo real de tokens (entrada/saída), latência e uso do orçamento diário.

> **Privacidade e Segurança da Chave:** sua API Key fica armazenada **exclusivamente no `sessionStorage` do navegador** (é apagada ao fechar a aba), nunca é salva em banco de dados, disco ou logs do backend, e só é enviada para domínios HTTPS oficiais da allowlist.  
> *(Opcional)* Para uso local ou servidor com chave fixa, também é possível configurar `GROQ_API_KEY` via `.env` (modelo em `.env.example`).

---

## Como Utilizar o WiseNet AI (Guia por Módulo)

A interface possui navegação fixa à esquerda com **6 módulos principais**, seletor de **Fonte de Telemetria (Sandbox ↔ Zabbix Real)**, além de alternância **Modo Escuro / Modo Claro** e **Central de Notificações** no topo e no rodapé do menu:

### 1. Diagnóstico Cisco & PI III
- Escolha no painel esquerdo um **cenário clássico Cisco IOS** (queda intermitente, erros CRC, saturação de banda, tempestade de broadcast) ou uma **amostra real SNMP industrial do PI III** (15 features RMON/IF-MIB classificadas pelo `RandomForestClassifier` com 99,99% de acurácia).
- Clique em **`Executar diagnóstico`** para visualizar:
  - Gráfico temporal de 60 amostras com marcação automática dos pontos anômalos e seletor de métrica;
  - Causa provável, plano de ação e **fontes técnicas validadas no RAG local**;
  - Comandos **Cisco IOS CLI somente leitura (`show ...`)** com botão **Copiar** em 1 clique;
  - Cartão expansível de **Auditoria de IA & Conformidade LGPD** (provedor, modelo, tokens, latência, IPs/MACs anonimizados e escores RAG);
  - **Alertas preventivos de mau contato** (quedas repetidas de link mesmo sem erros CRC; prioridade máxima em porta crítica);
  - Botões **Copiar comandos/script**, **Copiar chamado (Markdown)**, **Baixar .md** e **Imprimir / PDF** para abrir chamado no GLPI/Jira/ServiceDesk.
- No painel esquerdo, **Regras preventivas de mau contato** permite ajustar limiar de quedas e janela (10 min a 48h) — vale para Diagnóstico, Chat e BI (`GET/PUT /api/rules`) — e o **Histórico local** guarda os últimos 10 laudos só no seu navegador.

### 1.1 Analisar Meus Dados (Upload CSV/JSON + Log de CLI)
- Baixe um dos modelos (**6 colunas** simplificado ou **15 features SNMP**, que ativa o Random Forest do PI III), preencha com a sua telemetria e envie em **CSV ou JSON** (até 2 MB / 2.000 amostras).
- Opcionalmente cole a saída de **`show interfaces`** (Cisco IOS) ou **`Get-NetAdapterStatistics`** (Windows): o texto vira contadores estruturados e **nunca é enviado bruto à IA**.
- Dados sujos (`null`, vazio, vírgula decimal, reset de contador) são tratados automaticamente e listados no resultado. Marque **Porta crítica** para priorizar alertas de mau contato.

### 2. Chat Operacional (Tool Calling + Parque de 12 Switches)
- Na barra superior do chat, escolha a **janela padrão** (`3h` detalhado, `24h` ou `48h` agregado) e clique em **`Switches (12)`** para ver o inventário com status de saúde e IPs.
- Clique em um dos **badges de sugestão rápida** ou escreva sua pergunta em português usando **hostname ou IP** (ex.: *"Quero ver a saúde do switch SW-IND-01 nos últimos 2 dias"* ou *"Como está o switch 10.20.30.2 nas últimas 3 horas?"*).
- O backend aciona **1 LLM com Tool Calling** + workers determinísticos em Python (saneando `null` e *counter resets*), retorna fatos consolidados, evidências, comandos CLI read-only e fontes RAG.

### 3. Triggers Cisco (Zabbix)
Dividido em **3 sub-abas independentes**:
- **Catálogo Cisco IOS:** lista as 12 triggers do template oficial *Cisco IOS by SNMP* (indicando se são *Trigger Normal* ou *LLD Discovery Prototype*), com filtro por categoria, silenciamento rápido e botão **Traduzir**.
- **Criar / Gerenciar com IA:** descreva em português o que deseja monitorar ou silenciar (ex.: *"Me avisa se qualquer porta Cisco cair e voltar 3 vezes em 10 minutos"*). O agente decide sozinho entre *Trigger Normal* e *LLD* e exige **aprovação humana obrigatória** antes de aplicar.
- **Tradutor Zabbix → Português:** cole qualquer expressão de problema/recuperação do Zabbix para receber a explicação estruturada, riscos de falso positivo e comandos Cisco de verificação.

### 4. Painel BI (Visão Geral ↔ Individual + Cross-Filtering)
- Use a barra de busca para alternar entre **Todos os switches (Visão Geral)** e um **switch específico por hostname ou IP (Visão Individual por porta)**.
- **Interatividade estilo Power BI / Grafana:** clique em qualquer fatia do gráfico **Donut** (Saudáveis / Atenção / Críticos) ou em qualquer um dos **4 cards de anomalias** (Erros CRC, Descartes de Saída, Flapping, Broadcast) para filtrar dinamicamente todo o painel.
- Clique em qualquer barra do **Ranking de Saúde** para abrir o BI individual daquele switch ou clique em **`Chat IA`** para investigá-lo direto no Chat Operacional.
- Portas com a regra preventiva ativa recebem o selo **PREVENTIVO · MAU CONTATO**; quando o Zabbix envia alertas pelo webhook, o card **Incidentes recentes do Zabbix** aparece no topo do painel.

### 5. IA & Tokens (API Key) + Notificações
- Gerencie provedor, modelo dinâmico da API e chave de sessão, acompanhando o consumo real de tokens por chamada e por módulo.
- No ícone de sino (**Notificações**), teste alertas nativos no computador (com simulação de incidente real em porta crítica) ou envie testes para **Telegram, Discord, Slack e Microsoft Teams** (com allowlist anti-SSRF).

---

## Como Ler e Navegar no Projeto

### Mapa da Documentação (Ordem Recomendada para Avaliação)

| Ordem | Documento | O que você encontra nele |
|---|---|---|
| **1º** | [`docs/ROTEIRO_C3.md`](docs/ROTEIRO_C3.md) | **Mapa mestre da C3:** quadro completo de etapas (`C3-B1` a `C3-B6`, `C3-S1` a `C3-S5`), status, responsáveis e rastreabilidade direta com cada commit e prompt. |
| **2º** | [`docs/IMPACTO_E_GOVERNANCA.md`](docs/IMPACTO_E_GOVERNANCA.md) | **Impacto & IA Responsável (Seção 7):** conexão dos 3 indicadores do Relatório C1 com o MVP C3 + pilares de LGPD, Segurança (Prompt Injection/Allowlist/Anti-SSRF/Human-in-the-Loop), Ética/Limites e Custos/Tokens. |
| **3º** | [`docs/Plano_Divisao_C3_Rede_Clara.md`](docs/Plano_Divisao_C3_Rede_Clara.md) ([`.docx`](docs/Plano_Divisao_C3_Rede_Clara.docx)) | **Arquitetura e divisão de trabalho:** detalhamento técnico das decisões da C3 e divisão entre Bloco 1 (Bernardo) e Bloco 2 (Samuel). |
| **4º** | [`docs/PRD.md`](docs/PRD.md) e [`docs/BACKLOG.md`](docs/BACKLOG.md) | **Requisitos, contrato da API e roadmap:** especificação funcional original e itens planejados para pós-C3. |
| **5º** | [`docs/prompts/`](docs/prompts/) | **Auditoria de uso de IA (Seção 11 do Edital):** registro cronológico de todos os prompts utilizados no C2 e em cada etapa do C3. |
| **6º** | [`docs/VALIDACAO.md`](docs/VALIDACAO.md) · [`evals/resultados.md`](evals/resultados.md) | **Evidências de avaliação:** metodologia de testes automatizados e resultados dos casos de avaliação real com LLM. |
| **7º** | [`docs/Relatorio_C1_Projeto_Integrador.pdf`](docs/Relatorio_C1_Projeto_Integrador.pdf) | **Concepção inicial (C1):** contexto do problema, público-alvo e indicadores de impacto definidos no início da disciplina. |

### Estrutura de Pastas do Repositório

```text
Projeto-Integrador4/
├── backend/                     # API FastAPI (Python 3.13)
│   ├── app/
│   │   ├── main.py              # Rotas REST, CORS, /health, handlers de erro
│   │   ├── detector.py          # ML híbrido: Random Forest PI III + fallback IsolationForest
│   │   ├── diagnose.py          # Multi-LLM (BYOK), descoberta dinâmica de modelos, RAG, CLI allowlist
│   │   ├── chat.py              # Chat Operacional (1 LLM + Tool Calling + Python workers)
│   │   ├── triggers.py          # Catálogo Cisco Zabbix, tradutor, CRUD natural + inferência LLD
│   │   ├── bi.py                # Consolidação de KPIs, séries temporais e cross-filtering do BI
│   │   ├── fleet.py             # Gerador determinístico de 12 switches Cisco com dados sujos
│   │   ├── telemetry.py         # Interface TelemetryProvider + SandboxTelemetryProvider
│   │   ├── notifications.py     # Alertas Telegram, Discord, Slack e Teams (anti-SSRF)
│   │   ├── anonymize.py         # Anonimização determinística por requisição (IP/MAC/Host)
│   │   └── rag.py               # Recuperação TF-IDF sobre manuais locais Cisco IOS / Zabbix
│   ├── data/                    # Manuais Cisco/Zabbix, triggers oficiais e amostras reais PI III
│   ├── models/pi3/              # Modelo Random Forest treinado no PI III (model_rf.pkl + scaler)
│   ├── tests/                   # 95 testes automatizados offline (pytest)
│   └── Dockerfile               # Container de produção para deploy em nuvem
├── frontend/                    # Interface Corporativa Next.js 16 + React 19
│   ├── app/
│   │   ├── layout.js            # Fontes Inter + JetBrains Mono e inicialização sem flash de tema
│   │   ├── page.js              # Sidebar fixa, barra contextual executiva e Toast NOC
│   │   ├── globals.css          # Design System corporativo (Dark Midnight-Obsidian + Light Slate)
│   │   ├── lib/llmHeaders.js    # Armazenamento BYOK em sessionStorage + headers X-LLM-*
│   │   └── components/          # DiagnoseTab, ChatTab, TriggersTab, BiTab, LlmSettingsTab, Icons, CodeTerminal
│   └── next.config.mjs          # Proxy /api/* apontando para BACKEND_URL
├── evals/                       # Scripts e relatórios de avaliação com LLM real
├── docs/                        # Roteiro C3, Impacto/Governança, Plano, PRD, Backlog e Prompts
├── scripts/                     # Scripts auxiliares de execução local e empacotamento
├── render.yaml                  # Blueprint gratuito (Backend Docker + Frontend Node.js no Render)
└── .env.example                 # Modelo opcional de variáveis de ambiente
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

Acesse **`http://localhost:3000`** (documentação interativa Swagger em `http://127.0.0.1:8000/docs`) e configure sua API Key diretamente na aba **`IA & Tokens (API Key)`**.

### Linux / macOS

```sh
cp .env.example .env
# Opcional: preencha GROQ_API_KEY em .env (ou configure pela interface web em IA & Tokens)
bash scripts/dev.sh
```

---

## Testes Automatizados e Build

```powershell
# Backend (testes offline — não exigem chave de API, Zabbix nem internet)
cd backend
uv run pytest -q

# Frontend (build de produção)
cd ..\frontend
npm run build

# Smoke test de interface (Playwright), com o front rodando em :3000
npm run test:smoke
```

A cada `push` ou Pull Request, o **GitHub Actions** (`.github/workflows/ci.yml`) roda o `pytest` do backend e o `npm run build` do frontend. O resultado aparece na aba **Actions** do repositório.

Para executar a avaliação real com chamadas ao LLM (Eval C3, 25 casos):

```sh
cd backend
uv run python ../evals/run.py --pause 20
# Relatório em evals/resultados-c3.md (o resultados.md da C2 é preservado)
```

---

## Conectar a um Zabbix Real (Opcional)

O deploy público usa o **Modo Sandbox** (parque simulado de 12 switches). Para usar um Zabbix 6.0+/7.x com o template oficial *Cisco IOS by SNMP*:

1. No Zabbix, crie um **API token** (*Users → API tokens*) para um usuário com leitura nos hosts dos switches.
2. No backend, defina `ZABBIX_URL` (ex.: `https://zabbix.empresa.local/zabbix`), `ZABBIX_API_TOKEN` e, recomendado, `ZABBIX_WEBHOOK_SECRET` (veja `.env.example`).
3. Na interface, em **Fonte de Telemetria**, clique em **Zabbix Real** (`PUT /api/telemetry/source`). BI, Chat e regras preventivas passam a usar `history.get` (janelas ≤ 3h) e `trend.get` (até 48h).
4. Para receber alertas, crie uma *Media type* do tipo **Webhook** com os parâmetros `url` (`https://<backend>/api/webhooks/zabbix`), `token`, `host={HOST.HOST}`, `ip={HOST.IP}`, `trigger_id={TRIGGER.ID}`, `trigger_name={TRIGGER.NAME}`, `severity={TRIGGER.SEVERITY}`, `item_key={ITEM.KEY1}`, `event_id={EVENT.ID}`, `status={TRIGGER.STATUS}` e o script:

```javascript
var p = JSON.parse(value);
var req = new HttpRequest();
req.addHeader('Content-Type: application/json');
req.addHeader('X-Webhook-Token: ' + p.token);
var body = {host: p.host, ip: p.ip, trigger_id: p.trigger_id, trigger_name: p.trigger_name,
            severity: p.severity, item_key: p.item_key, event_id: p.event_id, status: p.status};
req.post(p.url, JSON.stringify(body));
if (req.getStatus() !== 200) { throw 'WiseNet AI respondeu HTTP ' + req.getStatus(); }
return 'OK';
```

Cada alerta é registrado em `GET /api/incidents` e processado em segundo plano (série da porta + detector híbrido + regras de mau contato + RAG Cisco + diagnóstico da IA).

---

## Limites Conhecidos

- O diagnóstico é estritamente **consultivo** e somente leitura; nenhum comando é executado automaticamente em switches.
- Regras preventivas, fonte de telemetria e incidentes do webhook ficam **em memória** no backend (reiniciar o serviço volta ao padrão); persistência em banco está no backlog pós-C3 (`#11`).
- Contadores de erro do Zabbix (itens *change per second*) são convertidos em contador acumulado por bloco de tempo: os totais são aproximados ao intervalo de coleta.
- O histórico local de laudos fica apenas no navegador de quem gerou (até 10 itens) e pode ser apagado em **Limpar histórico**.
- Etapas e prompts de cada entrega: [`docs/ROTEIRO_C3.md`](docs/ROTEIRO_C3.md) e [`docs/prompts/`](docs/prompts/).
