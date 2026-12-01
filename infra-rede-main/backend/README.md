# Backend — detector e pipeline RAG/Groq

Na raiz, copie `.env.example` para `.env`, preencha `GROQ_API_KEY` e exporte:

```sh
set -a
. ./.env
set +a
cd backend
uv sync
uv run pytest
uv run fastapi dev app/main.py
```

API em `http://localhost:8000`; contrato interativo em `http://localhost:8000/docs`.

```sh
curl http://localhost:8000/api/scenarios
curl -X POST http://localhost:8000/api/diagnose \
  -H 'Content-Type: application/json' \
  -d '{"scenario_id":"crc_errors"}'
```

As 60 amostras são fictícias e reproduzíveis, de uma porta de 1 Gbps. `t`
indica segundos; `in_errors` e `out_discards` são contadores acumulados;
`broadcast_pps` é uma taxa por segundo. A falha ocorre entre 20 e 34.

O modelo PI III não foi integrado. `source: "fallback"` informa honestamente
que o detector é um IsolationForest treinado na subida da API somente com
normais emuladas, com semente 42. Os contadores viram incrementos antes da
inferência, inclusive quando há reset. O limiar é calibrado com a linha normal
do emulador e uma margem; não foi validado para dados SNMP reais. O score é a
intensidade de isolamento, não uma probabilidade de falha.

O pipeline segue métricas → detecção → recuperação TF-IDF → anonimização →
Groq → validação de citações → restauração. Sem anomalia, `diagnosis` é `null`
e o LLM não é chamado. Sem cobertura documental, `refused: true` mantém
`steps`, `sources` e `powershell` vazios. O PowerShell é apenas exibido;
revise antes de executar. Comandos que alteram estado são comentados.

Erros seguem `{ "error": "...", "fields": { ... } }`: 422 para validação ou
cenário desconhecido; 429 para limite Groq; 502 para indisponibilidade,
timeout/chave inválida ou resposta inválida/fontes não recuperadas. Os testes
substituem o provedor e não fazem chamadas de rede. A execução real exige
chave própria e acesso à internet.

`app.pipeline.run_pipeline(metrics, *, context=None, query=None, usage=None)`
também serve ao eval. `context` pode conter `device`, `ip`, `mac`, `interface`
e `if_alias`; `usage` recebe consumo de tokens e IDs recuperados por requisição.
A rota pública aceita somente `scenario_id`, conforme `docs/PRD.md`.
