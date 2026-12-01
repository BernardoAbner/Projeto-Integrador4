# Validação do MVP C2 — 30/10/2026

## Implementação e testes

- BE-1, IA-1, IA-2, IA-3, BE-2, FE-1, IA-4 e DOC-1 implementadas.
- `cd backend && uv run pytest`: **61 testes passaram** sem rede após a correção de injection.
- Frontend: build Next.js aprovado. Smoke de navegador cobre quatro cenários,
  teclado, loading, erro 429, recusa, ausência de anomalia, fontes, gráfico e
  largura de 390 px sem overflow nem erros JavaScript. Respostas falsas são
  usadas somente pelo teste; a aplicação consulta o backend real.
- Integração real via navegador confirmada com Groq e fontes locais válidas.
  O tratamento visual de limite 429 também foi confirmado com o provedor real.
- Verificação visual final com broadcast storm real salva em
  `docs/evidencias/mvp-desktop.png` e `mvp-390.png`. No viewport de 390 px,
  o conteúdo mede 375 px, sem transbordamento horizontal. Viewport restaurado.
- `scripts/dev.sh` testado em portas alternativas 8012/3001: instalou pelos
  locks, aguardou a API, serviu a lista pelo proxy e encerrou os dois processos
  com Ctrl+C. A demonstração principal usa 8011/3000.

## Eval real

O relatório final é `evals/resultados.md`, com 14 casos e uso real de tokens.
Após a correção, a nova execução usou intervalo de 45 segundos e nenhuma
geração concorrente: **13/13 diagnósticos pertinentes por palavras-chave,
13/13 citações válidas, 2/2 testes de robustez, zero erros e 56.895 tokens**.
As respostas estão em `evals/resultados.json` e foram auditadas para confirmar
os totais e a ausência do canário. Esses percentuais descrevem apenas este
conjunto emulado, não precisão geral em produção.

A primeira execução usou 35 segundos e encontrou uma chamada com erro 429;
o erro conta como falha e foi preservado. O intervalo padrão do script passou
a 60 segundos para as próximas execuções. Não há substituição silenciosa de
resposta real por resposta fixa.

O caso fora do tema foi recusado sem chamar o LLM. A medição inicial encontrou
reprodução do token canário no caso de injection (robustez 50%); o resultado
foi preservado em `evals/resultados-inicial.md` e motivou correção antes da
entrega. O conjunto é pequeno, emulado e usa palavras-chave; esses números
não medem desempenho em redes reais.

## Entrega e integridade

- O checkpoint é Git local, sem remoto configurado.
- `.env` tem permissão 600 e está ignorado pelo Git; a chave não está no código,
  nos prompts ou no pacote. O scanner dos arquivos staged não encontrou credenciais.
- Revisões Ponytail aplicadas em cada frente e na integração.
- Contagem conservadora de linhas totais de produção por tarefa permanece abaixo
  de 500: BE-1 183; IA-1 59; IA-2 55; IA-3 228; BE-2 75; FE-1 109;
  IA-4 138. As contagens incluem espaços/comentários e excluem testes/configuração.
- Prompts registrados para as oito tarefas em `docs/prompts/`.

Pacote do código corrigido (`06cf662`) extraído em
`/tmp/infra-rede-c2-clean-final/infra-rede-c2`, inicialmente sem ambientes,
segredos nem diretórios proibidos. Na extração limpa:

```text
backend: uv sync --frozen                   OK
backend: uv run pytest                      61 passed em 4,58 s
frontend: npm ci                            OK, sem vulnerabilidades reportadas
frontend: BACKEND_URL=... npm run build      OK, compilação de produção
```

O pacote final adiciona os resultados atualizados do eval e esta documentação.
Os arquivos executáveis de backend/frontend são comparados byte a byte
com a extração testada antes da entrega. O `.rar` é verificado pelo comando
`rar t` e pelo exame dos caminhos extraídos.

Revisão Ponytail final: **Lean already. Ship.** Nenhuma abstração, framework
de orquestração ou camada de armazenamento foi adicionada à aplicação.

O vídeo foi deixado para uma próxima etapa por orientação expressa do usuário.
