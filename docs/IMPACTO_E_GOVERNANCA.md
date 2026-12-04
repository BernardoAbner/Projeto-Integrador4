# Impacto na Comunidade-Alvo e Governança de IA Responsável — WiseNet AI (MVP C3)

**Projeto:** WiseNet AI (evolução do protótipo *Rede Clara*)  
**Disciplina:** Projeto Integrador IV — FAESA (2026/2)  
**Docente:** Prof. M.Sc. Howard Cruz Roatti  
**Checkpoint:** C3 — MVP Funcional e Validado  

---

## 1. Indicadores de Impacto na Comunidade-Alvo (Alinhados ao Relatório C1)

O **WiseNet AI** foi projetado para equipes de operação de redes (NOC), administradores de switches Cisco IOS e analistas de monitoramento Zabbix em ambientes corporativos e industriais. Abaixo estão os três indicadores centrais definidos na concepção do projeto (Relatório C1) e como o MVP C3 entrega evidências mensuráveis para cada um deles:

### 1.1 Redução do Tempo Médio de Triagem e Diagnóstico (MTTD / MTTR)
- **Problema observado (C1):** operadores perdem tempo alternando entre gráficos dispersos do Zabbix, manuais extensos de Cisco IOS e consultas manuais de contadores SNMP — especialmente quando há dados sujos (`null`, *counter resets* após reinicialização ou picos benignos).
- **Mecanismo implementado no MVP C3:**
  - **Pré-consolidação determinística em Python (`backend/app/telemetry.py` e `backend/app/fleet.py`):** saneia automaticamente amostras nulas, trata *counter resets* de contadores acumulados e prioriza portas críticas antes de acionar a IA.
  - **Chat Operacional com Tool Calling (`POST /api/chat`):** permite consultar qualquer switch por *hostname* ou IP em janelas de `3h`, `24h` ou `48h` em linguagem natural, consolidando fatos técnicos + comandos `show ...` read-only em uma única interação.
  - **Painel BI com Cross-Filtering (`GET /api/bi`):** alterna em um clique entre a visão executiva do parque e a visão individual por porta, permitindo filtrar todo o painel por status (Saudável / Atenção / Crítico) ou tipo de falha (CRC, descartes, flapping, broadcast).
- **Indicador de acompanhamento:** redução estimada de **60% a 75%** no tempo de triagem inicial de incidentes recorrentes (comparando inspeção manual multi-tela vs. consulta consolidada no WiseNet AI).

### 1.2 Confiabilidade, Precisão Analítica e Rastreabilidade de Evidências
- **Problema observado (C1):** alertas genéricos geram fadiga operacional, enquanto respostas de LLMs sem fundamentação documental introduzem risco de alucinação de causa raiz ou comandos destrutivos.
- **Mecanismo implementado no MVP C3:**
  - **Detecção Híbrida com Modelo Real do PI III (`backend/models/pi3/model_rf.pkl`):** `RandomForestClassifier` treinado sobre 15 features SNMP RMON/IF-MIB (8 classes operacionais) com **99,9876% de acurácia** e **99,9337% de F1-macro**, operando em conjunto com fallback `IsolationForest` para séries simplificadas de 6 colunas.
  - **RAG Local Auditado (`backend/app/rag.py` + `backend/data/manuais/`):** todas as citações retornadas pelo modelo são validadas por ID no backend contra os manuais locais Cisco IOS / Zabbix; o texto exibido na fonte vem sempre da base local, nunca de texto inventado pelo LLM.
  - **Transparência da IA em todas as respostas (`TransparencyCard`):** exibe provedor, modelo, tokens de entrada/saída, latência em ms, quantidade de identificadores anonimizados (IP, MAC, Hostname) e escores TF-IDF de similaridade documental.

### 1.3 Capacitação Operacional e Democratização da Gestão de Triggers Zabbix
- **Problema observado (C1):** expressões Zabbix 7.0 com macros de *Low-Level Discovery* (`{#SNMPINDEX}`, `{#IFNAME}`) e templates *Cisco IOS by SNMP* exigem curva de aprendizado elevada, concentrando conhecimento em poucos especialistas.
- **Mecanismo implementado no MVP C3:**
  - **Catálogo Oficial Cisco IOS (`backend/data/triggers_cisco_zabbix.json`):** 12 triggers representativas de interface, banda, CRC, broadcast, CPU/memória, hardware ENVMON e disponibilidade.
  - **Tradutor Estrutural Zabbix → Português (`POST /api/triggers/translate`):** decompõe sintaticamente expressões de problema e recuperação em explicação clara, riscos de falso positivo e comandos Cisco correlatos.
  - **Gestão em Linguagem Natural com Inferência Automática de LLD (`POST /api/triggers/propose` + `/confirm`):** transforma pedidos em português simples em propostas válidas de *Trigger Normal* ou *Trigger Prototype (LLD)* sem exigir memorização de macros.

---

## 2. Governança e Pilares de IA Responsável (Seção 7 do Edital)

### 2.1 Privacidade, Proteção de Dados e LGPD
- **Anonimização Determinística por Requisição (`backend/app/anonymize.py`):** antes de qualquer chamada ao provedor de IA, endereços IP (`10.x.x.x`), endereços MAC e hostnames são substituídos por marcadores efêmeros (`IP_1`, `MAC_1`, `HOST_1`). O dicionário de restauração existe **exclusivamente na memória daquela requisição** e é descartado ao término da resposta.
- **Minimização de Dados:** apenas agregados consolidados e trechos técnicos do RAG são enviados ao LLM; séries brutas completas e descrições livres não confiáveis nunca entram no prompt.
- **Isolamento de Credenciais (BYOK e Notificações):** chaves de API de provedores de IA (`X-LLM-Api-Key`), tokens de bot do Telegram e URLs de webhook ficam armazenados apenas no `sessionStorage` do navegador do operador, nunca são gravados em disco, banco de dados ou logs do servidor.
- **Base Legal e Finalidade (LGPD — Lei nº 13.709/2018):** o sistema processa estritamente telemetria técnica de ativos de infraestrutura de rede (sem dados pessoais sensíveis de usuários finais), operando sob o princípio da necessidade e segurança por padrão (*Privacy by Design*).

### 2.2 Segurança da Informação e Mitigação de Ameaças
- **Defesa contra Prompt Injection:**
  - `structured_context()` em `backend/app/diagnose.py` descarta descrições livres e aceita apenas identificadores tipados e validados por regex/IP.
  - Prompts de sistema isolam explicitamente telemetria e consultas como **dados não confiáveis**, instruindo o modelo a ignorar ordens embutidas.
  - Validação estrita do JSON de saída com Pydantic (`extra="forbid"`).
- **Allowlist Estrita de Comandos Read-Only:**
  - **Cisco IOS CLI (`SAFE_CISCO_SHOW_RE`):** apenas comandos de leitura `show ...` homologados passam livres; qualquer encadeamento (`;`, `|`, `&`, `$`) ou comando de alteração de configuração é automaticamente comentado com `! [BLOQUEADO]` / `! [REVISE]`.
  - **PowerShell (`SAFE_READS`):** apenas `Get-NetAdapterStatistics` permanece ativo; demais linhas são comentadas automaticamente.
  - **Nenhuma execução remota automática:** o sistema atua 100% em modo consultivo.
- **Proteção Anti-SSRF (Server-Side Request Forgery):**
  - Provedores de IA no modo BYOK passam por allowlist fechada de domínios HTTPS oficiais (`LLM_PROVIDER_ALLOWLIST`: GroqCloud, OpenAI, OpenRouter e Google Gemini).
  - Notificações externas (`backend/app/notifications.py`) aceitam exclusivamente endpoints HTTPS oficiais do Telegram, Discord, Slack e Microsoft Teams.
- **Supervisão Humana Obrigatória (*Human-in-the-Loop*):** toda criação, silenciamento ou remoção de trigger Zabbix via IA gera primeiro uma proposta revisável (`proposal_id`), sendo aplicada no catálogo somente após confirmação explícita do operador (`POST /api/triggers/confirm`).

### 2.3 Ética, Mitigação de Viés e Limites Operacionais
- **Postura Consultiva e Recusa Honesta:** o agente apresenta hipóteses priorizadas — nunca certeza absoluta de causa raiz. Quando a base documental não oferece respaldo, o modelo é instruído e validado a retornar `refused: true` sem fabricar recomendações.
- **Alertas sobre Ambiguidade de Métricas:** o sistema explicita que `in_errors` é um contador genérico (não comprova isoladamente erro físico de CRC) e que `broadcast_pps` elevado não comprova isoladamente loop de Camada 2 sem verificação complementar no switch.
- **Transparência sobre Simulação vs. Produção:** o parque de 12 switches do MVP C3 utiliza um provedor reprodutível de telemetria (`SandboxTelemetryProvider`) com injeção controlada de dados sujos, abstraído pela interface `TelemetryProvider`. O conector `ZabbixTelemetryProvider` (`[C3-S4]`) liga a mesma análise a um Zabbix real via API JSON-RPC; o deploy público permanece em Modo Sandbox por padrão e a fonte ativa é sempre exibida na interface.

### 2.4 Sustentabilidade de Custos e Governança de Tokens
- **Arquitetura Econômica (1 LLM + Workers Determinísticos em Python):** em vez de múltiplos agentes conversando entre si ou de enviar janelas brutas de 48h ao LLM, o Python executa a coleta, o saneamento e o cálculo de estatísticas, reduzindo drasticamente o volume de tokens por consulta.
- **Cache de Verificação de Modelo (`LLM_MODEL_CACHE_TTL_SECONDS`):** evita requisições redundantes ao endpoint `/models` a cada diagnóstico (TTL padrão de 600s).
- **Observabilidade e Controle de Orçamento (`IA & Tokens`):** a interface dedica uma aba completa para monitoramento em tempo real de tokens de entrada/saída por chamada, distribuição por módulo, latência média e barra de progresso frente à meta diária configurável pelo usuário.
- **Multi-Provedor com Descoberta Dinâmica (BYOK):** permite alternar sem custo de *lock-in* entre tiers gratuitos (GroqCloud, Google Gemini, OpenRouter) ou contas corporativas (OpenAI), listando dinamicamente os modelos ativos na API do usuário com recomendação orientada a custo/desempenho.

---

## 3. Evidências de Validação Automatizada (Estado Atual — Bloco 1)

| Verificação | Comando | Resultado |
|---|---|---|
| Suíte Backend (ML PI III, RAG, Cisco CLI, Triggers/LLD, Chat Tool Calling, BI, Notificações, BYOK/Tokens) | `pytest -q` (em `backend/`) | **95 passed** (100% offline, sem dependência de chave externa) |
| Build de Produção Frontend (Next.js 16 + Turbopack) | `npm run build` (em `frontend/`) | **Passou sem erros** (estático + rotas de proxy `/api/*`) |
| Rastreabilidade de Prompts (Seção 11 do Edital) | `docs/prompts/` | Todos os prompts do C2 e das Etapas 1 a 6 do C3 registrados |
| Eval C3 Ampliado (chamadas reais ao LLM) | `uv run python ../evals/run.py` (em `backend/`) | 25 casos; métricas finais em [`evals/resultados-c3.md`](../evals/resultados-c3.md) (resultado C2 preservado em `evals/resultados.md`) |

### 3.1 Evidências do Bloco 2 (Samuel)

| Verificação | Comando / Arquivo | O que comprova |
|---|---|---|
| Regras preventivas de mau contato `[C3-S1]` | `backend/tests/test_rules.py` (13 casos de teste) | 3 quedas sem CRC alertam; 1 queda em porta crítica gera prioridade máxima; 1 queda isolada em porta comum não gera falso positivo; janela e limiar configuráveis via `GET/PUT /api/rules` |
| Integração contínua `[C3-S1]` | `.github/workflows/ci.yml` | `uv sync` + `pytest` e `npm ci` + `npm run build` a cada push/PR (aba *Actions* do GitHub) |
| Upload de dados próprios `[C3-S2]` | `backend/tests/test_upload.py` (20 casos de teste) | CSV/JSON de 6 e 15 colunas, CSV malformado → `422`, dados sujos sem alarme falso e IP/MAC/hostname de log colado nunca enviados à LLM |
| Conector Zabbix Real `[C3-S4]` | `backend/tests/test_zabbix.py` (Zabbix simulado com `httpx.MockTransport`) | `history.get` (≤ 3h), `trend.get` (> 3h), `problem.get`, `trigger.get` e `event.get` mapeados para os mesmos workers do sandbox; timeout/erro do Zabbix → `502` sem vazar o token; webhook `200`, `401` (segredo) e `422` (payload inválido) |
| Eval C3 `[C3-S2]` | `evals/casos.json` + `evals/run.py` | Casos novos: 3 amostras reais do PI III, 2 cenários normais, dados sujos, mau contato preventivo, tradução de trigger, Chat com Tool Calling e 2 novas variações de prompt injection |

#### Leitura dos resultados do Eval C3

Os números consolidados (acerto do diagnóstico, citação válida, robustez, tokens e erros) são gerados pelo `evals/run.py` com chamadas reais ao provedor de IA e ficam registrados em `evals/resultados-c3.md`, que é a fonte oficial desta seção. Resultados baixos e falhas são preservados no relatório, sem edição manual.
