# Evidência da invocação manual no-send

## Identificação

| Campo | Valor |
|---|---|
| Workflow | `Discord Shadow Canary` |
| Evento | `workflow_dispatch` manual |
| Run | [36121134773](https://github.com/mistercimba/vinted-retro-search/actions/runs/36121134773) |
| Tentativa | 1 |
| SHA de `main` | `4c5a0a238dd418b9b1b079780bf94af31bb1119b` |
| Estado global da execução | sucesso |

## Gates e resultado agregado

| Verificação | Resultado |
|---|---|
| Guard da branch protegida `main` | sucesso |
| Preflight read-only do Environment `discord-shadow-canary` | sucesso |
| Job de preparação | sucesso |
| Intents preparados | 0 total |
| Intents OLX | 0 |
| Intents Vinted | 0 |
| `sendEnabled` | `false` |
| Sender / envio Discord | não invocado |

O output foi vazio; não se registam listing IDs, títulos, URLs, vendedores, payloads nem secrets. A execução confirmou apenas o caminho no-send e a preparação vazia, sem medir o volume natural ou desempenho de entrega.

## Limites

A única chamada de rede do workflow foi o GET read-only à API do GitHub para o preflight do Environment. Não foram feitas chamadas de rede a OLX, Vinted ou Discord. Não houve retry, escrita de estado operacional, artifact ou publicação persistente. Latência HTTP 2xx, volume/runtime natural, time-to-deal e custo facturado continuam sem validação nesta execução.
