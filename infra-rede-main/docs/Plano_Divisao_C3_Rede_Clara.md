# Rede Clara — Plano Técnico, Arquitetura e Divisão de Tarefas (C3)

**Projeto Integrador IV · Checkpoint C3 (Entrega: 04/12/2026)**  
Documento de alinhamento para **Bernardo**, **Samuel** e seus **Agentes de IA**.  
**Foco:** MVP Especialista em Switches Cisco IOS + Zabbix + Modelo de ML do PI III.

| Campo | Detalhe |
|---|---|
| **Integrantes** | Bernardo Abner Gomes da Silva Luz · Samuel Lucas |
| **Disciplina / Professor** | Projeto Integrador IV (Aplicações de IA — FAESA) · Prof. M.Sc. Howard Cruz Roatti |
| **Estado Atual (Base C2)** | FastAPI + Next.js + IsolationForest fallback + RAG TF-IDF (4 JSONs) + Groq + 61 testes `pytest` + eval 14 casos |
| **Objetivo da C3 (04/12/2026)** | Evoluir para MVP público em nuvem especialista em Cisco IOS + Zabbix, com ML do PI III integrado, Tool Calling, Chat Operacional, Gestão de Triggers, BI 2 Visões, Regras Preventivas, Upload CSV, BYOK, Conector Zabbix Real, Eval C3, Análise de Impacto e Vídeo |
| **Estratégia de Execução** | Sequencial em 2 blocos limpos: **Bloco 1 (Bernardo sobe a base na `main`)** → **Bloco 2 (Samuel faz `pull` e pluga suas entregas nos pontos de extensão preparados)** |

---

## 1. Para Onde o Projeto Está Rumando (Visão do MVP C3)

Na C2, o Rede Clara nasceu como um protótipo de tela única com 4 cenários fixos emulados e foco genérico. Para a entrega C3, o projeto dá um salto de maturidade e assume um posicionamento vertical claro: tornar-se um **Copiloto Especialista em Observabilidade e Diagnóstico de Switches Cisco IOS / Catalyst integrado ao ecossistema Zabbix**.

- **Foco 100% Cisco IOS:** Em vez de tentar cobrir vários fabricantes de forma rasa, toda a base RAG, catálogo de triggers e comandos CLI somente leitura (`show interfaces`, `show logging`, `show spanning-tree`, `show environment all`) serão aprofundados em Cisco IOS — mantendo PowerShell apenas como complemento opcional para checagem no host Windows.
- **Integração real do ML do PI III:** Cumpre a promessa central do Relatório C1 integrando de verdade o modelo Random Forest treinado no PI III (`model_rf.pkl` — 99,98% de acurácia, 15 features SNMP RMON/IF-MIB, 8 classes) com fallback automático para `IsolationForest` + regras preventivas quando chegarem métricas simplificadas.
- **Ferramenta utilizável no dia a dia:** O usuário não fica preso a 4 cenários fixos: ganha um Parque Cisco Simulado (vários switches, 48h, portas críticas e dados sujos), Chat Operacional por hostname/IP e período, BI Geral + Individual por switch, Gestão/Tradução de Triggers Zabbix, Upload de CSV/JSON próprio, troca de LLM (BYOK) e Conector Zabbix Real.
- **IA Responsável como pilar central:** Todo dado sensível (IP, MAC, hostname) continua anonimizado antes de sair para a LLM; citações continuam validadas em código contra o corpus local; nenhum comando destrutivo ou alteração de trigger ocorre sem confirmação explícita do operador (*human-in-the-loop*).

---

## 2. Arquitetura Alvo: 1 Única LLM + Workers Determinísticos Python

**Decisão arquitetural fechada:** NÃO usar múltiplas LLMs em cadeia para coletar ou agregar números (isso aumenta latência, consumo de tokens no free tier e risco de alucinação matemática). O sistema usa **UMA única LLM com Tool/Function Calling** orquestrando workers determinísticos em Python puro:

```text
Pergunta / Solicitação do Operador (ex.: "Saúde do switch SW-CORE-01 nas últimas 48h")
   │
   ▼  [Anonymizer: mascara IP/MAC/hostname -> IP_1 / HOST_1]
[Turno 1 — LLM Única (Roteador / Tool Calling)]
   Extrai intenção e parâmetros tipados (ex.: alvo="HOST_1", janela="48h", ação="saude")
   │
   ▼  [Backend traduz HOST_1/IP_1 localmente — nunca expõe dados crus à LLM]
[Worker Coletor — Python puro, SEM LLM]
   Consulta TelemetryProvider (Sandbox Parque Cisco OU Zabbix Real API JSON-RPC)
   • Janela curta (<=3h): amostras detalhadas (history.get)
   • Janela longa (24h/48h): estatísticas horárias agregadas (trend.get) + eventos
   │
   ▼
[Worker Consolidador + ML + Regras + RAG — Python puro, SEM LLM]
   • Calcula estatísticas exatas (picos, médias, nº de flaps, downtime, resets)
   • Executa detector híbrido: Modelo PI III (15 features) OU IsolationForest + Regras Preventivas
   • Prioriza automaticamente portas marcadas como críticas / automação
   • Busca trechos oficiais no RAG Cisco (TF-IDF) e monta Pacote de Fatos (~500 tokens)
   │
   ▼  [Re-anonimização do Pacote de Fatos]
[Turno 2 — Mesma LLM (Diagnóstico / Síntese)]
   Gera diagnóstico em português, causas prováveis, passos, comandos Cisco read-only e IDs citados
   │
   ▼
[Guardrails em Código]
   Valida JSON, bloqueia citações fora do RAG, comenta comandos não-leitura,
   restaura hostname/IP real e devolve fatos consolidados + diagnóstico + metadados de transparência
```

### Por que essa arquitetura reduz drasticamente a alucinação
1. **Zero conta feita por LLM:** médias, picos, horários e contagem de oscilações `up/down` são calculados em Python testado com `pytest`.
2. **Portas críticas nunca são "esquecidas":** regras determinísticas promovem alertas em portas críticas antes da síntese da LLM.
3. **Transparência visual:** o frontend exibe os fatos consolidados pelo Python (cards/gráficos/tabelas) lado a lado com o texto da IA.
4. **Citações e comandos travados:** qualquer ID inventado falha na validação; comandos fora da allowlist de leitura vêm comentados.

---

## 3. Bloco 1 — Responsabilidades do Bernardo (Base, Core IA, BI e Deploy)

Bernardo executará o **Bloco 1 completo primeiro**, validando testes locais (`pytest` + build Next.js) e subindo na branch `main` do GitHub. Todas as interfaces abaixo serão entregues já estruturadas com pontos de extensão limpos para o Samuel plugar o Bloco 2 sem conflito.

| Item | Escopo Detalhado do Bernardo | Arquivos / Endpoints Previstos |
|---|---|---|
| **TIER 0 (Exceto Vídeo)** | • Rota `GET /health` para healthcheck de nuvem.<br>• Cache em `verify_model()` para evitar 2 chamadas Groq por requisição.<br>• Arquivos `.env.example`, `.gitignore` e configuração de deploy (`render.yaml` / `Dockerfile` + suporte a CORS configurável).<br>• Trocar selo `"Protótipo C2"` → `"MVP C3"` na UI.<br>• Criar `docs/BACKLOG.md` e `docs/IMPACTO_E_GOVERNANCA.md` (estrutura completa + pilares LGPD/segurança/ética/custo prontos para receber métricas finais do Eval C3).<br>• Atualizar `README.md` com URL de deploy, instruções Windows/Linux e visão C3. | `backend/app/main.py`<br>`backend/app/diagnose.py`<br>`.env.example`, `.gitignore`<br>`render.yaml` / `Dockerfile`<br>`docs/BACKLOG.md`<br>`docs/IMPACTO_E_GOVERNANCA.md`<br>`README.md` |
| **TIER 1 — #1 (Modelo ML do PI III)** | • Incorporar artefatos do PI III (`model_rf.pkl`, `standard_scaler.pkl`, `label_encoder.pkl`) re-exportados na versão exata do `scikit-learn` do backend para compatibilidade garantida no deploy Linux.<br>• Atualizar `detector.py`: se as amostras trouxerem as 15 features SNMP (RMON + IF-MIB), usar Random Forest do PI III retornando `source="pi3"`, classe prevista (`normal`, `sign_a..g`) e probabilidade.<br>• Se chegarem métricas simplificadas (6 colunas), manter fallback `IsolationForest` (`source="fallback"`).<br>• Adicionar cenários de exemplo baseados em amostras reais do dataset do PI III. | `backend/models/pi3/`<br>`backend/app/detector.py`<br>`backend/app/models.py`<br>`backend/app/scenarios.py`<br>`backend/tests/test_detector.py` |
| **TIER 1 — #2 (Especialista Cisco + Triggers Zabbix)** | • Expandir base RAG em `backend/data/manuais/` com foco 100% Cisco IOS/Catalyst (interfaces/CRC, link flapping, STP/broadcast, saturação/QoS, CPU/memória, sensores `CISCO-ENVMON-MIB`, comandos CLI `show` read-only).<br>• Allowlist segura para comandos CLI Cisco somente leitura (`show ...`) além do PowerShell opcional.<br>• Catálogo real das triggers do template oficial *Cisco IOS by SNMP* do Zabbix (expressão, severidade, MIB/OID, descrição).<br>• **Tradutor de Trigger:** colar qualquer expressão Zabbix (incluindo customizadas) → IA explica o que monitora, condição de disparo/recuperação, riscos de falso positivo e comandos Cisco para checar.<br>• **CRUD de Triggers em linguagem natural** (criar, silenciar, remover) com prévia estruturada e confirmação humana obrigatória antes de persistir no catálogo. | `backend/data/manuais/*.json`<br>`backend/data/triggers_cisco_zabbix.json`<br>`backend/app/triggers.py`<br>`POST /api/triggers/translate`<br>`POST /api/triggers/propose`<br>`GET/POST/PATCH/DELETE /api/triggers`<br>Aba **Triggers Cisco** no frontend |
| **TIER 1 — #3 (Parque Cisco Sujo + Tool Calling + Chat Operacional)** | • Gerador reprodutível (`numpy`, semente fixa) de parque Cisco simulado: 12–15 switches Catalyst (core, distribuição, acesso, industrial), histórico de 48h, portas comuns e portas críticas, injetando dados sujos reais (`null`/lacunas SNMP, reset de contadores, picos benignos, flapping silencioso, `ifAlias` ruidoso).<br>• Interface `TelemetryProvider` abstrata (implementação padrão: `SandboxTelemetryProvider`) para permitir plugar o Zabbix real no Bloco 2.<br>• Workers Python determinísticos de coleta (`3h` detalhado / `24h-48h` agregado) e consolidação estatística.<br>• **Chat Operacional** com 1 única LLM usando Tool Calling (`consultar_saude_switch`, `listar_portas_criticas`, `consultar_manual_cisco`, `explicar_trigger`) suportando perguntas por Hostname ou IP + janela (`3h`, `24h`, `48h`), com anonimização ponta a ponta. | `backend/app/fleet.py`<br>`backend/app/telemetry.py`<br>`backend/app/chat.py`<br>`POST /api/chat`<br>`GET /api/fleet/switches`<br>Aba **Chat Operacional** no frontend |
| **TIER 1 — #5 (BI 2 Visões + Transparência de IA)** | • Endpoint `GET /api/bi?target=<all\|hostname\|ip>&window=<3h\|24h\|48h>`.<br>• Aba **Painel BI** com seletor no topo: **Visão Geral (todo o parque)** ↔ **Visão Individual digitando Hostname ou IP** (com autocomplete) + seletor de período.<br>• Mesma estrutura visual adaptada ao contexto: KPIs, gráficos SVG de distribuição/tendência, ranking de switches críticos (geral) ou tabela de portas do switch (individual) com atalho direto para abrir no Chat ou gerar diagnóstico.<br>• **Painel de Transparência da IA** em toda resposta: tokens consumidos, latência (ms), modelo usado, contagem de identificadores anonimizados (IP/MAC/host) e scores das fontes RAG. | `backend/app/bi.py`<br>`GET /api/bi`<br>Aba **Painel BI** no frontend<br>Componente `TransparencyBadge` no frontend |

### Pontos de Extensão que Bernardo Deixará Prontos para o Samuel
- **Hook de Regras Preventivas (`#4`):** `detector.py` exporá `evaluate_custom_rules(metrics, rules_config)` já integrado ao pipeline híbrido — Samuel implementa a lógica completa de mau contato físico sem quebrar o modelo PI III nem o `IsolationForest`.
- **Objeto `LLMConfig` (`#7`):** `diagnose.py` e `chat.py` aceitarão `LLMConfig(provider, model, api_key, base_url)` opcional com fallback automático para `GROQ_API_KEY` / `GROQ_MODEL` do servidor — Samuel pluga o seletor BYOK + headers HTTP + validação SSRF diretamente nisso.
- **Interface `TelemetryProvider` (`#8`):** `telemetry.py` definirá `TelemetryProvider` (`get_switch_health`, `list_switches`, `get_port_series`, `get_triggers`) implementada por `SandboxTelemetryProvider` — Samuel adiciona `ZabbixTelemetryProvider` e o webhook usando exatamente o mesmo contrato.
- **Frontend Modularizado (`#6` e `#7`):** UI organizada em abas limpas (`Diagnóstico`, `Chat Operacional`, `Triggers Cisco`, `Painel BI`) com espaço reservado no cabeçalho para o botão **"Configurar LLM"** (`#7`) e ações no card de diagnóstico para Copiar/Exportar/Histórico e Upload CSV (`#6`).

---

## 4. Bloco 2 — Responsabilidades do Samuel (Especificação para Samuel e seu Agente de IA)

Assim que o Bernardo concluir o Bloco 1 e subir na branch `main`, o Samuel faz `git pull` e implementa as 5 entregas abaixo (em commits pequenos e organizados no usuário GitHub dele, registrando cada prompt em `docs/prompts/`).

### Tarefa S1 (TIER 1 — #4): Regras Preventivas de Mau Contato + GitHub Actions CI + Ajuste `smoke.mjs`
- **Regra Preventiva:** Implementar regras determinísticas configuráveis no detector híbrido para identificar mau contato físico **antes** de gerar erros críticos: detectar transições repetitivas `up → down → up` (*flapping*) em janela configurável (ex.: `>= 3` transições em 10 min ou 24h) mesmo com `in_errors == 0`, e aplicar prioridade máxima (severidade crítica) quando a porta estiver marcada como `critical=True`.
- **API e UI:** Expor configuração das regras (limiar de transições e janela) via `GET/PUT /api/rules` e exibir o alerta preventivo no diagnóstico, no Chat Operacional e no BI.
- **GitHub Actions CI:** Criar `.github/workflows/ci.yml` executando automaticamente a cada push/PR: (1) `uv sync` + `uv run pytest` no backend (sem rede); (2) `npm ci` + `npm run build` no frontend.
- **Smoke Test Windows:** Corrigir `frontend/tests/smoke.mjs` trocando caminhos hardcoded `/tmp/...` por `os.tmpdir()` e adicionar script de teste no `frontend/package.json`.
- **Critérios de Aceitação:** Testes em `backend/tests/test_rules.py` provando: (a) 3 flaps sem CRC dispara alerta preventivo; (b) 1 flap em porta crítica dispara alerta prioritário; (c) 1 flap isolado em porta comum abaixo do limiar não gera falso positivo; (d) CI verde no GitHub.

### Tarefa S2 (TIER 1 — #6): Usabilidade Operacional + Upload de Dados Próprios + Eval C3 Ampliado
- **Usabilidade Operacional (Opção B):** No card de diagnóstico: (1) botão **"Copiar comandos/script"** (feedback `"Copiado!"` + aviso de revisão); (2) botão **"Exportar Relatório de Chamado"** (copiar/baixar Markdown pronto para GLPI/Jira/ServiceDesk + impressão limpa em PDF via `window.print()`); (3) painel de **Histórico Local** (`localStorage`) com os últimos diagnósticos da sessão.
- **Entrada de Dados Próprios (Opção A v1):** Modo/aba **"Analisar Meus Dados"** com endpoint `POST /api/diagnose/upload` aceitando:
  - Upload de **CSV ou JSON** de telemetria (com 2 arquivos modelo para download na UI: formato simplificado de 6 colunas e formato SNMP completo de **15 features** que ativa o modelo Random Forest do PI III);
  - Campo opcional para colar saída textual de comando (`show interfaces` Cisco ou `Get-NetAdapterStatistics`), convertida em sinais estruturados antes do pipeline.
- **Eval C3 Ampliado:** Expandir `evals/casos.json` e `evals/run.py` de 14 para **~22–25 casos** cobrindo: amostras reais do PI III, cenário normal sem anomalia, dados sujos (`null` + counter reset), regra preventiva de mau contato, tradução de trigger Zabbix, tool calling do Chat Operacional e novas variações de prompt injection. Gerar `evals/resultados-c3.md` (preservando `resultados.md` da C2!) e atualizar os números em `docs/IMPACTO_E_GOVERNANCA.md`.
- **Critérios de Aceitação:** Testes em `backend/tests/test_upload.py` cobrindo CSV válido (6 e 15 colunas), CSV malformado (`422`), dados sujos e anonimização de IPs em log colado; eval real executado e documentado.

### Tarefa S3 (TIER 2 — #7): LLM Mutável na Interface (BYOK — *Bring Your Own Key*)
- **Interface BYOK:** Botão **"Configurar LLM"** no cabeçalho abrindo modal/painel para escolher **Provedor** (Groq padrão do servidor, Groq chave própria, OpenAI, OpenRouter, Gemini compatível OpenAI), **Modelo** e **API Key/Token**, com botão **"Restaurar padrão gratuito (Groq do servidor)"**.
- **Contrato HTTP & Privacidade:** Guardar a configuração **somente em `sessionStorage`/memória do navegador** (nunca no backend, nunca em banco/arquivo, nunca em logs). Enviar via headers `X-LLM-Provider`, `X-LLM-Model`, `X-LLM-Api-Key` (apenas quando preenchidos); se ausentes, usa o Groq padrão do servidor.
- **Segurança contra SSRF (Obrigatório):** Mapear `X-LLM-Provider` exclusivamente para uma **allowlist fechada de URLs oficiais** (`api.groq.com`, `api.openai.com`, `openrouter.ai`, `generativelanguage.googleapis.com`) — bloqueando URLs arbitrárias em produção. Liberar endpoint local (`Ollama`) somente quando `ALLOW_CUSTOM_LLM_URL=true` em ambiente local.
- **Critérios de Aceitação:** Testes em `backend/tests/test_byok.py` confirmando: (a) Groq padrão sem headers; (b) override com headers válidos; (c) bloqueio `422` para provedor fora da allowlist; (d) API key nunca aparece em respostas de erro nem logs.

### Tarefa S4 (TIER 2 — #8): Conector Zabbix Real (API JSON-RPC + Webhook)
- **Cliente JSON-RPC Zabbix:** Implementar `ZabbixTelemetryProvider(TelemetryProvider)` em `backend/app/zabbix.py` usando `httpx` para consultar `/api_jsonrpc.php` com `ZABBIX_URL` e `ZABBIX_API_TOKEN`: `host.get`, `item.get`, `trend.get` (janelas > 3h), `history.get` (janelas ≤ 3h), `event.get`, `problem.get` e `trigger.get`.
- **Webhook de Alertas:** Implementar `POST /api/webhooks/zabbix` protegido por segredo opcional (`ZABBIX_WEBHOOK_SECRET` via header `X-Webhook-Token`) recebendo alertas do Zabbix (`host`, `ip`, `trigger_id`, `trigger_name`, `severity`, `item_key`), disparando o diagnóstico + RAG Cisco e registrando o incidente recente para consulta na UI/BI.
- **Alternância Sandbox vs. Zabbix Real:** Seletor de fonte de dados na UI mantendo **"Modo Sandbox (Parque Simulado)"** como padrão no deploy público e permitindo alternar para **"Zabbix Real"** quando configurado.
- **Critérios de Aceitação:** Testes de integração em `backend/tests/test_zabbix.py` usando `httpx.MockTransport` cobrindo `trend.get`, `history.get`, `problem.get`, `trigger.get`, erro/timeout do Zabbix (`502`) e validação do webhook (`200` e `401`/`422`).

### Tarefa S5 (TIER 0 — Vídeo Final C3): Gravação e Publicação no YouTube
- **Roteiro Sugerido (usando o MVP publicado na URL pública):**
  1. Diagnóstico com Modelo PI III + RAG Cisco + CLI read-only + Transparência de IA;
  2. Chat Operacional consultando saúde de switch por hostname/IP e janela de 48h;
  3. Tradução e criação de trigger Zabbix com confirmação humana;
  4. Painel BI Geral e Individual + regra preventiva de mau contato;
  5. Upload CSV / Exportar chamado + botão BYOK;
  6. Resumo dos resultados do Eval C3, CI de testes e análise de impacto na comunidade.
- **Publicação:** Inserir o link final do vídeo C3 no `README.md` e no envio oficial do AVA.

---

## 5. Guia Direto para o Agente de IA do Samuel (Regras de Ouro)

> **INSTRUÇÕES DE CONTEXTO PARA O AGENTE DE IA DO SAMUEL**
> - Antes de codar, leia `README.md`, `docs/PRD.md`, `docs/BACKLOG.md` e os arquivos de `backend/app/` atualizados após o `git pull` do Bloco 1.
> - **NÃO** quebre o contrato de erro padronizado do FastAPI: toda resposta de erro segue `{"error": "<codigo>", "fields": {...}}` (`422` validação, `429` rate limit, `502` erro de provedor/Zabbix).
> - **NÃO** quebre a privacidade/LGPD: IPs, MACs e hostnames **devem** passar pelo `Anonymizer` antes de qualquer chamada a LLM. **Nunca** grave chaves de API, tokens Zabbix ou telemetria bruta em logs.
> - **NÃO** remova a validação estrita de citações (`validate_completion`): todo `doc`/`section`/`excerpt` exibido vem do corpus local em `backend/data/manuais/`, nunca inventado pela LLM.
> - **NÃO** permita execução automática de comandos nem aplicação de triggers sem confirmação explícita do usuário (*human-in-the-loop*).
> - Todos os testes em `backend/tests/` **devem** rodar offline (sem internet), usando `httpx.MockTransport` ou cliente falso. Sempre execute `pytest` e `npm run build` antes de concluir cada tarefa.
> - **REGRA DO EDITAL (Seção 11):** para **cada** tarefa implementada com auxílio de IA, salve o prompt utilizado em `docs/prompts/AAAA-MM-DD-TAREFA.md`.

---

## 6. Workflow Git, Rubrica C3 e Checklist de Entrega (Prazo: 04/12/2026)

### Sequência de Trabalho no GitHub
1. **Passo 1 (Bernardo):** Implementa o Bloco 1 em commits organizados no próprio usuário Git (um commit por macro-tarefa: Tier 0, `#1`, `#2`, `#3`, `#5` + prompts em `docs/prompts/`), testa localmente e faz push na `main`.
2. **Passo 2 (Samuel):** Faz `git pull origin main`, cria sua branch (ex.: `feat/c3-samuel`) ou commits sequenciais no próprio usuário Git implementando `#4`, `#6`, `#7`, `#8` + Eval C3 + prompts em `docs/prompts/`, e integra via PR/merge na `main`.
3. **Passo 3 (Fechamento):** Deploy final validado na URL pública com tudo integrado + números finais em `docs/IMPACTO_E_GOVERNANCA.md` + vídeo C3 gravado pelo Samuel + envio no AVA.
4. **Nota Individual (4,0 pts):** O edital verifica participação via histórico de commits individuais (não usar upload web do GitHub) e exige o Prof. Howard Cruz Roatti (`howard.cruz@faesa.br`) como colaborador.

### Alinhamento com a Rubrica C3 (Nota do Grupo: 6,0)

| Critério da Rubrica C3 | Peso | Como o Plano Garante Nota Máxima |
|---|---|---|
| **Funcionalidade / Usabilidade / Inovação** | 35% | Especialista Cisco + Chat Operacional (hostname/IP + 48h) + Triggers Zabbix em linguagem natural + Tradutor de Triggers + BI Geral/Individual + Upload CSV + Exportar Chamado + BYOK + Conector Zabbix Real. |
| **Qualidade da IA e Eval** | 25% | Modelo ML real do PI III (99,98% acurácia) + Detector Híbrido + RAG Cisco aprofundado + Tool Calling (1 LLM + workers Python) + Eval C3 ampliado (~22–25 casos) com evolução documentada C2 → C3. |
| **Testes Automatizados** | 15% | 61 testes da C2 + novos testes unitários/integração (PI III, triggers, chat/tools, BI, regras preventivas, upload, BYOK, Zabbix mock) + GitHub Actions CI + smoke Playwright Windows/Linux. |
| **Deploy + Documentação / Código** | 15% | URL pública em nuvem (Render/Vercel/Railway) + `/health` + `.env.example` + README C3 + prompts completos em `docs/prompts/` + vídeo final C3 no YouTube. |
| **Impacto e IA Responsável** | 10% | Análise de impacto na comunidade com os 3 indicadores do C1 medidos + Painel de Transparência na UI (tokens/anonimização) + guardrails LGPD/anti-injection/SSRF/human-in-the-loop. |

---

## 7. Backlog Completo Preservado (Incluindo Itens Fora da C3)

Todas as ideias levantadas permanecem documentadas. Os itens do **Tier 3** ficam explicitamente fora do escopo da entrega de `04/12/2026` para preservar estabilidade, prazo e aderência ao free tier de nuvem, compondo o roadmap evolutivo do produto:

| Tier / ID | Item | Responsável / Status |
|---|---|---|
| **Tier 0** | Deploy público + `/health` + cache `verify_model` + `.env.example` + `.gitignore` + docs Impacto/Governança/Backlog + README C3 | Bernardo (C3) |
| **Tier 0** | Vídeo Final C3 no YouTube (demonstrando o MVP na URL pública) | Samuel (C3) |
| **Tier 1 — #1** | Integração real do Modelo de ML do PI III (Random Forest, 15 features SNMP) | Bernardo (C3) |
| **Tier 1 — #2** | Especialização 100% Cisco IOS + Catálogo Triggers Zabbix + Tradutor + CRUD em linguagem natural | Bernardo (C3) |
| **Tier 1 — #3** | Parque Cisco Simulado com Dados Sujos + Tool Calling (1 LLM) + Chat Operacional (hostname/IP + 3h/24h/48h) | Bernardo (C3) |
| **Tier 1 — #4** | Regras Preventivas de Mau Contato (flapping repetitivo + portas críticas) + GitHub Actions CI + `smoke.mjs` Windows | Samuel (C3) |
| **Tier 1 — #5** | Painel BI em 2 Visões (Geral + Individual por Hostname/IP) + Transparência de IA na UI | Bernardo (C3) |
| **Tier 1 — #6** | Copiar/Exportar Chamado (Markdown/PDF) + Histórico Local + Upload CSV/JSON/Log + Eval C3 Ampliado | Samuel (C3) |
| **Tier 2 — #7** | LLM Mutável na Interface (BYOK — provedor/modelo/token próprio com allowlist SSRF) | Samuel (C3) |
| **Tier 2 — #8** | Conector Zabbix Real (API JSON-RPC + Webhook `POST /api/webhooks/zabbix`) | Samuel (C3) |
| **Tier 3 — #9** | Diagnóstico Multimodal por imagem/print de gráfico ou erro | Backlog Pós-C3 (fora agora) |
| **Tier 3 — #10** | Coletor SNMP direto (SNMPv2c/v3) em rede local sem Zabbix | Backlog Pós-C3 (fora agora) |
| **Tier 3 — #11** | Integração Grafana + Prometheus (`/metrics`) + PostgreSQL + Filas assíncronas (Redis/Celery) | Backlog Pós-C3 (fora agora) |
| **Tier 3 — #12** | LLM On-Premise corporativo (`Ollama`/`vLLM`) + Autenticação/RBAC multi-usuário | Backlog Pós-C3 (fora agora) |
