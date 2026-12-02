# Rede Clara — Assistente de Diagnóstico de Redes

Aplicação do Projeto Integrador IV (FAESA 2026/2) para observabilidade e diagnóstico assistido por IA de redes corporativas/industriais (foco em switches Cisco IOS + Zabbix).

## Documentação e Rastreabilidade

- **Roteiro de entregas e commits da C3 (para avaliação):** [`docs/ROTEIRO_C3.md`](docs/ROTEIRO_C3.md)
- **Plano técnico e divisão de tarefas C3:** [`docs/Plano_Divisao_C3_Rede_Clara.md`](docs/Plano_Divisao_C3_Rede_Clara.md) ([`.docx`](docs/Plano_Divisao_C3_Rede_Clara.docx))
- **Backlog e Roadmap:** [`docs/BACKLOG.md`](docs/BACKLOG.md)
- **PRD e contrato da API:** [`docs/PRD.md`](docs/PRD.md)
- **Relatório C1:** [`docs/Relatorio_C1_Projeto_Integrador.pdf`](docs/Relatorio_C1_Projeto_Integrador.pdf)
- **Validação e Eval:** [`docs/VALIDACAO.md`](docs/VALIDACAO.md) · [`evals/resultados.md`](evals/resultados.md)
- **Registro de prompts de IA (Seção 11 do Edital):** [`docs/prompts/`](docs/prompts/)

## Executar

Pré-requisitos: Python 3.11+, `uv`, Node.js 20.9+ e npm. É necessária conexão com
a internet e uma chave Groq própria para o diagnóstico com IA.

Na raiz do projeto:

```sh
cp .env.example .env
# Edite .env e preencha GROQ_API_KEY. Não compartilhe esse arquivo.
bash scripts/dev.sh
```

Abra `http://localhost:3000`. O script instala as dependências pelo lock,
inicia a API em `http://127.0.0.1:8011` e configura o proxy do front.
`Ctrl+C` encerra a aplicação e a API iniciada pelo script. Os logs da API
ficam em `.logs/backend.log`, sem registrar a telemetria enviada ao provedor.
Para usar outras portas: `API_PORT=8012 WEB_PORT=3001 bash scripts/dev.sh`.

Selecione um dos quatro cenários e clique em **Gerar diagnóstico**. A tela
mostra o gráfico com pontos anômalos, a origem da detecção, a causa provável,
os passos sugeridos, as fontes e o PowerShell. É possível trocar a métrica
exibida e abrir cada referência. O script só é exibido; nunca é executado.

### Executar manualmente

Exporte o `.env` na raiz antes de iniciar a API:

```sh
set -a
. ./.env
set +a
cd backend
uv sync
uv run fastapi dev app/main.py --port 8011
```

Em outro terminal:

```sh
cd frontend
npm ci
BACKEND_URL=http://127.0.0.1:8011 npm run dev
```

Documentação interativa da API: `http://localhost:8011/docs`.
`GET /api/scenarios` lista os cenários e `POST /api/diagnose` recebe
`{"scenario_id":"crc_errors"}`. Contrato completo em `docs/PRD.md`.

## Testes, build e avaliação

```sh
cd backend
uv run pytest
cd ../frontend
BACKEND_URL=http://127.0.0.1:8011 npm run build
# Para servir o build: npm start
```

Na raiz, com `.env` exportado como acima, execute o eval real:

```sh
PYTHONPATH=backend uv run --project backend python evals/run.py
```

São 14 casos: 12 variações dos quatro cenários, uma consulta fora de contexto e
uma tentativa de prompt injection. `evals/resultados.md` registra os resultados
medidos, os erros e o uso de tokens. O eval faz chamadas reais e consome a cota
da chave configurada. O intervalo padrão é de 60 segundos; `--pause 90` aumenta a pausa e
`--case crc_errors_1 --output /tmp/verificacao.md` executa só um caso.
Os testes automatizados usam um cliente Groq falso e não precisam de chave nem rede.

O arquivo JSON ao lado do relatório guarda as respostas do conjunto fictício para
auditoria. `evals/resultados-inicial.md` preserva a primeira medição, que identificou
uma falha de injection e motivou o descarte de descrições livres antes da chamada ao LLM.

## Arquitetura e limites

```text
Next.js → FastAPI → métricas emuladas → IsolationForest
                   → TF-IDF (até quatro trechos) → anonimização
                   → Groq → validação das fontes → restauração → tela
```

- As métricas são fictícias: não há coleta SNMP real nem conexão com equipamentos.
- O detector é um **fallback IsolationForest**, treinado com dados normais emulados
  e semente fixa na inicialização. O modelo do PI III não está integrado.
- A base contém sínteses em português de documentos públicos oficiais; links e
  seções de origem ficam em `backend/data/manuais/README.md`. A resposta pode
  recusar quando não encontra suporte suficiente.
- IDs citados são validados em código. Documento, seção e trecho vêm da base local,
  nunca de texto inventado pelo LLM. Uma citação válida não comprova a causa real.
- IP, MAC e hostnames são substituídos por marcadores antes da chamada ao Groq.
  O mapeamento existe somente na requisição. Não use telemetria sensível real no protótipo.
- O PowerShell é uma sugestão para revisão humana em um host Windows; consultas
  desse host não equivalem a consultar o switch. Comandos fora da lista de leitura
  permitida ficam comentados.
- Não há login, histórico, banco, deploy ou execução de comandos. A aplicação
  é destinada à demonstração local. O score não é uma probabilidade calibrada.
- `in_errors` é um contador genérico: não prova CRC. Broadcast alto não prova loop.

Groq: modelo configurável por `GROQ_MODEL`, padrão `openai/gpt-oss-120b`;
timeout e limite de tokens definidos no módulo `diagnose.py`. Erros 429 e 502
são mostrados na tela; confira a chave, a conexão e a cota da sua conta se ocorrerem.

## Entrega

O `.rar` deve conter código, locks, documentação, prompts e resultados do eval;
nunca `.env`, `.git`, `node_modules`, `.venv`, `.next` ou caches. O vídeo pode
ser gravado com a aplicação em execução após verificar os quatro cenários.

Para gerar novamente após um checkpoint Git, com `rar` instalado:

```sh
bash scripts/package.sh
```
## Video demonstrativo do youtube


https://youtu.be/MBd1TQfDwa4

O arquivo sai em `dist/`, identificado pelo commit. O script empacota somente
arquivos versionados e verifica a integridade do arquivo gerado.

**O grupo precisa colocar o código no GitHub**, onde o edital exige o repositório
atualizado. Este workspace usa Git somente local e não publica nem envia arquivos
automaticamente. Os prompts de implementação ficam em `docs/prompts/`.
