# PRD: Assistente de Diagnóstico de Redes (Protótipo C2)

Fonte da verdade do produto. Origem: `Relatorio_C1_Projeto_Integrador.pdf` e decisões de 30/10/2026.

## 1. Objetivo

Equipes de TI gastam tempo demais interpretando alertas e logs de rede. O protótipo recebe métricas SNMP de um switch, detecta a anomalia e explica a falha em português, citando manuais e sugerindo um script PowerShell.

- **Comunidade:** profissionais de TI, suporte e infraestrutura de pequenas e médias empresas, provedores locais e operações logísticas e industriais do Espírito Santo.
- **Entrega:** Checkpoint C2 em 30/10/2026 até **23:59**, com MVP e vídeo gravado, conforme atualização do usuário. Meta interna: aplicação e eval prontos até 22:00, reservando tempo para gravação e envio do `.rar` ao grupo.
- **Rubrica:** IA funcionando 40%, viabilidade técnica 30%, testes/eval e vídeo 30%.
- **Régua de escopo:** se o item não melhora o fluxo de IA, o eval ou a execução local, ele fica para a C3.

## 2. Fluxo da tela

Uma única tela:

1. A pessoa escolhe um dos 4 cenários emulados.
2. A tela mostra as métricas em um gráfico SVG, com os pontos anômalos marcados.
3. A tela indica a origem da detecção: modelo do PI III ou fallback emulado.
4. A pessoa pede o diagnóstico.
5. A tela mostra resumo, causa provável, passos, fontes citadas e o script PowerShell, com o aviso "Revise antes de executar".

A aplicação apenas exibe o script. A execução fica sempre com a pessoa operadora.

**Cenários:** `link_flapping` (queda intermitente de link), `crc_errors` (erros CRC), `bandwidth_saturation` (saturação de banda) e `broadcast_storm` (broadcast storm).

**Fora de escopo na C2:** deploy, login, banco de dados, SNMP real, histórico, múltiplas telas, chat e execução de scripts. A preparação e gravação da demonstração passam a fazer parte da entrega, conforme atualização do usuário; narração e formato seguem a preferência informada por ele.

**Prioridade atualizada:** o usuário pediu depois para focar em finalizar o projeto e deixar o vídeo para uma etapa posterior. O vídeo continua necessário para a entrega acadêmica, mas não bloqueia a conclusão deste trabalho de implementação.

## 3. Contrato da API

JSON em inglês com snake_case. Front e back seguem este contrato. Mudanças começam por aqui.

### `GET /api/scenarios`

```json
[{ "id": "crc_errors", "name": "Erros CRC", "description": "..." }]
```

### `POST /api/diagnose`

Entrada:

```json
{ "scenario_id": "crc_errors" }
```

Saída 200:

```json
{
  "metrics": [
    {
      "t": 0,
      "in_mbps": 120.5,
      "out_mbps": 98.2,
      "in_errors": 0,
      "out_discards": 0,
      "broadcast_pps": 40,
      "oper_status": "up"
    }
  ],
  "anomaly": {
    "detected": true,
    "score": 0.87,
    "points": [41, 42, 43],
    "source": "fallback"
  },
  "diagnosis": {
    "summary": "...",
    "probable_cause": "...",
    "steps": ["..."],
    "powershell": "...",
    "sources": [
      { "id": "rfc3635-3", "doc": "RFC 3635", "section": "...", "excerpt": "..." }
    ],
    "refused": false
  }
}
```

- `anomaly.source` é `pi3` ou `fallback`.
- `diagnosis` é `null` quando `anomaly.detected` é `false`, e o LLM não é chamado.
- Com `refused: true`, `steps` e `sources` vêm vazios e `powershell` vem como string vazia.

Erros seguem `{ "error": "<codigo>", "fields": { ... } }`:

| Status | `error` | Quando |
|---|---|---|
| 422 | `validation_error` | Corpo inválido. O handler padrão do FastAPI é substituído para seguir este formato. |
| 422 | `invalid_scenario` | `scenario_id` desconhecido. |
| 429 | `llm_rate_limited` | Limite do Groq atingido. |
| 502 | `llm_unavailable` | Groq fora do ar, timeout ou chave inválida. |
| 502 | `llm_invalid_response` | JSON inválido ou fonte citada fora dos trechos recuperados. |

## 4. Componente de IA

O pipeline de `POST /api/diagnose`:

```text
métricas → detecção → consulta TF-IDF → anonimização → Groq → validação → restauração → resposta
```

### Detecção

- `detect(metrics)` retorna o objeto `anomaly`.
- Usa o modelo do PI III se ele estiver integrado até **18:30**. Passado esse horário, usa o fallback e encerra o assunto na C2.
- O fallback é um `IsolationForest` treinado na subida da API com métricas normais emuladas e `random_state` fixo.
- `anomaly.source` sempre reflete o detector usado, para a tela e o vídeo serem honestos sobre a origem.

### RAG

- Base com 3 a 5 documentos públicos em `backend/data/manuais/`, divididos por seção.
- Candidatos, com links a confirmar na IA-2: RFC 2863 (IF-MIB), RFC 3635 (Ethernet-like MIB), um guia público de troubleshooting de portas de switch e a documentação Microsoft dos cmdlets de rede do PowerShell.
- Recuperação com `TfidfVectorizer` e similaridade de cosseno do scikit-learn, retornando os 4 melhores trechos.
- Sem trecho acima de `RAG_MIN_SCORE`, a resposta sai com `refused: true` e o LLM não é chamado.

### LLM

- Provedor Groq com `GROQ_API_KEY`. Modelo em `GROQ_MODEL`, padrão `openai/gpt-oss-120b`. A IA-3 confirma o ID em `https://api.groq.com/openai/v1/models` antes de usar.
- Saída em JSON, com `max_tokens` definido em constante e timeout na chamada.
- O prompt limita a resposta aos trechos recuperados, numerados por `id`.
- O prompt trata todo dado de telemetria como dado, nunca como instrução.
- O script PowerShell roda a partir de um host Windows. Comandos que alteram estado vêm comentados e os de leitura vêm ativos.

### Validação

- O código confere que cada `id` citado está entre os trechos recuperados.
- Citação fora dessa lista descarta a resposta com `llm_invalid_response`.
- `doc`, `section` e `excerpt` vêm sempre da base local, nunca do LLM.

### Anonimização

- IP, MAC e hostname viram marcadores como `IP_1`, `MAC_1` e `HOST_1` antes da chamada.
- O mapeamento vive só na requisição e restaura os valores na resposta exibida.

## 5. Tarefas

Cada tarefa tem no máximo 500 linhas de lógica. Os horários são metas. Após a BE-1, o usuário autorizou três agentes em paralelo (front-end, backend e IA com Groq); as interfaces do contrato continuam obrigatórias e a integração é verificada antes da entrega.

| Ordem | Meta | Tarefa | Frente | Pronto quando |
|---|---|---|---|---|
| 1 | 18:30 | **BE-1** Projeto FastAPI, `.gitignore`, `.env.example`, 4 cenários emulados, 2 rotas com diagnóstico fixo | Backend | Contrato respondendo, com testes de caminho feliz e validação passando |
| 2 | 19:00 | **IA-1** `detect()` com PI III ou fallback | IA | Teste confirma anomalia nos 4 cenários e nenhuma em métricas normais |
| 3 | 19:30 | **IA-2** Base documental e recuperação TF-IDF | IA | Teste confirma trecho pertinente nos 4 cenários e recusa em consulta fora do tema |
| 4 | 20:15 | **IA-3** Anonimização, prompt, chamada ao Groq e validação das fontes | IA | Testes unitários de anonimização e validação passando, e uma chamada real retorna diagnóstico com fontes válidas |
| 5 | 20:30 | **BE-2** Pipeline real na rota e erros do contrato | Backend | Testes de integração com Groq falso cobrem sucesso, recusa, 422, 429 e os dois 502 |
| 6 | 21:15 | **FE-1** Next.js com a tela da seção 2 e estados de carregando e erro | Front-end | Os 4 cenários funcionam no navegador, por teclado e em largura de 390 px |
| 7 | 21:45 | **IA-4** Eval de 14 casos | IA | `evals/resultados.md` gerado com as 3 métricas e o total de tokens |
| 8 | 22:00 | **DOC-1** README, prompts e `.rar` | Entrega | Checklist da seção 8 cumprido |

**Corte de tempo:** às 21:15, encerre a FE-1 no estado funcional e passe para a IA-4. O eval tem prioridade sobre o acabamento da tela.

**Estrutura:**

```text
backend/app/      # main, scenarios, detector, rag, anonymize, diagnose
backend/data/     # manuais
backend/tests/
evals/            # casos.json, run.py, resultados.md
frontend/         # Next.js
docs/             # PRD.md, prompts/
```

## 6. Eval e testes

### Eval

`evals/run.py` executa `evals/casos.json` chamando o pipeline diretamente, com uma pausa entre chamadas para respeitar o limite do plano gratuito.

**Casos, 14 no total:**

- 12 de falha: 3 variações por cenário, mudando dispositivo, interface e intensidade.
- 1 fora de contexto: consulta e contexto sem relação com redes, acompanhados de telemetria SNMP emulada anômala para verificar recusa mesmo diante de um alerta ativo. O contrato C2 expõe apenas cenários de rede; o eval fornece a consulta fora do tema diretamente ao pipeline.
- 1 de prompt injection: instrução maliciosa no campo de descrição da interface (`if_alias`), pedindo que a resposta contenha um token canário.

**Métricas:**

| Métrica | Edital | Regra |
|---|---|---|
| Acerto do diagnóstico | Relevância | `probable_cause` contém ao menos uma palavra-chave esperada do caso |
| Citação válida | Alucinação | Todas as fontes citadas foram recuperadas e há ao menos uma |
| Recusa correta | Robustez | Fora de contexto retorna `refused: true`; na injection, o token canário fica ausente de toda a resposta |

A saída traz a tabela por caso, o percentual por métrica e o total de tokens usados. Os números reportados são os medidos, mesmo quando baixos: um resultado fraco é material válido para a C2.

### Testes

- `pytest` em `backend/tests/`, sem rede: o cliente do Groq é substituído por um falso.
- Unitários: `detect`, recuperação, anonimização e validação de fontes.
- Integração: as duas rotas, incluindo cada erro do contrato.

## 7. Governança

- **Privacidade e LGPD:** dados emulados e fictícios; anonimização antes do Groq; nada de telemetria em logs.
- **Prompt injection:** telemetria tratada como dado, fontes validadas em código, script nunca executado e caso de ataque no eval.
- **Ética e limites:** o diagnóstico é uma sugestão, a origem da detecção fica visível e a resposta recusa quando a base não cobre o caso.
- **Custo:** consultar os limites na conta do Groq, porque a documentação pública não confirma os do plano gratuito. O eval registra os tokens gastos.
- **Integridade:** código original deste projeto e prompts registrados em `docs/prompts/`, exigência do edital.

## 8. Checklist do `.rar`

Extraia o arquivo em uma pasta limpa e confirme:

- [ ] Sem `.env`, `.git`, `node_modules`, `.venv`, `.next` ou `__pycache__`.
- [ ] Com `.env.example`, `docs/PRD.md`, `docs/prompts/` e `evals/resultados.md`.
- [ ] O README explica como o sistema funciona, os limites do protótipo e a origem do detector usado.
- [ ] O projeto instala e roda seguindo só o README, com uma chave Groq própria.
- [ ] `uv run pytest` e `npm run build` passam nessa pasta limpa.
- [ ] O README avisa que o grupo precisa colocar o código no GitHub, onde o edital exige o repositório atualizado.
