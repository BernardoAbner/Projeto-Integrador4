# Base documental do Rede Clara (Especialista Cisco IOS + Zabbix)

Sete documentos técnicos públicos sintetizados em português por seção (nunca cópias integrais). O campo `excerpt` identifica essa natureza e garante rastreabilidade local sem acesso remoto em tempo de execução.

| Arquivo | Documento público | Seções utilizadas |
|---|---|---|
| `rfc2863.json` | [RFC 2863 — Interfaces Group MIB](https://www.rfc-editor.org/rfc/rfc2863) | Estado operacional, descartes/capacidade, broadcast |
| `rfc3635.json` | [RFC 3635 — Ethernet-like Interface Types](https://www.rfc-editor.org/rfc/rfc3635) | Erros FCS e agregação de `ifInErrors` |
| `cisco-portas.json` | [Cisco — Troubleshoot Switch Port and Interface Problems](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-6500-series-switches/12027-53.html) | Cabos/conexões, CRC/FCS, ignored e descartes |
| `cisco-ios-cli.json` | [Cisco IOS — Command Reference Catalyst](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-9/command_reference/b_179_9200_cr.html) | Comandos CLI somente leitura (`show interfaces`, `show logging`, `show spanning-tree`, `show storm-control`, `show mac address-table`) |
| `cisco-envmon-cpu.json` | [Cisco IOS — Saúde de Hardware, CPU, Memória e Negociação](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/216145-troubleshoot-high-cpu-utilization-on-cat.html) | CPU/memória, sensores `CISCO-ENVMON-MIB`, queda de velocidade/half-duplex e reboots |
| `zabbix-cisco-template.json` | [Zabbix — Template Oficial Cisco IOS by SNMP](https://www.zabbix.com/integrations/cisco) | Funções de expressão Zabbix, macros/histerese e detecção preventiva de flapping |
| `microsoft-netadapter.json` | [Microsoft Learn — Get-NetAdapterStatistics](https://learn.microsoft.com/en-us/powershell/module/netadapter/get-netadapterstatistics?view=windowsserver2025-ps) | Verificação complementar em host Windows |

## Recuperação e Limitações

- Índice local via `TfidfVectorizer` + similaridade de cosseno (até 4 seções acima de `RAG_MIN_SCORE`, padrão `0,12`). Sem cobertura suficiente, o pipeline recusa antes de chamar a LLM.
- Diagnósticos são sempre hipóteses consultivas; comandos CLI Cisco e PowerShell são somente leitura e nunca executados automaticamente pelo assistente.
