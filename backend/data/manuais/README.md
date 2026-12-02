# Base documental do protótipo

Quatro documentos primários públicos, conferidos em 30/10/2026. Os arquivos JSON guardam **sínteses originais em português por seção**, não cópias integrais dos manuais. `excerpt` identifica essa natureza para a pessoa que recebe o diagnóstico.

| Arquivo | Documento público | Seções utilizadas |
|---|---|---|
| rfc2863.json | [RFC 2863 — Interfaces Group MIB](https://www.rfc-editor.org/rfc/rfc2863) | Estado operacional/última mudança, descartes/capacidade, broadcast |
| rfc3635.json | [RFC 3635 — Ethernet-like Interface Types](https://www.rfc-editor.org/rfc/rfc3635) | Erros FCS e agregação de ifInErrors |
| cisco-portas.json | [Cisco — Troubleshoot Switch Port and Interface Problems](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-6500-series-switches/12027-53.html) | Cabos e conexões; tabela de contadores CRC, FCS, ignored e descartes |
| microsoft-netadapter.json | [Microsoft Learn — Get-NetAdapterStatistics](https://learn.microsoft.com/en-us/powershell/module/netadapter/get-netadapterstatistics?view=windowsserver2025-ps) | Description / Examples |

## Recuperação

TF-IDF e similaridade de cosseno, sem serviço remoto. O texto da seção e a síntese compõem o índice. Palavras funcionais frequentes em português e inglês são removidas para que expressões como “de”, “qual” e “para” não criem afinidade artificial com consultas de outro domínio. Retornam até quatro seções com similaridade acima de `RAG_MIN_SCORE` (padrão 0,12). Sem trecho suficiente, o pipeline recusa antes de chamar Groq. O score mede afinidade textual; não é uma probabilidade da causa da falha.

## Limitações

- O corpus é curto e curado para os quatro cenários da C2. Não cobre todas as plataformas ou falhas de rede. A recuperação lexical pode perder sinônimos ou aceitar uma consulta ambígua que compartilhe termos técnicos.
- RFCs descrevem contadores, não confirmam a causa física. `ifInErrors` não comprova CRC; descartes não comprovam saturação; broadcast alto não comprova loop. Diagnósticos devem ser hipóteses a confirmar.
- O guia Cisco trata equipamentos e comandos específicos; sua interpretação não torna esses comandos universais para outros fabricantes.
- `Get-NetAdapterStatistics` consulta o host Windows onde roda. Não consulta automaticamente as portas de um switch remoto e não substitui SNMP.
- A API não baixa páginas no atendimento. As URLs fornecem rastreabilidade da curadoria; título, seção e trecho apresentados vêm sempre deste corpus local. Conteúdo gerado não pode substituir as fontes por outras citações.
