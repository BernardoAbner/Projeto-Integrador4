# Front-end — Rede Clara

Interface original em português do protótipo C2. Node.js 20.9 ou superior.

Com o backend FastAPI em execução na porta 8000:

```sh
cd frontend
npm install
npm run dev
```

Abra http://localhost:3000. Selecione um dos quatro cenários e clique em **Gerar diagnóstico**. A resposta exibe telemetria, pontos anômalos, origem real do detector, diagnóstico, fontes expansíveis e script PowerShell. A aplicação apenas mostra o script.

`npm run build` verifica a compilação. `npm start` serve a versão compilada.

As chamadas usam `/api/scenarios` e `/api/diagnose` no mesmo domínio. O Next encaminha `/api/*` para `http://127.0.0.1:8000`; não é necessário configurar CORS. Para outro backend, inicie com `BACKEND_URL=http://host:porta npm run dev` (ou defina a variável antes de compilar a versão de produção). A chave Groq fica somente no backend.

O contrato C2 reúne métricas e diagnóstico na mesma chamada; portanto, o gráfico aparece quando a análise termina. Até lá, a área de espera é ilustrativa e não representa telemetria coletada. O seletor de métricas permite conferir tráfego, erros, descartes, broadcast e estado do link. O score é mostrado como índice, não como probabilidade de acerto.

A página usa controles nativos, foco visível, link para pular o cabeçalho, regiões de status e erro, gráfico SVG com descrição acessível e layout adaptável a 390 px. A recusa documental não apresenta passos ou script.

O smoke test de navegador está em `tests/smoke.mjs`. Com o front rodando, execute `node tests/smoke.mjs` em um ambiente com Playwright disponível; alternativamente, aponte `PLAYWRIGHT_MODULE` ao módulo `playwright/index.mjs` já instalado. Ele intercepta a API somente no navegador de teste, cobrindo os quatro cenários, teclado, loading, 429, recusa, ausência de anomalia e largura de 390 px. Produção sempre consulta a API configurada.
