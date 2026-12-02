# Discord shadow: invocação manual no-send

## Execução autorizada e âmbito

Foi executada exatamente **uma invocação manual no-send** do workflow `Discord Shadow Canary`, a partir de `main`, após o merge do PR #366. A autorização foi usada apenas para validar o guard da branch, o preflight do Environment e os outputs agregados da preparação.

A execução terminou com sucesso no run `36121134773`, sobre o SHA `4c5a0a238dd418b9b1b079780bf94af31bb1119b`. O envio real continua sem autorização. Não repetir a invocação; qualquer nova execução, wiring ou envio exige autorização separada.

## Resultado agregado

- Guard de `refs/heads/main`: sucesso.
- Preflight read-only do Environment `discord-shadow-canary`: sucesso.
- Preparação de intents: sucesso.
- Resultado: 0 intents total (OLX 0, Vinted 0).
- O manifesto ficou apenas em `$RUNNER_TEMP`, com `readOnly: true` e `sendEnabled: false`.

Não foram copiados listing IDs ou conteúdo de anúncios para esta evidência. Ver também `docs/REALTIME_ALERTS_NOSEND_INVOCATION_EVIDENCE.md`.

## Rede e efeitos

O job de preparação não fez chamadas a OLX, Vinted ou Discord e não invocou o sender. O workflow fez o seu único GET read-only à API do GitHub para confirmar a existência do Environment; o preflight foi exercido nesta execução e passou.

Não foram escritos ledger, notification-state ou outro estado operacional. Não houve publicação persistente, criação de artifact, commit ou push. Não foram lidos nem alterados secrets. Não houve retry.

## Gate e limites

Esta invocação no-send valida somente o caminho de preflight e a preparação de um output vazio. Não valida latência HTTP 2xx, volume/runtime natural, time-to-deal ou custo facturado. T0→T4 continua a ser apenas um proxy de tempo do pipeline, nunca prova de compra, venda ou negócio concluído. O envio real e qualquer invocação adicional permanecem dependentes de autorização separada.
