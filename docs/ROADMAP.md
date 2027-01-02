# Retro Deal Hunter — Operational Source of Truth

> **This file is the single source of truth for what to do next in `mistercimba/vinted-retro-search`.**
>
> Historical incident notes and the pre-reset roadmap snapshot are preserved in Git history and in `docs/ROADMAP_ARCHIVE_2026-09-14.md`. This file intentionally stays focused on current priorities, invariants, blocked evidence and the next concrete action.

## HANDOFF CONTRACT

Any human-authored change that affects code, behavior, priorities, findings, work state, operational assumptions, or the next step is incomplete until this file is updated in the same branch/change.

Before selecting or resuming `NEXT ACTION`, and before claiming that no unblocked work exists, check GitHub for:

- open defects/issues;
- open PRs;
- running or queued workflows.

Actionable evidence-backed defects take priority over lower-risk roadmap work when appropriate. Keep exactly one `NEXT ACTION`. Routine bot-generated data refreshes are exempt unless they change an operational assumption or expose actionable evidence.

---

### Auditoria técnica da Collection — 01/12/2026 (#463)

Pedido do Product Owner: auditoria completa de arquitetura, performance, custos e hosting, com decisões registadas aqui (não num ficheiro paralelo). Fonte medida: painel Vercel 1 nov – 1 dez 2026 (todos os projetos), Vercel API, código em `main` `47a1f18`.

**Factos confirmados**
- Produção (`retro-collection-psi.vercel.app`, projeto Vercel `retro-collection`, raiz `apps/collection`) é servida a partir deste monorepo. O antigo `mistercimba/retro-collection` já não faz deploy.
- Consumo de novembro dentro dos limites Hobby: Active CPU 33 min / 4 h (o problema de outubro, #108, está resolvido); Fast Data Transfer 925 MB / 100 GB; 0 erros de runtime nos últimos 7 dias.
- Desperdício real: cada commit de dados do Hunter (~8×/dia) fazia um deploy completo de produção da Collection sem alterações à app → Build CPU 31h24m e Deployment Storage 8,04 GB no mês. `/opportunities` lê o Hunter em runtime, logo esses deploys não trazem nada.
- `apps/collection/public/covers`: 542 MB em 1031 ficheiros (84 > 1 MB, 13 > 5 MB, máx. 9,7 MB), servidos com `<img>` sem miniaturas; o prebuild só reduz para 1600 px (~470 MB por deploy, ~42 s por build).

**Decisões (01/12/2026)**
- Hosting: **manter Vercel Hobby**. GitHub Pages excluído (só estático, sem auth/Blob/segredos, limite 1 GB de site). Cloudflare só seria reavaliado se o CPU voltar a ultrapassar as 4 h.
- O trabalho na Collection passa a ser feito só neste monorepo; `mistercimba/retro-collection` foi tornado **privado** a pedido do Product Owner (arquivo fica para decisão posterior; nada apagado).
- #463: `apps/collection/vercel.json` com `ignoreCommand` — só constrói quando `apps/collection` muda desde o último deploy bem-sucedido; em dúvida, constrói. PRs que tocam na app continuam a gerar Preview.

**Pendentes, por prioridade**
1. #463 — **validado em produção**: commits só de dados `c3c05f1`, `7920b23` e os de feedback do Hunter foram *Canceled by Ignored Build Step*; os da app publicaram normalmente.
2. #465 — miniaturas WebP (240 px) nas listas; original só no detalhe. Baseline medida em produção (375 px, `/platform/ps2`): 6,27 MB no primeiro ecrã, 64,92 MB ao percorrer as 125 capas. Objetivo ≥ 90% menos.
2a. #466 — 14 capas mapeadas eram links libretro gravados como texto (Ocarina, Majora, FF VII, MGS…). PR: imagens reais resolvidas a partir do alvo registado em cada ficheiro (GTA 2 corrigido face ao caminho atual do libretro, que hoje aponta para GTA 1); correções fixadas por hash em `collection-import-overrides.json` (`assetCorrections`). Residual: os scripts de import libretro importados continuam a não seguir links — o teste de miniaturas falha se uma capa mapeada não for imagem.
2. (estado) #465 integrado (`98cf528`) e validado em produção: lista PS2 64,92 MB → 1,78 MB.
3. #469 Redesenho: fase 1 integrada (`9c8bc96`, #470 — layout sem biblioteca, pesquisa primeiro, navegação Pesquisar/Coleção/Wishlist/Ofertas + Mais; `/lists` 253→40 KB). Fase 2: **tema escuro único** (decisão do Product Owner, 01/12: usa dark mode em tudo, sem modo claro). Fase 3: ecrãs (vista Capas na lista da consola, conforme maqueta B).
3a. (substituído por #469) Avaliar o layout `(app)` `force-dynamic`, que calcula coleção/wishlist/fila completas a cada navegação (hipótese de CPU residual; medir antes de mudar).
4. Limpar legado — **feito em PR (01/12)**: removidos providers Google/mock, `DATA_PROVIDER`, scripts `metadata:refresh`/`collection:refresh` e a lógica IGDB que só eles usavam; `google-auth-library` e `exceljs` saem das dependências (−128 pacotes no lockfile). Mantidos para recuperação manual: snapshot cifrado de 29/09, `snapshot-provider.ts` e `parsers.ts` (decisão do Product Owner). Verificador de proveniência do import retirado (decisão do Product Owner): manifest/overrides ficam como registo histórico.
5. Auth — **feito** (PR #475, `0be49a9`): sem `APP_PASSWORD` num deploy a app fica fechada. Variáveis Vercel sem uso removidas (`DATA_PROVIDER`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`), mantida `GOOGLE_PRIVATE_KEY` (snapshot). `mistercimba/retro-collection` **arquivado** (02/12), branches preservadas.
6. Versões da biblioteca — **em PR**: cópia exata de `library.json` antes de cada gravação, 30 mais recentes; gravação abortada se a cópia falhar.
7. Próximos sugeridos: uso real da app nova durante uma semana para afinar; tirar os dados gerados do Hunter do histórico Git (repo 760 MB, `data/` 190 MB, clone de 20–30 s por build); desativar na Google Cloud a conta de serviço sem uso (só o dono).

**Riscos**
- `ignoreCommand` depende do histórico disponível no clone da Vercel; o script cai para `HEAD^` e, sem base, constrói. Um push com vários commits em que a alteração à app não está no último e o último deploy está fora do clone podia saltar indevidamente — improvável (pushes de bot e squash merges são de um commit). Reverter = apagar `apps/collection/vercel.json`.

---

### Pedido pontual #459 — reajuste de prioridades e lista de 20 aquisições (18/11/2026)

O dono pediu aplicar os ajustes da revisão da folha PAL/CeX (300 títulos) contra a exportação Collection/Wishlist de 07/11/2026. O plano `apps/collection/src/data/wishlist-focus-2026-11-18-plan.json` define apenas cinco alvos: Resident Evil 4 GameCube e Mario Kart 8 Wii U passam de Média a Watch; Zelda Wind Waker HD e Twilight Princess HD Wii U passam de Alta a Média; Kid Dracula Game Boy mantém Grail/Watch mas perde a nota legacy falsa de que não existe edição PAL. Donkey Kong Country: Tropical Freeze (Wii U Watch / Switch Média) permanece inalterado. Além disso, uma lista pessoal explícita de 20 próximos jogos é criada sem definir ou substituir o Próximo objetivo manual.

**Execução segura:** a alteração real dos dados é feita exclusivamente através de `/admin/wishlist-focus`, em produção autenticada com password, após este PR ser revisto e integrado. A operação requer que a auditoria anterior de 43 decisões esteja efetivamente aplicada na biblioteca viva, valida prioridades e estados esperados e bloqueia divergências, estados ordered, cópias já possuídas e conflitos de nome na lista; preserva sem alterações um Próximo objetivo manual que aponte para um dos alvos ajustados (correção #461). Confirma a integridade do Blob, guarda backup privado, relê antes de gravar e verifica resultado. A Collection, compras, preços, dados do Hunter e número de alvos da Wishlist não mudam; merge/deploy não altera o Blob e nenhuma exportação pessoal é publicada no Git.

**Estado (02/12/2026):** aplicado. O dono confirmou em produção que a lista "Próximas aquisições — 20 jogos" existe. A página `/admin/wishlist-focus` e o plano foram removidos (#479); ficam no histórico git.

### Pedido pontual #454 — aplicar auditoria PAL aprovada (07/11/2026)

O Product Owner aprovou, consola a consola, **43 alterações à Wishlist** (22 adições, 18 alterações, 3 remoções; uma proposta rejeitada), depois autorizou a aplicação em produção e pediu que o mecanismo fosse entregue por PR. O PR associado adiciona em `apps/collection` a página protegida `/admin/wishlist-audit`, com plano aprovado e apenas **hash SHA-256 da exportação original** (sem guardar Collection/Wishlist completa em Git).

**Gates obrigatórios:** password/sessão e ambiente Production; comparar a projeção exata da exportação de 07/11/2026, 281 Wishlist + 581 Collection, incluindo `updatedAt`; dry-run/preparação; backup privado; reler e bloquear alterações concorrentes; guardar apenas Wishlist/histórico e validar o resultado 300/581. A aplicação não ocorre no build, deploy nem no merge: depois de publicar o PR, abrir a página autenticada e confirmar explicitamente a operação. O plano recusa execução se a biblioteca mudar desde a auditoria; nunca restaurar o Blob a partir da exportação.

**Estado (02/12/2026):** aplicado. O dono confirmou em produção a presença de adições (Shadow Warriors, Breath of Fire II) e do renome Survival Kids → Stranded Kids, com Wishlist em 300. A página `/admin/wishlist-audit` e o plano foram removidos (#479); ficam no histórico git.

### Pedido pontual #452 — exportação privada para auditoria PAL

O Product Owner pediu a comparação da Collection **atual** com a Wishlist **atual**, por consola, apenas edições físicas europeias/PAL. O PR #114 foi integrado no antigo repositório `mistercimba/retro-collection`, mas a aplicação Vercel de produção passou a ser servida a partir de `apps/collection` deste monorepo. #452 porta apenas o mecanismo de exportação autenticada, manual e read-only para a origem efetivamente publicada. O JSON não é guardado em Git, não é enviado automaticamente para ChatGPT e não cria outra fonte de verdade. A análise individual depende de o dono partilhar voluntariamente o ficheiro descarregado, porque as ferramentas de desenvolvimento não devem contornar a autenticação nem consultar o Blob com credenciais de escrita.

Não alterar a sequência `NEXT ACTION` do plano Retro Hub por causa deste pedido pontual, nem alterar a configuração do Vercel, credenciais ou dados reais da biblioteca.

## Retro Hub — roadmap de integração da proposta B (#417)

**Decisão do Product Owner:** confirmada em 2026-10-28, após revisão da POC local.  
**Estado:** Marco 1 publicado no monorepo em 2026-10-30; #438/#439 integrados. R5 #440 tem writer/interface e ensaio autenticado num Blob separado de Preview concluídos; migração real e writer operacional continuam por preparar. R4 mantém candidatos por confirmar. Produção conserva o domínio, password e dados.

### Acordo de continuidade — confirmado em 2026-10-28

Mário pediu explicitamente: quando houver um próximo objetivo dentro do plano aprovado, trabalhar nele sem esperar um novo "faz isso". Avançar autonomamente em investigação, preparação, implementação reversível, testes e PRs; não encerrar uma fatia apenas a anunciar o próximo passo se houver trabalho independente autorizado. Atualização explícita do Product Owner: PRs deste roadmap podem ser integrados quando os checks aplicáveis do head exato estiverem verdes, o âmbito revisto e o PR mergeable. Esta autorização permanente substitui o pedido de aprovação individual para esses merges; não permite ignorar checks pendentes/falhados/ausentes ou incluir PRs alheios. Ações concretas de produção, credenciais/permissões e manutenção de dados reais mantêm os gates próprios.

### Pré-voo R0 — resultados e preparação de R1

Audit #419 concluído; evidência e matriz técnica em [retro-hub/R0_PREFLIGHT.md](retro-hub/R0_PREFLIGHT.md), manifest de origem em [retro-hub/collection-import-manifest.json](retro-hub/collection-import-manifest.json). Estes são relatórios de evidência, não roadmaps paralelos. R1 (#420) foi integrado em main pelo PR #422 (e5fe6bdb311358705eb3bc4dd8d7247bed98c2e7), após três checks verdes. O processo usou uma execução única numa feature branch prepara o import, valida a app sem credenciais de runtime e remove o workflow temporário antes do candidato final; não é um scan de produção. Preservar source SHA e assets; resolver transporte autenticado em lote antes de afirmar que o import está feito. Node Vercel/engines, root/Git link e isolamento Preview são gates de deploy, não razão para pedir credenciais ou adiar cópia/checks locais.

### Decisões e limites confirmados

- Repositório de destino: `mistercimba/vinted-retro-search`, privado. O nome final do produto/repositório fica para depois.
- Primeira entrega: a app Next.js atual da Collection com uma área **Oportunidades**, inspirada na POC aceite.
- Procura pessoal: **Wishlist ativa + oportunidades gerais**. O teto pessoal, a relevância para o colecionador e a avaliação económica continuam sinais distintos.
- App na Vercel; pesquisas/análise em GitHub Actions. Abrir uma página não inicia scraping ou uma execução Heavy.
- O "segue assim" aprova estas decisões e a preparação do roadmap; não é aprovação de merge, cutover, novo gasto ou alteração de dados reais.
- A POC local usa fixtures, matching simplificado e classificações pré-definidas. Não substituir a app Next.js ou os classificadores conservadores reais pelo código da POC.
- Cada fatia de implementação começa por um Issue focado. O presente #417 acompanha o programa. Os identificadores R0–R8 abaixo são ordem de entregas, não números de PR já criados.

### Baseline e trabalho existente

Baselines observados em 2026-10-28: Collection `80b2b03fce274994d5b6cf497b132a7b78c3c7f9`; Search `ce6b5c969478da88c8b0f3a2dac7971b09bea1c2`. Atualizações geradas podem avançar Search durante o trabalho: voltar a confirmar os heads antes de implementar.

A Collection já tem compras a caminho, receção por checklist, múltiplas cópias, fotos privadas e catálogos de preço consumidos deste repositório. Reutilizar estes fluxos. PRs Collection #103/#107 são audits separados; #110 reconcilia documentação HLTB desatualizada. O pré-voo deve verificar os merges reais e o código, definir o commit a importar e evitar perder fixes ou misturar esses audits na consolidação. Não exigir o merge dos audits para iniciar a integração se não houver dependência comprovada.

Nesta inspeção, Search não tinha PRs abertos e tinha #324 aberto. Os quatro runs mais recentes de cada projeto estavam concluídos; isso não substitui uma consulta específica a todos os runs em curso ou na fila no pré-voo. A observação natural da retenção Vinted, duração de entrega Discord, caminhos residuais #413 e custos #324 mantém-se independente. Não gerar runs para fabricar evidência nem declarar esses gates resolvidos.

### Sequência prevista e critérios de saída

| Ordem | Entrega / PR previsto | Dependência | Critério de conclusão |
|---|---|---|---|
| **R0** | Pré-voo e contrato de migração | Roadmap revisto | Baselines fixadas; matriz de funcionalidades, caminhos, Node/CI, dados e configurações; plano de transição/rollback; cobertura de plataformas e dependências reais registadas. Sem dados privados exportados. |
| **R1** | Incorporar a app atual em `apps/collection` | R0 | App compila e passa os checks originais no novo checkout; fontes e assets preservados com proveniência. Workflows de Hunter continuam a usar os caminhos atuais. |
| **R2** | Feed estável de oportunidades e leitor server-side | R1 | Contrato validado com fonte, ID, geração, data, condição, referência, classificação e avisos; geração consistente; dados antigos/ausentes/inválidos distinguíveis de zero resultados. |
| **R3** | Área Oportunidades na Collection | R2 | Preview privado com anúncios reais, detalhes, filtros de origem/plataforma e navegação integrada. Primeira entrega utilizável; nenhum botão de compra/feedback fingido. |
| **R4** | Wishlist atual → projeção de alvos → associação em observação | R3 | IDs e requisitos reconciliados com PLAN legado; ativos/ordered/inativos corretos; resultados auditáveis em exemplos reais; sem mudar seleção, scoring ou alertas. |
| **R5** | Acompanhar/ignorar e fonte autoritativa de feedback | R4 | Decisões persistem na app e são consumidas pelo motor; migração preserva supressões/reviews/vendedores/targets existentes; sem duplo escritor e sem ressurreição por descida de preço. |
| **R6** | Anúncio → compra → a caminho → receção → cópia | R5 | Fluxo de aquisição existente recebe origem/URL/custos conhecidos; confirmação e revalidação impedem compra duplicada; só receção cria cópia; cancelamento restaura elegibilidade correta. |
| **R7** | Prioridades atuais influenciam procura de forma controlada | R4–R6 estáveis | Política revista com evidência; comparação com baseline e teste de não-starvation; ativação reversível separada de budgets/cadência/classificação económica. Oportunidades gerais mantidas. |
| **R8** | Transição do projeto Vercel e consolidação final | R3 para versão inicial; R6 para ciclo integrado | Preview aceite, ambientes separados, rollback preparado e autorização específica da transição; um único código de referência e documentação coerente; fluxos reais verificados sem alterações de teste em produção. |

**Marco 1 — primeira entrega:** R0–R3. A Collection mantém as funcionalidades existentes e permite consultar oportunidades reais dentro da mesma app. Wishlist matching e novas mutações ainda não são prometidos.

**Marco 2 — integração funcional:** R4–R6. O utilizador passa da Wishlist ao anúncio e à cópia recebida com identidade e feedback coerentes.

**Marco 3 — procura personalizada:** R7, depois dos gates. R8 pode publicar o Marco 1 antes de R4–R7; a consolidação documental final é revista após o Marco 2. A troca do repositório de origem de produção é uma ação única, não repetida a cada marco.

A quantidade final de PRs pode crescer se algum contrato ou migração precisar de revisão independente. A ordem é por dependências e critérios de aceitação, sem datas de calendário inventadas.

### Organização e implantação propostas

Começar por adicionar `apps/collection` sem deslocar `scripts/`, `config/`, `data/` ou `.github/workflows/` do Search. A app mantém o seu `package.json`/lockfile e Node 22; preservar os runtimes efetivos dos jobs do Hunter até uma alteração justificada. Não fazer um upgrade global de Node nem converter todos os scripts para TypeScript como requisito.

Importar o código real da Collection e assets no commit aceite, registando origem e política de histórico; Git LFS ou assets grandes precisam de inventário antes da cópia. Nunca copiar `.env`, credenciais, dumps Blob ou estado pessoal real para Git. Não incorporar a POC nem a sua coleção fictícia no runtime real.

Escolher workspace/package layout no pré-voo. Extrair para `packages/` apenas contratos ou lógica cuja equivalência tenha testes; não forçar um único matcher para artwork, alvo pessoal e valuation, que têm responsabilidades diferentes.

No rollout, preferir preservar o projeto Vercel atual, URL/domínio e store, mudando ligação Git/root directory em janela controlada. Confirmar previamente se isso é suportado e quais variáveis de ambiente precisam de configuração; preparar alternativa explícita se a plataforma exigir outro projeto. Não alterar ligação, planos, permissões ou produção neste PR de planeamento. Não arquivar/apagar o repositório Collection automaticamente.

### Contratos de leitura e dados pessoais

- **Oportunidades:** adaptar os outputs existentes, sem tratar a shortlist limitada a 10 como o mercado inteiro. Distinguir anúncios Fresh por analisar, anúncios avaliados e Scout CeX; não inventar classificação de negócio para Fresh. Validar manifest/commit para evitar misturar gerações de producers diferentes. CeX segue as regras próprias de stock para oportunidades; catálogo sem stock continua válido apenas como referência.
- **Transporte inicial:** consulta server-side dos snapshots GitHub com credencial de leitura limitada e cache versionada, aproveitando o modelo já usado para preços. O feed para UI deve ser compacto e não obrigar cada pedido a ler filas/caches multi-MiB. Só introduzir outra infraestrutura se houver necessidade medida.
- **Alvos pessoais:** a app é autoritativa para Wishlist atual. Fornecer ao motor apenas a projeção mínima autorizada, versionada e com freshness verificável, por endpoint autenticado de leitura. Nenhum token Blob de escrita no Hunter. Se não houver projeção válida, sinal pessoal indisponível e procura geral continua; não substituir pelo PLAN antigo em silêncio.
- **Migração PLAN:** comparar IDs, estados, aliases, grupos "um de", condições/tetos e substituições. Não fazer matching por título aproximado ou apagar alvos por já existir uma cópia. Resolver ambiguidades explicitamente e reportar plataformas sem suporte. Evidência parcial não confirma região, edição, autenticidade ou CIB.
- **Feedback:** R5 define um único escritor na app, com um objeto privado de feedback no store existente e interface de leitura estreita para os workflows. Importar o estado legado uma vez, comparar, ativar a leitura e desativar o escritor antigo na transição; não manter duas fontes concorrentes. Falha de leitura aborta as etapas dependentes de supressão/entrega em vez de repor feedback vazio e alertar de novo.
- **Aquisição:** manter o Blob da Collection e o seu fluxo autoritativo. O motor não escreve em `library.json`. Duplo clique/repetição e concorrência entre ações da app devem ser avaliados a partir de casos reais e regressões, com proteção mínima demonstrável para não duplicar compras ou perder alterações. Desnormalizações derivadas são recuperáveis a partir da fonte autoritativa, não estados de compra independentes.
- **Custos:** distinguir preço pedido de total com portes/taxas. Ausente é desconhecido, não zero. Não bloquear a consulta de um anúncio por faltar total; não afirmar poupança total verificada sem esse custo.
- **Fotos, artwork e ratings:** preservar bytes privados, escolhas manuais e dados por cópia. Sem refresh de metadata/HLTB/RAWG por importar ou publicar o projeto.

### Validação, dados reais e rollback

Para cada PR: checks adequados à área alterada, estado do CI e Preview do head exato, e 2–4 passos manuais em PT-PT para comportamento visível. Não inferir QA visual de um build verde. A validação visual da POC local ficou incompleta; desktop/mobile, teclado e diálogos da integração precisam de verificação real.

- R1: comparar rotas/ações/features antes/depois; checks originais da Collection e testes de caminhos dos workflows; builds não executam pesquisas ou backfills.
- R2–R3: fixtures reais sanitizadas para feed vazio, fonte falhada, geração desatualizada, moeda/portes desconhecidos e múltiplas origens; requests não acionam scraping; verificar custos/CPU após rollout.
- R4: controlos negativos de plataforma/região/edição/sequela e cópias alternativas, ordered/inativos e alvos sem mapping. Produção em observação, com contagens e razões auditáveis.
- R5–R6: regressões de supressão, preço desceu, reenvio, duplo clique, cancelamento, receção parcial, múltiplas cópias e leituras concorrentes. Usar store de teste para mutações. Preview não pode escrever no store de produção.
- R7: equivalência do sinal económico, cobertura geral e filas com budgets constantes; ativação só depois de revisão dos resultados. Nenhuma subida implícita de cadência, pedidos ou custos.
- R8: confirmar auth obrigatória na configuração destinada a uso privado, credenciais só no servidor, snapshots antigos visivelmente marcados e URL de produção preservada quando possível. Guardar deployment/commit anterior e instruções exatas para repor ligação Git/root. Não revogar acessos antigos ou apagar deployments antes de confirmar a transição.

Rollback por fase: remover a nova área/adaptador sem parar o Hunter; manter compatibilidade de schema em mudanças aditivas; backup privado e plano explícito para qualquer migração de estado. Depois de ativar o novo feedback, rollback não pode regressar a uma cópia antiga que perca decisões recentes: manter a nova fonte ou fazer reverse-export validado antes de reativar o escritor legado. Idem para compras; rollback de código nunca restaura um Blob antigo automaticamente.

### Fora da primeira integração

Pesquisa automática de caixas/manuais/extras, feiras/rotas/lojas, novos marketplaces, contas multiutilizador, bases de dados novas, rebranding de repositório/domínio e mudanças gerais de thresholds. Mantêm-se ideias posteriores, não dependências do Marco 1.

### Fatia atual e continuação

Marco 1 aceite e publicado (#436). Preflight #438/#439 integrado; continuar R5 com #440. R4 mantém os seus limites de observação. A secção NEXT ACTION é a referência operacional; os documentos de importação da Collection conservam os snapshots históricos de origem.

---

## AUDIT CLOSURE — Direct OLX Deal Recall / Time-to-Deal

**State:** `COMPLETED — 7-DAY MAXIMUM OBSERVATION WINDOW EXPIRED`  
**Timing-v1 deployment:** `2026-09-14T14:06:35.000Z`  
**Final evidence:** canonical `data/deal-recall-audit.json` / `.md`, generated `2026-09-21T13:40:18.436Z`

The final checkpoint is closed. The normal scheduled Heavy-run gate is **MET**. The complete-chain volume gate is **17 / 30 post-deploy T0→T4 lifecycles — NOT MET**. **Volume gate not reached within maximum observation window.** The maximum seven-day cutoff was `2026-09-21T14:06:35.000Z`; no production run was manually dispatched or regenerated to extend the sample.

### Final evidence and limits

| Stratum | Timed | Complete T0→T4 | Same-run detail | T0→T1 evidence |
|---|---:|---:|---:|---|
| All eligible | 184 | 17 | 33.7% | p50 11.988h; p75 56.070h; p90 76.936h; max 90.020h |
| High Priority | 143 | 8 | 40.56% | p90 70.001h; max 90.020h |
| Zelda NES | 0 | 0 | — | **INSUFFICIENT SAMPLE** |
| Zelda | 17 | 7 | 88.24% | p90 4.001h; max 6.912h |
| GameCube | 2 | 0 | 100% | **INSUFFICIENT SAMPLE** |
| PS1/PS2 | 75 | 0 | 36.0% | p50 30.050h; p90 76.936h; max 88.017h |
| Bundles | 108 | 2 | 40.74% | p90 63.972h; max 90.020h |

No generic numeric per-stratum significance threshold is invented. The T0→T1 counts above are sufficient evidence about detail selection for their own strata; full T0→T4 conclusions remain **INSUFFICIENT SAMPLE** wherever the complete-chain count is sparse, especially PS1/PS2, Bundles and GameCube. Zelda NES has no timed evidence.

### Phase diagnosis and conclusion

| Phase | p90 |
|---|---:|
| T0→T1 detail selection | 76.936h |
| T1→T2 detail fetch | 0.070791h |
| T2→T3 first reference | 0.112946h |
| T3→T4 final decision | 0h |

There are **85 strategic same-run violations**; **85 / 85** record `detail-queue-capacity` as the defer reason. The maximum observed strategic wait is **90.019648h / 27 missed runs**.

**Final audit conclusion:** the demonstrated systemic bottleneck was **Direct OLX T0→T1 detail selection / review-queue scheduling**, not the downstream detail-fetch, reference, or final-decision phases. The deterministic follow-up confirmed the saturated-capacity mechanism; PR #348 merged the bounded selector correction. Run `35895232753` was operational PASS; queue evidence showed first-FIFO strategic candidate `IDIRcf8` was selected, but the run did not record whether the adaptive reserved slot caused that selection. This is not a claim of full-chain statistical conclusions for sparse strata.

### Strongly supported queue root-cause hypothesis

The current persisted review queue contains **10,645 eligible entries**: **9,633** with at least 20 deferred runs and **5,577** with at least 100. Of entries discovered through configured searches with priority ≥120, **2,979** are currently eligible; **2,781** have at least 20 deferred runs, **1,888** at least 100, and their median is **138 deferred runs**.

At the pre-protection baseline, code evidence explained the starvation mechanism:

- Tier-2 queue entries receive no aging: `usesAging = tier === 1 || tier >= 3`;
- numeric configured `searchMatches.priority` is not directly incorporated into `olxQueueScore()`.

Thus strategic discovery priority can be lost before detail selection, and Tier-2 candidates can starve behind continually arriving higher static-score work. Treat this as a **root-cause hypothesis strongly supported by code and production evidence**, to be regression-tested by the successor work.

---

## COMPLETED — controlled Linux OLX Heavy migration and #324 natural validation

**State:** `VALIDATED — three successful natural Linux Heavy runs; migration published and queue normalized`

Natural external-scheduler Heavy runs `35797154871` (2026-09-22 23:23 UTC), `35822189240` (2026-09-23 05:23 UTC) and `35854225688` (2026-09-23 11:23 UTC) completed successfully and published generated state to `main`. Each used the Linux Heavy path with **38 selected queries**, **60/60 search requests**, and up to the unchanged **90 detail attempts**. No manual workflow dispatch was used.

The post-#344 queue was naturally written at **42,007,303 bytes (40.06 MiB)**, below 50 MiB, with all observed historical entries retaining `historicalSnapshotVersion: 1`; active items and current snapshots remain full-fidelity. No operational Deal Recall or valuation regression was observed. The 17/30 T0→T4 result is separately recorded in the completed audit below and is not extended by manufacturing observations.

**#324 decision:** close the P1 Linux-migration validation gate as complete. Keep #324 open only for the residual account-level Actions spend/headroom review: the observed four-window Linux operating pattern and successful run durations establish runtime viability, but the available run evidence does not provide a full billing-period cost breakdown or prove a sustainable monthly budget. This residual is passive measurement, not a blocker to other bounded work and not a reason to change cadence, budgets or runner policy now.

---

## COMPLETED — deterministic OLX detail-queue starvation validation

**State:** `REPRODUCED AS A CAPACITY-STARVATION MECHANISM; production scheduling unchanged`

The closed Direct OLX audit remains **17/30 complete T0→T4 timelines**; the gate was not met and its observation window is not being extended. The prior closure summary cited **85 strategic same-run violations**, waits up to approximately **90 hours**, all deferred for `detail-queue-capacity`. The current audit artifact on `main`, generated `2026-09-23T11:35:33.343Z`, lists **89** such violations (all `detail-queue-capacity`) and the same **17/30** complete timelines. The count differs by four from the earlier closure summary; both provenance points are retained rather than silently reconciling them.

Code inspection confirms:

- `olxQueueScore()` scores listing-card evidence and does not add `searchMatches.priority` directly;
- verified strategic priority (minimum 120, matching query/title target and score) is used only by the Tier-2 strategic sublane;
- normal aging in the tier comparator applies to Tiers 1, 3 and 4, not Tier 2; strategic anti-starvation ordering instead uses qualification/discovery FIFO;
- Tier 1 is selected before Tier 2. The strategic Tier-2 capacity is calculated only from capacity left after Tier-1 selection, so a full 90-detail Tier-1 selection yields zero strategic slots.

A deterministic regression in `scripts/test-olx-review-queue.mjs` reproduces 27 consecutive selection cycles with 90 fresh Tier-1 cards per cycle: the priority-120 verified Tier-2 target receives no first selection, remains eligible, has no failure/retry state, and accumulates 27 capacity deferrals. The fixture tests cycles, not elapsed production cadence; the approximately 90-hour wait is the separate live-audit measurement above. A positive control with 85 Tier-1 entries leaves five slots and selects the strategic Tier-2 target. A separate selected-item terminal-404 control removes the target as ordinary marketplace churn. This confirms a reproducible starvation mechanism, while not proving that every one of the audited real-world violations had an identical Tier-1 backlog composition; historical per-run eligible queue snapshots are not present in the audit artifact.

No production scoring, scheduling, budgets, queues, cadence, workflow, valuation, CeX or publication behavior changed. No manual audit or production workflow was dispatched.

---

## COMPLETED — bounded deterministic Tier-2 capacity policy comparison

**State:** `DETERMINISTIC COMPARISON COMPLETE; PRODUCTION POLICY UNCHANGED`

The comparison harness in `scripts/test-olx-review-queue.mjs` evaluates 27 saturated selection cycles with a 90-detail ceiling and 12 fresh, FIFO-ordered strategic Tier-2 candidates per cycle. It cross-checks the current-policy baseline against the real selector; candidate policies are pure test models and are not wired into production.

| Policy | Tier-1 selections displaced | Strategic detail attempts protected | Deferrals of first FIFO target |
|---|---:|---:|---:|
| Current policy, no protection | 0 | 0 | 27 |
| Fixed 12-slot reserve | 324 (12 per cycle) | 324 | 0 |
| Conditional one-slot reserve | 27 (1 per saturated cycle) | 27 | 0 |

The fixed reserve gives the greatest strategic throughput in this fixture but displaces 12 of 90 Tier-1 selections every saturated cycle. The one-slot policy protects the oldest eligible strategic target with one displacement per saturated cycle (1/90); all candidates beyond that slot remain FIFO and may wait longer. A reserve is activated only when eligible verified strategic Tier-2 work exists and Tier-1 demand would otherwise fill all 90 slots.

**No-candidate control:** all three policies select all 90 Tier-1 candidates per cycle; displacement, strategic attempts and target deferrals are zero.

**Terminal-churn control:** with a saturated Tier-1 queue and one strategic target, the current policy makes no Tier-2 attempt and leaves it eligible after three capacity deferrals. Either reservation selects it once, displacing one Tier-1 detail attempt; a terminal 404 removes it, produces zero capacity deferrals for that target, and returns unused reserve to Tier 1 in later cycles. The existing queue's actual `finishOlxQueueRun()` 404 path is also asserted directly, so terminal disappearance remains distinct from capacity deferral.

**Implementation decision (PR #348):** ACCEPT the conditional one-slot reserve. The selector now gives the oldest eligible deferred strategic candidate first claim on that slot, activates protection only when Tier 1 would fill the primary capacity and at least one verified strategic candidate is eligible, and leaves the existing strategic lane unchanged outside that saturated case. The change was merged in PR #348 (`cee4869ea2b01c20fac035ca1ca6930226766738`) with deterministic regression coverage. No scoring, budgets, cadence, detail ceiling, concurrency, retry/backoff, valuation, CeX, notification or publication behavior is changed.

---

## COMPLETED — OLX adaptive Tier-2 reserve observability and natural validation

**State:** `COMPLETE — policy activation observed in natural OLX Heavy run`

The reason-coded selector telemetry from PR #349 is validated by the first qualifying OLX Heavy run, `35933333502`, completed successfully on 2026-09-23. The workflow was initiated by the `external_scheduler`; its `workflow_dispatch` event was not a manual dispatch.

- The selector recorded **90/90** detail selections, within the unchanged ceiling: **88 `tier1_capacity`**, **1 `tier2_reserved_slot`**, and **1 `tier4_audit`**; there were no unknown reason codes.
- **39** eligible strategic Tier-2 candidates were present. Reserved candidate **`IDJhalq`** was first by persisted qualification FIFO, and the telemetry’s reason list followed the selector’s effective selection order.
- The reserve was active and the reserved selection is directly observable. The candidate did not remain in the published queue.
- The run reported no search/detail errors, 404 responses, observed regressions, or candidates left stuck in the queue. This run did not exercise a 404 path; terminal-404 handling remains covered by deterministic regression.
- Existing research, detail, Visual, CeX, valuation and publication checks remained within their recorded limits. `record-success` recorded the correct successful run and `main` publication completed normally.

**Conclusion:** the adaptive one-slot Tier-2 policy and its read-only reason telemetry are validated in this natural run. No scoring, budgets, cadence, concurrency, valuation or publication policy was changed for this validation.

---

## COMPLETED — bounded Vinted observed-market ledger natural shadow validation

**State:** `PASS — natural run validated; ledger remains shadow-only`

Natural Vinted run [`36047480640`](https://github.com/mistercimba/vinted-retro-search/actions/runs/36047480640) completed successfully and published commit [`85c670936f3be64588400c2cd8ea1d079ae6ca93`](https://github.com/mistercimba/vinted-retro-search/commit/85c670936f3be64588400c2cd8ea1d079ae6ca93). GitHub labels the event `workflow_dispatch`, while the workflow's effective trigger source was `external_scheduler`; this was a natural scheduled execution, not a manual dispatch.

The ledger writer ran only after the existing enrichment and valuation phases completed successfully. It read the current `data/candidates.json` snapshot and the previous ledger if present, then wrote `data/vinted-observed-market-ledger.json`. This was the first ledger write, so no prior ledger existed.

The published ledger contained **310 entries** and was **191,577 bytes**. The observed output respected the bounded policy: 90-day retention, at most 5,000 listing IDs, 8 ask points per ID, 2,000 input rows per run and 1 MiB serialized JSON. Observed entries had at most one ask point each in this initial write. Stored fields were limited to listing IDs, observation timestamps, ask values/history, platform/category, condition and the presence marker. No titles, URLs, seller data, images or complete listing payloads were stored.

**Retention-policy follow-up:** the compact JSONL writer uses a 32 MiB file ceiling and a 55,000-record ceiling to target the existing 90-day evidence window. After merge, this capacity policy remains in shadow validation through natural writes; the 90-day capacity projection is not considered validated until observed coverage and byte-bound behavior are confirmed. The ledger remains excluded from valuation and all operational decisions.

**First post-JSONL natural write:** Vinted run [`36536049217`](https://github.com/mistercimba/vinted-retro-search/actions/runs/36536049217) was initiated by `external_scheduler` and completed successfully. Discovery, enrichment, ledger writing and publication completed. The ledger writer reported **2,483 records** and **983,350 UTF-8 bytes**, within the configured **32 MiB / 55,000-record** limits. This validates the natural JSONL write and its observed size; it does not by itself validate 90-day retention capacity.

The subsequent native scheduled run [`36582183666`](https://github.com/mistercimba/vinted-retro-search/actions/runs/36582183666) was a deduplicated fallback: its policy decision was `execute=false`, discovery and enrichment did not run, and no new ledger write or product publication occurred. It is not counted as another natural write.

The ledger is not read by the operational pipeline and did not influence discovery, ranking, Deal Score, valuation, filtering, alerts or publication decisions. No budgets, cadence, marketplace requests or product outputs changed. The run was operational **PASS**, and publication completed normally at the commit above.

Issue #324 now records the administrator-supplied detailed Actions usage CSV. Actual net billed usage for the closest comparable seven complete UTC days (2026-09-18–24) is **$11.128 account-wide** and **$10.942 for this repository**; the exact 10:05-shifted audit interval remains unavailable because the report is daily. Cost evidence is recorded; lane-volume and delivery-readiness gates remain open.

---

## COMPLETED — observer validation and runtime/billing readiness review

### First observer validation

**Priority:** P3 — read-only evidence review; no new run required  
**State:** FIRST OBSERVER VALIDATION RECORDED — aggregate-only; live sends remain disabled

The first validation of the observer path is recorded from Vinted run [36179076104](https://github.com/mistercimba/vinted-retro-search/actions/runs/36179076104). GitHub metadata shows a successful workflow_dispatch on main at SHA 39c45b0a0a8b548c7d8af59375be37f9d3a6136c, attempt 1. The producer log reports triggerSource=external_scheduler and the non-forced external-retry path. The state before the run was a successful external-scheduler run at 07:24:34 UTC, outside the 20-minute retry deduplication window; the resulting state matches run ID 36179076104, success, and external_scheduler. The observer now accepts this exact attested historical dispatch; all other workflow_dispatch events remain rejected unless separately reviewed.

The exact post-run shortlist at commit 1f75e208da3c8fe488c7c5eb31ec8d4164201df8 was current, generated at 19:25:13 UTC, with 7 rows and 0 Strong Deal / GRANDA BLAST decisions. Result: **0 intents total (OLX 0, Vinted 0)**. This is **aggregate-only / zero-intent** and does not establish a positive-intent sample. No run was replayed or dispatched; do not dispatch for this audit.

The observer path is read-only and no-send: sendEnabled=false. A positive-intent sample still requires a successful native schedule or the exact attested dispatch, a current shortlist, and at least one final eligible intent. It uses only existing Strong Deal / GRANDA BLAST decisions, dedupes by source + listingId, caps input at 5,000 rows and output at 10 intents, and keeps only source-qualified hashes in the temporary manifest and aggregate counts in logs. makes no marketplace or Discord HTTP requests, reads no webhook or secret, invokes no sender, accesses no `notification-state`, performs no publication or product-data write, and has no listing IDs in its aggregate output. The producer's normal Vinted work is outside the observer boundary. Existing natural observer samples #36138499758 and #36157515170 also remain aggregate-only.

The natural-volume/runtime and Actions billing evidence has now been reviewed; the supported conclusion is **NOT READY** as recorded in `docs/REALTIME_ALERTS_NATURAL_VOLUME_RUNTIME_AUDIT.md`. The attested run adds one post-window Vinted external observation (14/20) without changing the fixed-window percentiles. Actual billing is available for the closest comparable seven complete UTC calendar days (2026-09-18–24): $11.128 account-wide, including $10.941661212 for this repository. The exact 10:05-shifted audit interval cannot be reconstructed from daily buckets. Per-lane volume remains below threshold and HTTP 2xx delivery latency is unmeasured. No new run is needed for the billing conclusion.

## COMPLETED — CeX out-of-stock reference coverage and event baseline

**Priority:** P1 — user-reported reference-data defect  
**State:** `#407/#408 MERGED — expanded reference catalog and availability-aware events materialized`

**Current evidence, 2026-10-15:** main `6a6a68418ed98c8a0f75d2336b53f802a761d803` publishes **14,764** valid reference products, **4,838** currently online, and complete retrieval of **14,856 / 14,856** raw category hits with zero duplicates. The event report is `live-confirmed`, with `bootstrap=false`, `availabilityBaselineReset=false`, zero NEW_ONLINE/RESTOCK events, one genuine OUT_OF_STOCK event and zero deal alerts. The synthetic stock-event flood is resolved. The earlier expansion and repair history follows.

The Retro Collection Wishlist buy-reference work exposed a catalog-scope defect: the CeX local reference catalog was built only from products whose Algolia `availability` facet contained **Disponível online**. That is correct for the CeX Value Scout's actionable buy opportunities, but wrong for price-reference consumers: CeX still exposes sell/cash/voucher prices for many web-visible products that are currently out of stock.

PR #407 merged as `3bcba74fbbce2204c80ff6b6a7e80ce5abbf3655`. CeX Value Scout run `36978906792`, attempt 2, synced to that merged main and completed successfully. The published catalog grew from **4,762** to **14,307** web-visible reference products while the actionable online subset remained **4,759**. The scan proved full category retrieval at **14,379 / 14,379** raw unique hits.

A follow-up telemetry issue was exposed by that first broadened refresh: the legacy event-state code assumed every catalog row was online and therefore emitted **9,102 synthetic NEW_ONLINE events** when previously unseen out-of-stock reference rows entered the catalog. No live-confirmed deal alerts were emitted, but the stock-event telemetry baseline is noisy.

Follow-up correction merged in PR #408:
- event state becomes availability-aware and records each catalog row's real `online` flag;
- NEW_ONLINE / RESTOCK / OUT_OF_STOCK are emitted only from genuine availability transitions;
- the first availability-aware run repairs legacy/polluted state silently instead of generating thousands of synthetic stock events;
- Value Scout BUY/WATCH evaluation and marketplace local-first valuation remain online-only;
- reference coverage remains all web-visible products.

The catalog expansion itself is validated. The follow-up is a telemetry/state-baseline repair; it does not change request budgets, Deal Score, marketplace scoring, cadence or the reference-pricing behavior needed by Retro Collection.

## USER-DIRECTED MAINTENANCE — lightweight CeX lookup shards

**State:** `#411 MERGED — derived lookup shards naturally materialized`

The manifest on main `6a6a684` contains **14,764 products**, **13 platforms** and **331 shards**; the largest shard is **86,472 bytes**. This closes the merge/materialization gate.

A chat-driven lookup should not load the complete CeX reference catalog (currently roughly 17 MiB) just to answer one title query. This branch adds a derived, non-authoritative lookup surface under `data/reference/cex-lookup/`:

- the canonical `data/reference/cex-pt-catalog.json` remains the sole CeX reference source of truth;
- `manifest.json` maps exact supported platforms to filesystem-safe slugs and available first-character buckets;
- each `<platform>/<bucket>.json` shard keeps only `boxId`, `boxName`, normalized title, sell/cash/voucher prices, current online flag and direct CeX URL;
- shard contents do not carry a per-run timestamp, so unchanged shards do not churn on every Scout publication;
- `npm run lookup:cex -- --platform PS1 --title "Tombi"` reads only the manifest and one shard;
- the normal CeX Scout regenerates the derived index after the canonical catalog step, and its workflow stages the lookup directory with the other generated CeX outputs;
- lookup-only generated diffs are explicitly non-invalidating for concurrent OLX/Vinted valuation publication because those pipelines do not consume the derived shards.

This is a convenience/read-amplification reduction only. It changes no CeX matching policy, prices, category scope, Scout BUY/WATCH logic, marketplace valuation, request budgets, cadence or alerts. Real-data shards are now published by the normal CeX Scout.

---

## COMPLETED — CeX GBA category alias coverage (#409)

**Priority:** P1 — existing reference-data coverage defect  
**State:** `#409 MERGED — complete natural GBA category retrieval and reference materialization verified`

The 2026-10-15 CeX publication on main `6a6a684` retrieved **472 / 472** raw unique `GBA Jogos` hits, zero duplicates, `complete=true`, and materialized **452** valid GBA reference products. Raw category hits and filtered valid reference products are different counts. The natural materialization gate is complete.

CeX Portugal's real `GBA Jogos` category is attested by the existing persisted product response in `test/fixtures/olx-wario-land-4-metadata-year.json` (lookup fetched 2026-09-10; original queue/blob provenance retained in that fixture). The original #409 investigation also recorded the category on the web-visible Castlevania variants. The allowlist previously recognized `GameBoy Advance Jogos` / `Game Boy Advance Jogos` but omitted `GBA Jogos`, discarding that category before scanning.

The merged correction maps `GBA Jogos` to the already-supported `GBA` platform and adds the real category to fallback discovery. Deterministic tests exercise the actual catalog collector with simulated facet and fallback responses, including one existing product appearing through multiple GBA aliases: the existing `platform|boxId` map publishes it once. Out-of-stock references remain available to reference consumers but excluded from online scout opportunities; GBA console/accessory categories remain rejected.

The update preserves main's roadmap findings, including the separate #413 evidence gates. Only the category alias and fallback entry changed in production code; matching, scoring, thresholds, retry policy, request ceilings, concurrency and cadence were preserved. Coverage adds a previously omitted category; this is not a claim of unchanged total scan request count. The current verification reads existing natural output and initiates no refresh, dispatch, replay or retry.

---

## IN PROGRESS — pre-alert funnel evidence preservation (#413)

**State:** `PR #413 MERGED — first natural publication verified; OLX cache recovery and legacy-policy migration not yet exercised`

The read-only audit of 16 exact producer/publication/delivery associations is recorded in [PRE_ALERT_FUNNEL_AUDIT_2026-10-05.md](PRE_ALERT_FUNNEL_AUDIT_2026-10-05.md). The 207 report rows comprise 150 selected valuation observations and 57 carried snapshots, covering 57 distinct source-qualified listings. Stable discovery, bounded detail/visual coverage and terminal/partial valuation explain much of the declining report membership; these are not 207 new evaluations. All associated deliveries accepted their producers but had zero eligible intents, attempts, HTTP requests and acknowledgements. Prior presentation-ledger decisions are not human reviews or confirmed Discord deliveries; presentation deduplication can consume a material delta before transport. No lost eligible natural delivery was proven.

Two additional defects are reproduced from frozen published evidence and corrected in merged PR #413 (`3e5266171ed0144b1936722b0fdd5b6470fbc181`):
- Exact-context persisted OLX visual findings, including fallback-model findings, were bypassed by live budget/circuit gates, losing valuation targets. A cache-only probe now precedes those gates and primary/fallback providers share cache state. Cache JSON parse/read failures are contained per listing: existing evidence survives, the live-work gates remain authoritative, failures are not valid empty findings or cache misses, and subsequent listings continue. No transport or retry is initiated after a failed probe.
- Active legacy valuation work evaluated with matcher `m23` retained an `m21` report-policy label on finalization, causing exclusion from the next report. Active-item normalization updates the policy and its fingerprint without changing first-queued timestamps, targets or retry state; completed historical snapshots remain untouched and fail closed.

**First post-merge natural sample:** Vinted run [37340825799](https://github.com/mistercimba/vinted-retro-search/actions/runs/37340825799), GitHub event `schedule` and effective source `native_schedule_fallback`, executed discovery and enrichment successfully on 2026-10-05 and published [1bdf1d023ad4d3773c771dd8d525f3fc1dccf593](https://github.com/mistercimba/vinted-retro-search/commit/1bdf1d023ad4d3773c771dd8d525f3fc1dccf593). Four valuation items were selected (3 Vinted, 1 OLX); two became `deliberately-unknown` final snapshots (one per source), both carrying the current `m23` report policy. Their 7 and 3 bundle components and target/query order were unchanged from the pre-run queue. Queue, report and audit share generation `bc293db1-35eb-4908-9803-ec42b39131e7` with the published enrichment manifest. Both items already had current policy before the run: migration of active legacy `m21` work remains **PENDING**. These `deliberately-unknown` snapshots are excluded from later reports by design, so their later retention is not a valid success gate; natural carry-forward of re-evaluated fully-valued snapshots is a separate check. The Vinted visual path reported zero cache reuse; the OLX visual cache-only budget/circuit recovery path and cache-read failure isolation were not exercised and remain **PENDING**, not failed. Exact associated delivery [37341405625](https://github.com/mistercimba/vinted-retro-search/actions/runs/37341405625) succeeded with `accepted=true`, zero eligible/selected intents and zero attempts; claim, send and acknowledgement steps were skipped, so no Discord HTTP request or acknowledgement occurred.

Frozen regressions cover both defects, malformed JSON, rejected cache reads, exhausted API/phase budgets, open circuit and later-listing recovery. Deterministic tests establish the correction, not a post-merge production observation or a natural alert delivery. Matcher thresholds, scoring, budgets, presentation dedupe, sender gates, workflows and production data remain unchanged. Readiness remains **NOT READY**; the sole Discord priority below is unchanged.

---

## COMPLETED — bounded natural Discord delivery

### Wire bounded Discord alerts to natural OLX and Vinted runs

**Priority:** P3 — one-shot alert delivery with existing final decisions  
**Current state, 2026-10-15:** `NATURAL DELIVERY PROVEN FOR BOTH SOURCES — request-latency persistence repaired; new measured natural sample pending`

The persistent delivery ledger and exact sender logs prove two real natural deliveries: OLX producer [38104505338](https://github.com/mistercimba/vinted-retro-search/actions/runs/38104505338) / sender [38105274051](https://github.com/mistercimba/vinted-retro-search/actions/runs/38105274051) on **2026-10-11**, and Vinted producer [38569115497](https://github.com/mistercimba/vinted-retro-search/actions/runs/38569115497) / sender [38569782415](https://github.com/mistercimba/vinted-retro-search/actions/runs/38569782415) on **2026-10-14**. Each selected one final intent, made one attempt, received **HTTP 204**, and persisted acknowledgement after 2xx. This closes the functional first-natural-delivery gate for both sources.

The sender measured `elapsedMs` but previously kept it only in runner temporary output. It now also persists validated request duration in the existing hash-only delivery record and emits it in aggregate logs and the Actions summary. Missing/invalid measurements remain `null`/unmeasured; no historical timing is backfilled or inferred from claim-to-ack timestamps. One POST, no retry, timeout, provenance and acknowledgement rules stay unchanged. Sustained delivery/latency readiness remains unproven; the two acknowledgements are not a statistical sample.

**Historical readiness through 2026-10-05:** `IMPLEMENTED — readiness remains NOT READY pending measured HTTP 2xx delivery`. The earlier observations below retain their original scope and are superseded by the dated evidence above for first-delivery status.

The bounded natural sample from 2026-09-27 through 2026-09-30 contains **19 current final-shortlist snapshots** and **1,126 evaluated listing rows**. Three rows across all surfaced classes had `shouldNotify=true` (2 OLX, 1 Vinted), but only **one** also passed the Discord final-class gate: an OLX Strong Deal. The Vinted `shouldNotify` row and one OLX row were not Strong Deal or GRANDA BLAST; no GRANDA BLAST appeared. These are short-window observations and may repeat listings across runs. Volume is partially measured, not a sustained-rate estimate. The 20-success-per-lane count remains informational, not a universal prerequisite.

**First natural run after PR #395 — OLX `36708215472`; Discord Natural Alert Delivery `36709651798`:** OLX completed successfully and published current state. GitHub records the producer event as `workflow_dispatch`, while the workflow's trigger classifier recorded `external_scheduler`; the sender accepted the event as natural. Qualification reported **0 eligible intents**. The sender attempted **0 messages**; claim, POST and acknowledgement steps were skipped. There was **no HTTP request**, no acknowledgement, and no HTTP latency measurement. This confirms the qualification and zero-intent path only: it does not validate delivery and does not indicate a sender failure.

The merged integration runs only after a successful, first-attempt OLX/Vinted producer run on `main`. It verifies natural trigger provenance and a current shortlist published by that exact run, then selects at most one final Strong Deal/GRANDA BLAST intent with `shouldNotify=true` and non-empty existing dedupe deltas. A separate hash-only delivery ledger reserves the intent before one Discord POST; an acknowledgement is recorded only after HTTP 2xx. Non-2xx, timeouts and uncertain outcomes are not retried, preventing workflow re-execution from sending a duplicate.

The merged implementation uses the existing `discord-shadow-canary` Environment and webhook. PR #395 checks used deterministic mocked transport; no dispatch or live Discord request is part of development or checks. The later manual synthetic invocation was separate from development and CI. After PR #401 merged as `999b4b7`, the separately authorized synthetic run [36846044115](https://github.com/mistercimba/vinted-retro-search/actions/runs/36846044115) returned HTTP 204 in 1,194 ms, made one attempt, and persisted acknowledgement after 2xx; see [the synthetic canary record](REALTIME_ALERTS_SYNTHETIC_CANARY.md#recorded-synthetic-evidence). This validates one synthetic transport/render/acknowledgement path only.

**Post-#406 natural evidence — 2026-10-05:** [the consolidated read-only record](NATURAL_MATCHER_DISCORD_VALIDATION_2026-10-05.md) covers 16 actual natural producer publications (9 OLX / 7 Vinted), all reporting matcher `m23`, and their 16 exact accepted Discord delivery runs. The publications contain 207 evaluated row occurrences; every current shortlist has zero `shouldNotify=true` rows. Each delivery reports zero eligible intents and zero attempts; claim, send and acknowledgement steps are skipped, with no HTTP request. Five additional deduplicated checkpoints made no fresh publication and their rejected delivery observations are excluded from the market-sample totals. For natural delivery, HTTP 2xx latency is currently unmeasured; no natural HTTP status was observed. Keep readiness **NOT READY**; synthetic success does not validate natural delivery. The Direct OLX Deal Recall audit remains closed.

## MAINTENANCE — external scheduler recovery and PriceCharting refresh

**2026-10-15 scheduler incident:** the shared GitHub scheduler token expired on 2026-10-02; both external jobs accumulated HTTP 401 failures and were disabled by cron-job.org. Native fallbacks continued to run. The administrator replaced the credential; read-only repository GET tests using each job's configured authentication returned HTTP 200. Both existing POST jobs were re-enabled with unchanged schedules and `force=false`, plus first-failure and recovery notifications. Natural OLX external dispatch [38726951560](https://github.com/mistercimba/vinted-retro-search/actions/runs/38726951560) started at **11:23 UTC** on 2026-10-15 and **completed successfully**, publishing `d3dbd6109100ec8ccd7bae42326f3017c41c9cda`. Its production marker records `status=success`, `triggerSource=external_scheduler`, that exact run ID and completion **11:34:43.727 UTC**. This validates restored OLX dispatch through publication. Vinted's next external slot is **19:20 UTC** and remains to be observed. No diagnostic production dispatch was made.

**PriceCharting:** the canonical **16,821-game** PAL snapshot is still dated **2026-09-04T22:23:23Z**. The audited refresh failure [36852233788](https://github.com/mistercimba/vinted-retro-search/actions/runs/36852233788) left the previous catalog intact: an ignored raw intermediate blocked rebase after validation. PR #403 already merged the explicit intermediate cleanup and clean-tree checks; current workflow tests cover that repair. The normal monthly full refresh remains **04:17 UTC on day 1**, next **2026-11-01**. Age is observed without an expiry policy and is not by itself evidence of incorrect prices. Normal marketplace PriceCharting HTTP budget remains zero. A one-off full scrape or cadence/budget change is not required to validate these code fixes.

**PAL refresh publication failure — 2026-11-01:** natural scheduled run [41301049746](https://github.com/mistercimba/vinted-retro-search/actions/runs/41301049746), attempt 1, job [124831848826](https://github.com/mistercimba/vinted-retro-search/actions/runs/41301049746/job/124831848826), ran 11:15:10–11:21:34 UTC on generation basis `13e7c1f9193289759b58eb23f11554ed1e5a3a85` (contains #403). Scraping/promoting 16,985 products, reconciliation, 14 search shards and repository validation passed. Raw removal was explicitly logged at 11:21:32; publication then failed closed on modified `data/notification-state.json`, before publish-basis-guard/rebase/push. Local-only commit `36adb5e6` was not published; there were no uploaded artifacts. The catalog, supplement and all 14 shards at inspected main `86d7ec1fbbbb1bad5c28a3cfa2df38034ce52d7a` retain the generation-basis blob hashes. Reconciliation output (4 vanished main entries / 8 identity URL changes) is log evidence only, not a remotely inspectable published report.

**Bounded correction prepared (#445):** three calls in `test-publish-fresh-listings.mjs` omitted `notificationStatePath`, allowing the test to write the checkout's default ledger. All successful publisher calls now share an explicit temporary ledger; assertions retain OLX/Vinted observations and repeated-OLX deduplication. `test-publish-fresh-listings-isolation.mjs` runs the actual suite from a disposable cwd and proves that an existing default ledger stays byte-identical and an absent one stays absent. The regression fails before the fix and passes afterward; it is wired into `npm run check` and `test:fresh-listings`. No production code, data, workflow, publish guard, budget or cadence changes. The monthly publication remains naturally unvalidated; no manual refresh/rerun/replay/retry was performed. This incident correction does not change the sole formal next action below.

## IMPLEMENTED — Vinted objective-priority retention repair

**State:** `DETERMINISTIC REAL-EVIDENCE REGRESSION PASSES — natural policy-v2 publication pending`

The frozen actual run [38649484914](https://github.com/mistercimba/vinted-retro-search/actions/runs/38649484914), published as `4af4d4e2820ede402776f00be3bf77d23697757f`, merged 299 carried and 219 discovered candidates; three were rejected before details, leaving **515** eligible uncached candidates. The old comparator retained **299 carried + 1 fresh**, evicting **215 / 216 fresh eligible** candidates, including **19 Zelda-classified** and **2 GameCube-classified** listings. Classification is queue evidence, not proof of an authentic game or profitable deal.

`test/fixtures/vinted-review-retention-2026-10-14.json` preserves the minimal original listing fields, source commits and exact published pending IDs/order. The regression reproduces that order and selected ID with the frozen old policy. Retention now compares existing tier, then **objective priority**, before the age-based tie-break. Age continues to protect detail selection within the retained queue; it no longer gives a lower-priority old listing a storage claim over a higher-priority new one. The same evidence now retains **268 carried + 32 fresh**, including all 19 previously evicted Zelda-classified leads. The two fresh GameCube leads remain outside the cap under unchanged objective priorities; this does not promise all new listings survive.

The **300-item cap**, protected-tier age exemptions, core/low expiry, one-navigation detail budget, visual/CeX budgets, cadence, feedback and terminal-failure handling stay unchanged. The exact detail selection on the frozen run also stays unchanged. Retention statistics carry `policyVersion: 2` for natural verification. Offline improvement is demonstrated; faster deals, future listing counts and natural behavior are not claimed yet.

## MAINTENANCE — safe delivery from verified failed-producer retries (2026-10-21)

**State:** `IMPLEMENTED — deterministic and CI validation; next naturally eligible retry remains to be observed`

OLX and Vinted outage recovery on 2026-10-21 completed in producer attempt 2 (OLX `39549250636`, Vinted `39561287759`). The two complete pipelines and their direct publication succeeded, but Discord Natural Alert Delivery was skipped solely because the upstream attempt was not 1. The Vinted shortlist published by that recovery contained one `shouldNotify=true` GRANDA BLAST; no sender request or acknowledgement resulted from the skipped workflow. This is a proven delivery *coverage gap*, not a transport failure, and the existing historical listing must not be resent without a separate evidence-backed operator decision.

The bounded fix admits a successful producer retry **only when every prior attempt is independently attested as failed/cancelled/timed out by GitHub's authenticated Actions attempt API**, and its exact current shortlist, source, run ID, attempt number, schedule provenance and persisted production-success marker all match. API uncertainty and malformed evidence fail closed. The sender still requires a first-attempt sender workflow, takes the `cex-shared-state` lock, claims the unchanged hashed intent durably before one allowed POST, never retries an uncertain POST and acknowledges only on HTTP 2xx. Successful-producer replays cannot claim eligibility, and old/replaced shortlists are not replayed. Tests use mocked attempt responses; they do not send Discord messages or manufacture marketplace scans.

This repair adds no marketplace queries or source-side budget and does not alter the unchanged normal producer cadence. The normal next Vinted retention evidence check below remains the sole formal `NEXT ACTION`; Discord retry natural coverage is a passive future evidence gate.

---

## EM CURSO — pesquisar a Wishlist pelo nome (#46, 22/12)

**State:** `IMPLEMENTED — avisos só dos muito baratos; falta confirmar o volume em produção`

**Decisão do owner (22/12):** pesquisar também pelo nome no Vinted e no OLX, com uma semana de teste sem avisos. Substitui, para este workflow, a reserva anterior de só o Discord Digest ler a Wishlist.

- `wishlist-name-search.yml` corre à parte, depois de cada run Vinted (10 nomes) e OLX (12 nomes). Prioritários duas vezes mais depressa.
- **Correção (22/12):** nas primeiras runs, 0 dos 285 jogos tinha teto na app, por isso nada foi pesquisado. Agora os jogos sem teto também são pesquisados e cada anúncio é comparado com o preço de venda da CeX. A semana recomeça.
- **Limite da CeX nos avisos 🎯 (pedido do owner, 22/12):** sem tetos, o resumo do Discord mostrava os jogos da Wishlist a qualquer preço. No Vinted e no OLX passam a sair só até ao preço de venda da CeX PT para o estado que o anúncio diz (`wishlist-price-reference.mjs`); sem estado dito, conta o mais baixo. O teto do owner continua a mandar. Um jogo sem preço CeX aparece marcado. O teste pela pesquisa por nome usa o mesmo limite e recomeça.
- Dependência: o catálogo CeX é de 16/12 (`refresh-incomplete-kept-previous`); os limites são os desse dia.
- Privacidade: Wishlist só em memória, registos só com contagens, erros nunca impressos, estado em cache do Actions só com HMAC, marcas e datas. Sem commits.
- «Escapou» = nunca visto pelas pesquisas por consola, ou sem a consola no título (o triage deixa-o cair).

**Resultado do teste (22 a 29/12):** 182 runs, 1 932 pesquisas, 0 falhas, 0 bloqueios. Entre 24 e 28/12, por dia, até ao preço da CeX e fora das pesquisas por consola: cerca de 219 anúncios no Vinted e 11 no OLX, ou seja perto de 65 linhas no Discord.

**Decisão do owner (29/12):** avisar só dos muito baratos, até metade do preço da CeX e com 10 € ou mais de poupança.

- Uma linha por jogo e no máximo uma mensagem por pesquisa, só com anúncios que as pesquisas por consola nunca viram. A página é aberta antes de avisar, para excluir repros, japoneses e estados diferentes.
- Sem preço CeX não há aviso. Uma descida de preço de um anúncio já visto também não avisa.
- Se a cache se perder, a primeira pesquisa de cada jogo fica calada durante 3 dias, para os anúncios antigos não chegarem todos juntos.

**Hipóteses a medir:** cerca de 15 linhas por dia (estimativa com 96 anúncios), e quantos anúncios avisados aparecem depois nas pesquisas por consola e se repetem.

---

## EM CURSO — limite de pedidos da CeX (#57, 22/12)

**State:** `IMPLEMENTED — falta confirmar uma atualização completa em produção`

- **Facto:** a última atualização completa do catálogo CeX foi a 16/12 às 06:54 UTC (376 pedidos, 16 616 jogos). Desde a run das 09:41 desse dia, todas param com HTTP 429 (Cloudflare 1015) ao fim de cerca de 20 pedidos seguidos. O código não tinha mudado.
- **Correção:** 1000 resultados por pedido em vez de 100 (55 pedidos na simulação), 4 s entre pedidos, espera até 120 s quando a CeX o pede em `Retry-After`, e a run para no primeiro 429 que persista em vez de insistir em cada consola.
- Sem proxies, troca de IP ou de identidade: o limite é respeitado. Um catálogo incompleto continua a não substituir o anterior.
- **Teste real (22/12, 15:14 UTC, fora do Actions):** 55 pedidos em cerca de 4 minutos, 16 618 de 16 618 resultados, nenhum 429.
- **Hipótese a confirmar:** o mesmo a partir do Actions. A janela exata do limite não é conhecida.

---

## CONCLUÍDO — limitar a fila de avaliações (#68, 29/12)

**Priority:** P0 — sem isto as pesquisas deixam de conseguir publicar por volta de 31/12
**State:** integrado (`4dd1751`, PR #69). Confirmado a 29/12 no Vinted (13:22 UTC) e no OLX (14:23 UTC): fila com 17,8 MB

**Factos (29/12, `fe21197`):** `data/marketplace-valuation-queue.json` tem 100,4 MB e o GitHub recusa ficheiros acima de 104,9 MB. Cresce cerca de 2,4 MB por dia. As avaliações terminadas (`snapshots`, 7383) nunca eram reduzidas e ocupam 96,8 MB; só 648 entram em `cex-review.json`.

**Mudança** (`retainSnapshots`, em cada run):
- Avaliação completa só para o que entra no relatório, até 30 dias depois da última vez que as pesquisas o encontraram.
- As restantes ficam num registo curto, com a impressão digital que evita avaliar o mesmo anúncio outra vez.
- Os registos sem sinal há mais de 180 dias saem. A 29/12 não há nenhum.

**Medido com os dados reais:** 100,4 MB → 17,6 MB; relatório 648 → 592 anúncios, os restantes iguais byte a byte.

**Hipótese:** ao ritmo da última semana, a fila estabiliza perto dos 50 MB. Rever se passar os 60 MB.

**Reversão:** o detalhe retirado continua no histórico Git (commit `fe21197` e anteriores).

---

## EM CURSO — abrir o anúncio antes de um 🎯 muito barato (#80, 02/01)

**Priority:** P2 — reproduções avisadas como se fossem pechinchas
**State:** em PR

**Facto:** os 🎯 do Vinted saíam só com o título. **Mudança:** a metade do preço da CeX ou menos, a página é aberta primeiro (até 8 por pesquisa, até 3 minutos). Reprodução, japonês ou outra consola: não avisa. Cartucho sem o vendedor dizer que é original: avisa com uma nota. Página que não abre: avisa como antes. O resumo do Vinted passa a correr no Windows com Edge, como a pesquisa pelo nome.

**Hipótese:** os três casos duvidosos da análise de #78 são reproduções; só se confirma a ler os anúncios.

**Reversão:** reverter o PR; nada fica guardado em `data/`.

## EM CURSO — qualidade dos avisos 🎯 (#78, 02/01)

**Priority:** P2 — preços em falta ou errados e anúncios que não são o jogo
**State:** integrado (`21eb822`, PR #79)

**Facto:** em 72 linhas 🎯 de 24 horas, 29 tinham falhas. **Mudança:** nomes da CeX comparados sem espaços, subtítulos nem «(2 Discos)», com uma tabela de nomes regionais (`cex-title-aliases.mjs`); edição Platinum e capa de cartão separadas; um jogo só citado («no tombi»), manuais, folhetos, Game & Watch, NTSC e reedições Limited Run deixam de contar. Com os mesmos dados, 18 das 29 desaparecem e 8 passam a ter o preço certo.

**Por fazer:** abrir o anúncio Vinted antes de um 🎯 muito barato (#80); poupança mínima (decisão do owner). Três jogos de Wii continuam sem preço porque a CeX os lista em «Wii Raridades», que o catálogo não marca como jogo.

## EM CURSO — avisos 🎯 e sequelas (#76, 29/12)

**Priority:** P2 — aviso de um jogo que não é o procurado
**State:** em PR

**Facto:** o aviso 🎯 habitual aceitava qualquer título com todas as palavras do jogo, por isso «Dino Crisis 2» contava como «Dino Crisis». **Mudança:** um número da série logo a seguir ao nome completo passa a ser outro jogo, exceto num lote que também traga o jogo procurado.

## EM CURSO — arranque duplo do Vinted (#70, 29/12)

**Priority:** P1 — há avisos 🔥 que não chegam ao Discord
**State:** integrado (`1fb544b`, PR #71). A 29/12 às 14:22 UTC o segundo arranque desistiu, como previsto. Falta ver um conflito real resolvido no Windows

**Resumo repetido (#72, em PR):** um arranque que não pesquisou também disparava o Discord Digest e repetia o resumo da outra run (OLX, 29/12 14:38 UTC). O digest passa a perguntar ao GitHub se a run pesquisou; em caso de dúvida, envia.

**Factos:** a 29/12, das 07h às 13h UTC, o agendamento do GitHub começou 2 a 7 minutos depois do agendador externo. Em 6 das 7 horas a run externa falhou ao publicar, por conflito em `notification-state.json`. Os registos dessas runs somam 13 avisos por enviar, e a run seguinte não os recupera.

**Mudança:**
- O agendamento do GitHub desiste se houver uma run externa da mesma hora ainda a correr.
- A publicação do Vinted usa `pull-rebase-notification-state.sh`, como a do OLX, que junta o registo de notificações.

**Limite:** se a run externa falhar depois de o agendamento desistir, a pesquisa volta só na hora seguinte.

---

## NEXT ACTION

### Um só 🎯 por anúncio do OLX, também para os que ficam na fila (#63)

**Priority:** P1 — pedido do owner (22/12)
**State:** integrado (`ee238e8`, PR #64); falta confirmar o primeiro resumo do OLX

**Factos:** em 8 runs (21 e 22/12), 359 dos 395 anúncios do OLX que o resumo tratou como novos já eram conhecidos, porque são reabertos a cada 6 h. Os anúncios na fila por abrir nunca eram comparados com a Wishlist.

**Mudança:** só no resumo do Discord.
- 🎯 só na primeira vez (`olx-seen.json` e as datas da fila). Descidas de preço e 👀 ficam iguais.
- Os cartões novos da fila são comparados logo na run que os encontra, com o mesmo limite de preço e os filtros de qualidade do OLX.
- Os que já estavam na fila tiveram uma passagem única a 22/12 (#65, PR #66), já retirada.

---

**Jogos da Wishlist sem a consola no título (#61, PR #62).**

**Priority:** P1 — pedido do owner (22/12)
**State:** integrado (`178eb3f`); falta confirmar `with the console to confirm` no registo do «Discord Digest»

**Facto:** a triagem do Vinted e a do OLX largavam estes anúncios antes de o resumo os comparar com a Wishlist.

**Mudança:** só no resumo do Discord, que é onde a Wishlist é lida. Triagem, avaliação e 🔥 não mudam.
- Vinted: anúncios novos da run (`new.json`) que não entraram no `fresh-delta`. OLX: anúncios vistos pela primeira vez na run, abertos ou ainda na fila.
- A consola fica certa se a descrição a disser; fica «por confirmar» se só a pesquisa dessa consola encontrou o anúncio. Outra consola no texto, ou outro número na série, exclui.
- O limite de preço é o mesmo dos outros 🎯. Os certos saem primeiro.

**Limite:** estes anúncios não estão nas Ofertas, por isso não têm «reportar».

**Teste da pesquisa por nome (#46):** continua a contar estes anúncios como «escapou», para a semana ser comparável; o resumo passa a dar também os preços só dos nunca vistos.

**Observado:** repetidos e fila do OLX, tratados em #63.

---

**Não perder os 🔥 do Vinted quando o OLX publica a seguir (#59, PR #60).**

**Priority:** P1
**State:** PR em revisão; depois do merge, confirmar `snapshot=recovered` na entrega de uma hora em que correm os dois (08, 11, 14, 17, 20 ou 23h UTC)

**Facto:** o envio do Vinted espera pelo OLX, que substitui a lista, e era recusado. Perda confirmada: Mario Party Advance, run das 11:20 de 22/12.

**Mudança:** o envio lê a lista que a sua própria run publicou, até 60 minutos depois de ela acabar. As validações e o registo que impede repetidos mantêm-se.

---

**Vários 🔥 da mesma run numa só mensagem (#52, PR #53).**

**Priority:** P1 — continuação de #44
**State:** integrado (`9b5fa62`); falta confirmar o próximo envio e `listings=` no registo de «Discord Natural Alert Delivery»

**Facto:** saía 1 anúncio por run e os outros 🔥 dessa run perdiam-se (7 de 18 na amostra de 18 a 22/12).

**Mudança:** continua a sair no máximo 1 mensagem por run. Com 1 🔥 fica igual; com vários, uma linha por jogo. Se não couber, saem primeiro os links «reportar» e depois os últimos anúncios. Todos os anúncios da mensagem são reservados antes do envio.

---

**Filtrar reproduções e ler o estado no texto do anúncio (#48, PR #49).**

**Priority:** P1 — pedido do owner (22/12)
**State:** integrado a 22/12 (PR #49, `ca6a7cd`); correção dos plurais em revisão (#50)

**Factos (22/12):** 29 dos 38 anúncios Vinted com 🔥 em `cex-review.json` foram avaliados sem descrição. Nas descrições guardadas, vendedores de packs Zelda GBA escrevem «fabricados actualmente» ou «cartuchos de reproducción», que a regra antiga não apanhava.

**Mudança:**
- `listing-text-signals.mjs` lê título e descrição (PT, ES, FR, EN e algum IT, DE, NL), sem IA: reprodução, «diz ser original» ou não diz; completo, com caixa sem manual, só o jogo, ou selado. Negações («pas de reproduction») e caixas refeitas não contam como jogo falso.
- Reprodução assumida, ou admitida como possível, é `Pass`; se estiver no título, também sai do resumo do Discord.
- `vinted-deal-description.mjs` abre até 4 páginas por run, só de candidatos a 🔥 sem descrição, e volta a avaliar. Se a página não abrir, o alerta sai e diz que só o título foi lido.
- O alerta 🔥 ganha uma linha com o estado e a origem que o anúncio declara.

**Medido em 4 590 anúncios já avaliados:** 1 🔥 passa a `Pass` («cartmod»), 2 passam a 🔥 por a descrição dizer que é só o cartucho, 46 mantêm-se. O efeito de abrir as descrições só se mede em produção.

**Primeira run (22/12, 09:20):** 1 candidato a 🔥, 1 descrição lida, 0 falhas. O alerta (Yo-kai Watch 2, 9,90 €) dizia «Não diz se está completo», mas a descrição tinha «scatola originale e manuali»: faltavam os plurais de caixa e manual.

**Limites:** um vendedor que não diga nada, ou minta, não é apanhado; as fotos não são analisadas aqui. Jogos em disco do Vinted sem estado no título continuam sem 🔥: em 17 runs houve 29 com preço de negócio, que só a descrição pode confirmar.

**Hipótese:** os Zelda de GBA/GBC soltos a cerca de 10 € são reproduções (não confirmado).

---

**Todos os jogos do Vinted, com Switch, podem dar 🔥 (#44, PR #45).**

**Priority:** P1 — decisão do owner (22/12)
**State:** integrado (`4930123`); confirmado na run Vinted das 09:20 de 22/12: 3 anúncios comparados, 0 erros CeX, primeiro 🔥 `first-deal` entregue (HTTP 204)

**Factos (22/12):** uma run traz até 272 anúncios novos no Vinted e o limite é de 40 pedidos à CeX. O shortlist tem 10 lugares e estava cheio com 10 anúncios Zelda já alertados entre 10/12 e 21/12, por isso um 🔥 novo com pontuação mais baixa não chegava ao Discord.

**Mudança:**
- `vinted-fresh-valuation.mjs` escolhe até 20 anúncios novos por run que pareçam baratos face ao catálogo CeX local. O catálogo, mesmo antigo, é só uma pista: a referência é sempre a resposta da CeX em direto.
- `notification-state.mjs`: a primeira avaliação que dá 🔥 passa a alertar. A pesquisa rápida regista cada anúncio novo antes de haver preço de referência, e por isso o alerta contava como já dado: há 30 anúncios Vinted 🔥 no registo que nunca puderam alertar.
- `deal-shortlist.mjs` põe à frente os 🔥 que ainda não alertaram.
- A valorização isolada do OLX SERP não recebe anúncios do Vinted.

**Medido com a pista (61 runs, 18–22/12, preços CeX de 16/12 e PriceCharting local):** 18 anúncios com 🔥, cerca de 5 por dia; 7 são Zelda de GBC/GBA a cerca de 10 € e 6 são de Switch. Estimativa: os preços da CeX em direto podem dar outro resultado.

**Limites conhecidos:** o alerta imediato envia 1 anúncio por run, por isso numa run com vários 🔥 só o primeiro chega ao Discord (na amostra, 7 dos 18 perdiam-se assim). Jogos em disco (PS1, PS2, GameCube, Wii) sem o estado no título continuam sem poder dar 🔥, pela regra de segurança existente.

**Hipótese:** os Zelda de GBC/GBA a cerca de 10 € são reproduções (não confirmado) e continuam a poder dar 🔥.

---

**Integrado a 22/12 — Retirar as pesquisas de Zelda, lotes e consolas (#42, PR #43, `ccd77d3`).** Confirmado nas runs das 08:20 (Vinted) e 08:23 (OLX). Histórico abaixo.

**Priority:** P1 — pedido do owner (15/12, confirmado a 22/12)
**State:** integrado e confirmado a 22/12

**Factos (22/12):** 13 das 29 pesquisas Vinted e 38 das 59 OLX eram de Zelda, lotes ou consolas. Dos 15 anúncios Vinted com 🔥 no shortlist desde 08/12 e pesquisa de origem conhecida, 13 só apareceram nas pesquisas Zelda, 12 deles entre 9,98 € e 10,99 €.

**Mudança:**
- `config/`: ficam 16 pesquisas Vinted e 21 OLX, por consola. No Vinted todas têm a mesma vez (no máximo 3 runs de intervalo, antes até 14); no OLX correm todas em cada run.
- `scripts/targets/`: apagados `zelda`, `bundle` e `console-lead`. `listing-kinds` só reconhece lotes e consolas, para não serem avaliados como um jogo solto.
- Consolas soltas deixam de ser candidatas. `looksLikeConsole` ficou mais preciso, porque «Dick Tracy Sega Master System» ou «MERCS Sega Master System» passavam por consola e seriam perdidos.
- Retirado `vintedHighlightsToValue`.

**Efeito medido (teste dourado, 865 Vinted + 1 410 OLX):** saem do Vinted 14 consolas, 19 lotes sem consola única no título, 14 «Zelda» sem consola no título e 3 GBA SP; entram 20 que antes eram tomados por consolas caras.

**Limites conhecidos:** um jogo sem a consola no título não é candidato. Já era assim para todos menos Zelda; agora é igual para todos (20 de 213 Zelda em 4 dias). Os 🔥 do Vinted ficam limitados aos poucos anúncios revistos com detalhe ou foto, até o owner decidir que jogos devem ser valorizados.

**Hipótese:** os Zelda a cerca de 10 € são reproduções (preço e títulos repetidos; não confirmado).

**Fora deste passo:** prioridades Zelda/GameCube em `deal-score`, `deal-recall-audit*`, `vinted-visual-*` e na fila de revisão.

---

**Concluído a 15/12 — Discord: só Wishlist, acompanhados e muito baratos (#40, PR #41).** Histórico abaixo.

**Priority:** P1 — pedido do owner (15/12)
**State:** PR em revisão; depois do merge, confirmar as próximas runs Vinted (:20), OLX (:23) e CeX (:40)

**Factos (15/12):** 35 resumos nas últimas 24 h (Vinted 17×/dia, OLX 8×, CeX 6×; cada um até 3 mensagens). O resumo Vinted das 12:21 tinha 17 destaques (9 Zelda, 4 lotes, 3 consolas, 1 jogo) e 4 328 caracteres. Alertas imediatos 🔥: 8 entregues desde 22/10. O owner deixou de ler os resumos e pediu para tirar as preferências fixas.

**Mudança (`scripts/discord-digest.mjs`):**
- saem do resumo ⭐ Zelda, ⭐ Lotes, 🕹️ Consolas, «⭐ Alvos prioritários» CeX, os negócios do shortlist, as linhas «↳» de avaliação (#30) e o rodapé de contagens;
- ficam, uma linha por jogo com o título como link: 👀 «Acompanhar», 🎯 Wishlist até ao teto (e as suas descidas de preço), 🔥 alertas CeX com veredicto BUY (não WATCH);
- «muito barato» no Vinted/OLX continua a ser só o alerta imediato (Strong Deal / GRANDA BLAST), sem repetição no resumo;
- run sem nada disto → nenhuma mensagem (`QUIET_WHEN_EMPTY`).

**Hipóteses:** o volume passa a depender só do tamanho e dos tetos da Wishlist (não medido: a Wishlist é privada). Os vários «Zelda A Link to the Past GBA» a 9,99 € classificados GRANDA BLAST a 15/12 parecem reproduções; um filtro anti-repro pode ser preciso antes de confiar nos 🔥.

**Fora deste passo:** as pesquisas Zelda/lotes/consolas (`scripts/targets/`) e a valorização dos destaques (`vintedHighlightsToValue`) continuam iguais; retirá-las é um passo separado, com o teste dourado.

---

**Concluído — Avaliação de cada anúncio nos alertas do Discord (#30).** A linha «↳» deixou de ir para o Discord em #40; `listing-evaluation.mjs` e a avaliação no shortlist ficam. Histórico abaixo.

**Priority:** P1 — pedido do owner (10/12)
**State:** passos 1 (#31), 2 (#32), 2b (#33) e 3 integrados

Facto: o Discord só mostra avaliação na secção «🔥 Negócios»; Wishlist e alvos prioritários vão sem veredicto. No `deal-shortlist.json` de 10/12, 4 dos 10 «negócios» eram falsos (só o manual, pack com bolsa de exposição, duas edições japonesas). Decisão do owner: avaliação determinística com os dados existentes (opção 1), sem IA por agora.

**Passo 1:** `scripts/listing-evaluation.mjs` (puro, ainda não ligado):
- `listingContents`: completo, só o jogo, só manual/caixa, com acessório, japonês ou por confirmar;
- referências: PriceCharting PAL da condição certa, ou preço de venda/dinheiro da CeX;
- veredicto: `good` se o preço ≤ dinheiro CeX ou ≤ 75% PriceCharting; `fair` se ≤ 90% venda CeX ou ≤ 110% PriceCharting; senão `expensive`; `check` quando não é o jogo; `unrated` sem referência;
- nos lotes: unidades, € por jogo e até 3 jogos reconhecidos com valor.

`scripts/test-listing-evaluation.mjs` usa 14 anúncios reais (`test/fixtures/listing-evaluation-cases.json`); os 4 falsos de 10/12 dão `check`.

**Hipótese:** os limiares (dinheiro CeX / 75% / 90% / 110%) são um ponto de partida e o owner afina-os depois de ver alertas reais.

**Passo 2 (Discord):**
- negócios, acertos da Wishlist e alvos prioritários passam a ser agrupados pelo veredicto (✅ / 🟡 / 🔴 / ⚠️ / ⚪), cada um com uma linha `↳` de explicação;
- `buildDigest` lê `data/cex-review.json` (`reviewIndex`); um negócio do shortlist sem entrada usa as suas próprias referências CeX/PriceCharting;
- `listingContents` reconhece «novo, selado» (com referência PriceCharting novo) e decorações (quadros, posters, canecas…);
- resumos com mais de 2 000 caracteres são divididos por secções em até 3 mensagens (`splitDiscord`), cada uma com uma única tentativa, e uma falha pára as seguintes.

**Facto (10/12):** com os dados reais, os 7 destaques Vinted e 8 de 17 OLX ficam «sem avaliação ainda», porque `cex-review.json` só cobre a fila de valorização (113 anúncios). Alargar essa cobertura aos destaques do Discord fica para depois do passo 3.

**Passo 2b (cobertura dos destaques):** `enrich-cex.mjs` acrescenta às descobertas da valorização os destaques Vinted da corrida atual (`vintedHighlightsToValue`: Zelda, lotes prioritários e consolas baratas de `data/fresh-delta-vinted.json`, sem os cortados e sem os que já vêm em `new-review.json`). Só com o texto, sem pedir o detalhe, e dentro da capacidade da fila que já existe (`CEX_MAX_QUEUE_ITEMS`). Corrida isolada sobre os dados de 10/12: 10 destaques, 5 jogos soltos entram na fila; os 5 lotes ficam `deliberately-unknown`, porque sem descrição não há componentes, e continuam a aparecer «sem avaliação ainda», como deve ser. Os acertos da Wishlist ainda não entram, porque a pesquisa Vinted não lê a Wishlist (o token só existe no workflow do Discord); dar-lhe essa leitura é uma decisão do owner.

**Passo 3 (origem do shortlist):** `scoreDeal` usa o mesmo `listingContents` da avaliação: manual, caixa ou edição japonesa → `Pass` (nunca comparados com a referência do jogo PAL); um anúncio que nomeia um acessório (bolsa, expositor…) fica no máximo `👀 Watch`. O sinal `listingContents` fica no `dealScore`. Efeito medido sobre os 123 anúncios avaliados de 10/12: mudam só os 5 falsos negócios (handleiding, duas Majora/Ocarina JAP, Oracle of Seasons JAP → `Pass`; pack com funda expositora → `👀 Watch`); os outros 118 ficam iguais. Teste com as valorizações completas desses anúncios (`test/fixtures/deal-contents-guard-cases.json`).

**Facto (10/12, 12:24):** depois do merge do passo 3, o shortlist ainda mostrava os 5 falsos negócios, porque os anúncios valorizados em corridas anteriores entram no relatório com o `dealScore` guardado. **Correção:** `buildMarketplaceValuationReportView` volta a calcular o `dealScore` de cada snapshot com a política atual, sem pedidos à CeX nem à PriceCharting. Sobre a fila real de 10/12, mudam só esses 5 anúncios.


**Concluído a 08/12 — Refactor de alvos de pesquisa (#19, fechada).** Histórico abaixo.

**Priority:** P2 — reduzir o acoplamento antes de retirar o Magic  
**State:** PRs 0–4 integrados (#20–#24); PR 5 (retirar o Magic) em revisão; depois do merge, confirmar a primeira pesquisa Vinted e OLX e fechar #19

Facto medido a 03/12/2026: cada alvo está escrito à mão em várias fases (Zelda em 21 ficheiros de código, Console lead em 13, Magic e Bundle em 11, Sega em 8). Plano aprovado pelo owner na Issue #19: PR 0 teste dourado; PRs 1–4 mover as regras para `scripts/targets/` sem mudar resultados; PR 5 retirar o Magic.

**PR 0 (rede de segurança):** `scripts/test-target-golden.mjs` passa 863 anúncios Vinted e 1 405 OLX públicos e congelados (`test/fixtures/target-golden-listings.json`, só texto, sem dados do vendedor ou do owner) pelo triage, fila de revisão Vinted, plataforma Fresh, identificação de alvo OLX, tipo de negócio, rejeição, prioridade e filtro de qualidade, e compara com `test/fixtures/target-golden-expected.json`. Também falha se deixar de cobrir as categorias `bundle`, `console-lead`, `magic-bulk`, `zelda-nes` ou os alvos OLX Magic Bulk, Zelda NES, GameCube e Mega Drive. `triage.mjs` passou a exportar `classify`/`triageItems` e só corre como script quando é o ponto de entrada; o resultado como script ficou idêntico (`candidates.json`/`.md` comparados sobre os mesmos dados).

**Hipótese ainda por provar:** a amostra cobre todos os ramos específicos de cada alvo. Se um PR do refactor mexer num ramo sem caso no fixture, acrescentar anúncios ao fixture nesse PR antes de mover a regra.

**PR 1 (registo + triage):** `scripts/targets/` tem um módulo por alvo (`zelda`, `magic`, `bundle`, `console-lead`, `platforms`) e um registo (`index.mjs`). O triage Vinted percorre `VINTED_TRIAGE_RULES` por `order` (a cascata original: Zelda 10–30, Magic 40, Zelda 50–60, Bundle 70, Console lead 80, consola isolada 90, jogo por plataforma 100); as secções do `candidates.md` vêm de `VINTED_REPORT_SECTIONS`. `triage.mjs` deixou de nomear Zelda, Magic ou limiares de consola; ficam apenas as duas frases de introdução dos relatórios, a editar no PR 5. Teste dourado sem diferenças; `candidates.json`/`.md` como script idênticos aos de `main`. `scripts/test-target-registry.mjs` garante ids e ordens únicos e que todos os módulos estão registados. `publish-basis-guard` trata `scripts/targets/` como código do runtime Vinted.

**PR 2 (OLX):** primeiro alargou-se a rede de segurança, ainda com o código antigo: o teste dourado passou a registar também a pontuação OLX (`dealScore`, agora exportado), `looksLikeConsoleTitle` e a descoberta estratégica, e ganhou 5 anúncios OLX escritos à mão (`test/fixtures/target-golden-synthetic.json`, ids `synthetic-*`) para os ramos que a amostra real nunca atingia (falso Zelda NES, falsos Magic com e sem pesquisa Magic, rejeição «Magic não é bulk», lote Magic na descoberta estratégica); o teste falha se algum destes ramos deixar de estar coberto. Depois, cada módulo de alvo passou a declarar as suas regras OLX: identidade por texto (`olxTextTargets`, cascata por `order`: Zelda NES 10, Magic 20, consolas 100–290, Zelda 900), prioridade base e mínimos, tipo de negócio, rejeições, bónus de pontuação, regras do filtro de qualidade e exceções da descoberta estratégica. `search-olx.mjs`, `olx-quality-filter.mjs` e `olx-discovery-evidence.mjs` leem o registo e deixaram de nomear Zelda ou Magic nas regras; os limiares de consola barata passaram a existir num só sítio (`targets/console-lead.mjs`, antes duplicados). Teste dourado sem diferenças (863 Vinted + 1 410 OLX); comparação extra sobre os 1 567 anúncios de `data/olx-candidates.json` e `data/olx-detail-cache.json`, código antigo contra novo, com resultado idêntico. Ficam para depois: os pesos dos grupos de pesquisa no detalhe (`DETAIL_GROUP_WEIGHTS`, configuração de pesquisa), os textos dos relatórios OLX (PR 5) e as menções em `olx-serp-review`, `olx-visual-budget-policy` e `olx-listing-evidence` (PR 4).

**PR 3 (fila Vinted, correção de plataforma, Fresh):** primeiro alargou-se a rede, com o código antigo: o teste dourado regista a categoria/rótulo depois da correção de plataforma pelo título, uma correção forçada para GBA e Mega Drive em cada anúncio Vinted (atinge o ramo de cada categoria, Nintendo e não-Nintendo) e a plataforma Fresh dos anúncios OLX; 2 anúncios Vinted escritos à mão cobrem a negação «sem Zelda» e um lote Magic. Depois, os módulos de alvo passaram a declarar: rejeições antes do detalhe (`vintedPreDetailRejectRules`), prioridade base da fila (`vintedReviewBaseRules`, cascata Zelda NES 10, Zelda 20, GameCube 30, PS1/PS2 40, Nintendo 50, Magic 60, Sega 70; 220 por omissão), bónus da fila (`vintedReviewBonuses`), categoria/rótulo mantidos na correção de plataforma (`vintedPlatformCorrections`) e aliases Fresh (`freshPlatformAliases`). `vinted-review-queue.mjs`, `vinted-platform-evidence.mjs` e `fresh-listings.mjs` deixaram de nomear Zelda, Magic, lotes ou consolas baratas nas regras. Como o enrich Vinted passa a importar `scripts/targets/`, o `publish-basis-guard` trata esta pasta também como runtime do enrich. Teste dourado sem diferenças (865 Vinted + 1 410 OLX); comparação extra código antigo/novo sobre `latest.json`, `vinted-review-queue.json`, `candidates.json`, `new-candidates.json` e `fresh-listings.json` (3 000 resultados) idêntica.

**PR 4 (pesos de pesquisa OLX, orçamento de fotos, cartões Fresh OLX):** primeiro alargou-se a rede, com o código antigo: o teste dourado regista o peso de cada grupo de pesquisa no detalhe (`detailGroupWeight`, agora exportado), a prioridade do orçamento de fotos (`olxVisualEvidencePriority`) e a evidência do cartão Fresh OLX (`olxFreshCardEvidence`), com verificação de cobertura do cartão `magic-title`. Depois, os módulos de alvo passaram a declarar `olxDetailGroupWeights`, `olxVisualBudgetBonuses` e `olxFreshSearchIdentities`; `search-olx.mjs`, `olx-visual-budget-policy.mjs` e `publish-fresh-listings.mjs` leem o registo. Teste dourado sem diferenças; comparação extra código antigo/novo sobre os 1 377 detalhes de `data/olx-detail-cache.json` (8 285 resultados) idêntica. `olx-serp-review` e `olx-listing-evidence` só usam os tipos genéricos «Bundle»/«Console lead», sem alvos, e ficam como estão.

**Facto (fora do âmbito):** as fases de valorização, auditoria e enriquecimento (`deal-score`, `deal-recall-audit*`, `vinted-visual-evidence`, `vinted-detail`, `cex-match`) ainda nomeiam Zelda/GameCube como estratos prioritários. Nenhuma nomeia Magic, por isso não bloqueiam o PR 5. O filtro `isMagicCards` do `discord-digest` fica por decisão do owner (pesquisas genéricas podem apanhar cartas).

**PR 5 (retirar o Magic):** apagado `scripts/targets/magic.mjs` e retirado do registo; frases Magic dos relatórios (`triage.mjs`, `search-olx.mjs`, `refine-olx-output.mjs`, `resurface-price-drops.mjs`) e a exceção `magic|mtg` da exclusão PSP removidas. Testes com casos só de Magic (`test-olx-quality-filter`, `test-olx-discovery-evidence`, `test-olx-game-console-classification`) passaram a afirmar que o Magic já não é alvo. Teste dourado atualizado com `UPDATE_TARGET_GOLDEN=1`: mudaram 68 anúncios (1 Vinted + 67 OLX) e todos têm Magic no título ou na descrição ou vieram da antiga pesquisa Magic. Comparação extra com os dados atuais: 60 diferenças no OLX e 1 no Vinted, todas em anúncios com Magic. O filtro `isMagicCards` do `discord-digest` fica, por decisão do owner.

Primeiras pesquisas Vinted e OLX depois do PR 5 terminaram bem; Issue #19 fechada.

A ação anterior (catálogo PSX #448 e R5 #443) foi concluída no repositório privado da Collection; as Issues estão fechadas.

# ACTION QUEUE

## Passive evidence follow-up — Vinted retention

### Preserve the existing natural retention validation

**Priority:** P1 — prevent avoidable loss before bounded detail analysis

**State:** `IMPLEMENTED — await the next normal successful Vinted publication`

Check the next normal producer's current queue/review generation for `retention.policyVersion: 2`, the unchanged 300-item cap and one-detail ceiling, consistent generation publication, and objective-priority retention when capacity is saturated. Compare the published evidence with the same frozen-policy harness; do not assume the future input matches the October 14 fixture or require a fixed count of new leads. Keep the existing age-based detail fairness and safety gates. No manual dispatch, rerun, retry or observation automation is needed.

Passive independent follow-ups remain: the next naturally eligible Discord send should persist measured HTTP duration; #413's unexercised OLX cache recovery / legacy-policy migration paths and #324's actual billed spend/headroom need their own evidence. They do not justify manufacturing runs or claiming those gates passed.


### F4 — CeX Scout category completeness beyond Algolia pagination window

**Priority:** P1 — independent CeX deal-source recall  
**State:** `F4 — VALIDATED`

The external technical audit dated 2026-09-16 identified incomplete CeX category retrieval as finding F4. PR #310 (`Fix F4 CeX Scout pagination completeness`) added allowlist-first retrieval, category completeness telemetry and fail-safe catalog preservation, but its first live run exposed Algolia's 1000-hit accessible pagination window: `Playstation2 Jogos` reported **1457 expected / 1000 fetched / complete false**, and the previous complete catalog was correctly preserved.

PR #311 (`Complete CeX categories beyond Algolia result window`) fixed the root cause generically with deterministic recursive numeric-range partitioning, stable-identity dedupe, count reconciliation and fail-closed guards. PR #311 merged as `c01538a8444efbce4ade896a4872d11d956df1d0` at **2026-09-16 12:00:19 UTC** after its PR Checks passed.

**Final live production validation — CeX Value Scout run #182, attempt 2 (run `35081927431` / job `104785349263`), 2026-09-16:** the workflow synced to merged `main` at `c01538a`, completed successfully and published generated-data commit `f4a78ef199e427a465433d1e3208c30fb744b6fd`. All **14/14 allowlisted categories** were complete: aggregate **4692/4692 unique hits (100% coverage)**, **0 duplicate hits**, and `cexCatalogComplete: true`. `Playstation2 Jogos` recovered **1455/1455** unique hits using `numeric-range:sellPrice`, with **3 partitions**, max depth **2**, **37 total requests / 27 partition requests**, and `complete: true`.

The local CeX catalog was genuinely refreshed and published: **4213 -> 4666 games**, old blob `e2c724c8750adacaec3cc566b643380a812a38af` -> new blob `d77b927c943a0b97994ca63a0b1006f382550fcc`. The final post-processed `data/cex-value-scout.md` retains `CeX fetch completeness: 4692/4692 (complete)`. The normal Scout remained healthy with **35 BUY / 65 WATCH**, **0 PriceCharting HTTP requests**, and no CeX completeness errors.

**Decision:** F4 is validated. Keep the fail-closed invariant: any future category that cannot prove `uniqueHits === rootNbHits` must preserve the previous complete catalog. Do not advance the operational `NEXT ACTION` here.

### F5 — Vinted durable seen-state retention

**Priority:** P2 — prevent false-new Vinted rediscovery from arbitrary history truncation  
**State:** `F5 — VALIDATED`

External-audit finding F5 was revalidated against current `main`. The collector still truncated `data/seen.json` with `.slice(-10_000)`, contradicting the durable-state policy in `docs/data-policy.md`. The normal production wrapper already retained a pre-search durable baseline and repaired the collector output after discovery, so the direct production impact was partially mitigated, but correctness still depended on a compensating layer and direct collector execution remained vulnerable.

**F5 correction:** remove count-based truncation at the collector itself, normalize the existing array / legacy `{ ids: [...] }` state before dedupe, retain all seen IDs durably, keep existing feedback-driven explicit pruning and atomic writes, and expose the resulting `seenCount` alongside the existing `newCount`. No TTL is introduced because the current durable state has no trustworthy per-ID timestamps or established temporal-retention policy. No storage migration is included; Git-backed storage is a separate concern.

Deterministic regression covers >10k retention, old-ID reobservation staying non-new, genuinely new IDs, persistence/reload, duplicate IDs, legacy schema compatibility, feedback suppression and a significantly larger retention fixture. Focused validation and the full `npm run check` passed in hosted run `35096521461`; PR #314 PR Checks also passed.

**Final live production validation — Vinted run `35139963487`, 2026-09-16:** discovery executed with `execute=true`, found **541 unique actionable listings / 445 new**, and the later production commit `11aa765d09bd07734e941375c2f9cc6b8f4d30aa` persisted `data/seen.json` as blob `f6f1a292779d29daf068ad1561a3698779177115`. The file changed **+446 / -1** at the previous tail: the single deletion is the old final line gaining a comma, followed by **445 appended IDs**, preserving the prior **20,984** IDs and yielding **21,429 unique IDs** with no unexplained fall-back to 10,000. F5 is therefore validated in production. The Direct OLX Deal Recall audit is closed; the then-current operational `NEXT ACTION` was “Wire bounded Discord alerts to natural OLX and Vinted runs”. F5 does not change Vinted budgets, rotation, queues, enrichment, visual work, matching, Deal Score, CeX, PriceCharting or OLX behavior.

### Shared Scrappa provider-capacity incident (#293)

**Priority:** P1 — operational source health / Vinted fresh-listing recall  
**State:** `RESOLVED — OLX AUTOMATIC SCRAPPA OFF; VINTED DIRECT PRODUCTION VALIDATED; NORMAL SCRAPPA CONSUMPTION ZERO`

Issue #293 exposed two separate consumers of the same repository `SCRAPPA_API_KEY`: Vinted live discovery and the temporary OLX Fresh/SERP recovery lane. The original incident analysis correctly identified the shared quota, but the operational conclusion was too broad: **now that Direct OLX Heavy is healthy and authoritative, there is no current product justification for spending Scrappa credits on automatic OLX SERP recovery every 30 minutes.**

Observed evidence on 2026-09-15:

- Vinted persisted `reason: scrappa_quota` after quota/subscription exhaustion and correctly preserved previous healthy data instead of publishing an empty market;
- OLX SERP recovery made three provider requests, two succeeded and the third returned HTTP 403 with Scrappa's `ran out of free requests` / subscription message;
- the latest inspected Direct OLX Heavy run still completed **100/100 search requests with 0 search errors** and **90/90 detail attempts successfully**; its publication was later blocked only by the normal stale-generation guard after `main` changed during the run;
- OLX total-search failure is already fail-closed through `assertOlxSearchHealthy()` and covered by regression; partial SERP failure remains visible as degraded provider evidence.

The old automatic OLX Fresh/SERP cadence was **3 provider queries every 30 minutes**, or about **4,320 successful requests per 30 days**. That temporary recovery cadence dwarfed Vinted's normal six-search budget twice daily (up to about **360 search requests per 30 days**, before detail/retry overhead) and was the dominant avoidable Scrappa consumer.

**Decision:**

- automatic OLX Fresh/SERP execution is disabled while Direct OLX Heavy remains healthy;
- the recovery workflow/code is retained as an explicit **manual fallback only** so it can be deliberately invoked if new evidence shows Direct OLX has materially degraded;
- normal OLX operation must therefore consume **zero Scrappa credits**;
- do not re-enable the 30-minute SERP cadence merely because credits become available;
- do **not** buy/restore Scrappa capacity merely to recover Vinted: PR #300 proved a first-party direct-browser replacement and the production cutover is now the preferred recovery path;
- do **not** add quota-driven retries, increase request budgets, spoof request identity, use proxies/private endpoints or weaken fail-closed semantics.

This changes the capacity problem materially: the ~4.3k/month OLX SERP spend is intentionally removed rather than funded. Keep #293 open only for the still-unresolved Vinted source-health portion and for validation that OLX automatic provider consumption remains zero.

### Vinted direct-provider replacement (#299)

**Priority:** P1 — remove the remaining external marketplace-discovery provider dependency  
**State:** `PRODUCTION VALIDATED — NORMAL EXTERNAL-SCHEDULER RUN #131 GREEN END TO END; 0 SCRAPPA`

PR #300 merged the provider-neutral Vinted search/detail foundation after all three validation lanes passed on the same head: standard PR regressions, the bounded Windows browser canary, and the full direct-browser shadow pipeline.

Evidence captured on 2026-09-15:

- production-like public search `zelda gamecube + catalog[]=3002 + newest_first` returned HTTP 200 and **96 parseable listings**; sampled rows normalized into the existing hunter contract with stable ID/title/price/currency/condition/URL;
- a direct public item page returned HTTP 200 with description and 12 public photos;
- full real-pipeline shadow used **6/6 direct provider requests**, produced **532 unique actionable listings**, **452 new listings**, **330 plausible triage candidates**, and completed **1/1 direct item detail**;
- the last healthy Scrappa production snapshot on 2026-09-14 used the same 6-request budget and produced **539 unique listings / 419 new**, so direct-browser recall is in the same order of magnitude despite a different query rotation and later market state;
- both direct runs used **0 Scrappa requests / 0 credits**;
- captured Scrappa data already had `sourcePlatform` / `sourceCategory` null on ordinary rows, and current feedback has no seller-level suppressions, so the direct contract does not remove an active safety gate.

First normal Direct production run `35013040267` was dispatched by the external scheduler at 19:20 UTC on 2026-09-15. Discovery itself was healthy: **6/6 direct-browser search requests**, **552 unique actionable listings**, **500 new**, **371 plausible candidates / 343 new candidates**, **343 Fresh rows published**, and **0 Scrappa credits**. The run then failed at the cross-job handoff because Git Bash and the Node-based artifact action resolved `/tmp/vinted-discovery-state.tgz` differently on the Windows runner; Fresh had already published successfully, but heavy enrichment was skipped. PR #303 moves the artifact boundary to `${{ runner.temp }}` / `$RUNNER_TEMP` and adds a Windows-specific regression. Do not change discovery/detail budgets or deal semantics for this defect; validate the existing 19:50 UTC native fallback after the fix merges.

A follow-up disposable two-job Windows canary (`35022465965`, PR #304) reproduced the exact cross-job boundary and exposed the remaining GNU tar drive-letter edge case before another production run. With `tar --force-local` on both archive creation and extraction, the canary completed end to end: **552 unique actionable listings**, **509 new**, **6/6 direct discovery requests**, artifact upload, download and restore on a second Windows runner, **1/1 direct-browser detail attempt**, **1 enriched row**, and **0 Scrappa requests/credits**. Root cause: GNU tar interprets the colon in a Windows drive path such as `D:` as a remote archive delimiter unless `--force-local` is specified. Production must therefore use `--force-local` at both tar boundaries; PR #304 remains validation-only and must not merge.

PR #305 merged that exact tar-locality fix into `main` after standard PR checks passed. The remaining validation gate is now deliberately narrow: observe the next normal scheduled Vinted run complete discovery, cross-job handoff, direct detail/enrichment and final healthy status with **0 Scrappa**. Do not change budgets, queues, scoring or alert semantics while waiting for that production confirmation.

Production cutover policy:

1. keep query rotation, request budget 6, detail budget 1, triage, Fresh publication, review queues, visual/CeX/valuation logic and alert semantics unchanged;
2. run both Vinted production jobs on GitHub-hosted Windows with ordinary headful Microsoft Edge;
3. set discovery/detail providers explicitly to `direct-browser`;
4. normal Vinted production must not require or reference `SCRAPPA_API_KEY`;
5. install only the Playwright browser controller used to drive the system Edge binary — no bundled browser, proxy, stealth, spoofed identity, private endpoint or login-token extraction;
6. preserve the existing source-wide fail-closed behavior: a failed direct source may never overwrite the market with an empty result;
7. validate the first normal production output before declaring #293 resolved; Scrappa adapters may remain temporarily as inert rollback code but are no longer the preferred operating path.

This P1 source-health cutover is an evidence-backed defect recovery and does not change OLX budgets/queues or Vinted deal semantics. See `docs/VINTED_DIRECT_BROWSER_POC.md`.


**Final normal-production proof — 2026-09-16:** external-scheduler run `35068025938` / Vinted run #131 started at the normal **07:20 UTC** slot and completed successfully end to end on `main`. Discovery used `direct-browser`, consumed **6/6** provider requests, returned **524 unique actionable listings / 386 new**, recorded **0 failed queries / 0 failed requests / 0 Scrappa credits**, triaged **342 plausible candidates / 251 new**, published the Fresh feed, created and uploaded the Windows discovery artifact, and the second Windows job downloaded/restored it successfully. Heavy enrichment then ran with `VINTED_DETAIL_PROVIDER=direct-browser`, consumed **1/1** direct detail attempt with **0 estimated Scrappa requests**, completed the downstream visual/CeX/shortlist pipeline, recorded `VINTED_SEARCH_OUTCOME=success`, persisted `data/vinted-production-run.json` as `status: success` for run `35068025938`, and pushed the final production results commit `27f9a004` to `main`.

One legacy bookkeeping mirror remained stale after the successful run: `data/vinted-run-status.json` still showed the pre-cutover `scrappa_quota` failure. Runtime evidence showed its workflow step exited successfully without printing the writer's normal status line. Root cause is Windows-only CLI entrypoint detection in `vinted-run-status.mjs`: comparing `import.meta.url` to a hand-built `file://${process.argv[1]}` does not normalize a drive-letter path such as `D:\...`. The follow-up uses `pathToFileURL(process.argv[1]).href`, adds regression coverage, and reconciles the legacy mirror to the already-verified successful production run. This is status bookkeeping only; it does not change Vinted discovery/detail budgets, deal semantics, queues, valuation or alerts.


**Post-cutover house-cleaning:** after the normal production proof, the active Vinted code is simplified to direct-browser only. The legacy Scrappa discovery/detail adapters, provider-specific search client/quota logic, obsolete country helper, Scrappa-only manual detail sweep, automatic direct shadow workflow and its retired review snapshots are removed. The bounded direct probe remains manual-only. A regression prevents active Vinted paths from regaining `SCRAPPA_API_KEY`, Vinted Scrappa endpoints or a Scrappa provider default. The OLX SERP recovery path is deliberately outside this cleanup and remains manual-only, so the shared repository secret may still exist solely for that recovery use.


### #329 / PR #330 — durable reviewed-listing gate

**Priority:** P1 defect fix  
**State:** `Implementation complete and regression-validated in PR #330`

The reviewed-listing gate is a factual behavior change: `config/feedback.json` now carries optional top-level `reviews` with required timestamped `reviewedAt` (date + time + timezone, canonicalized to UTC ISO) and an optional human-reviewed material baseline, orthogonal to `listings[].status`. Human review state remains immutable across delivery updates; an optional `lastPresented` material baseline/timestamp in the same review record durably dedupes re-alerts so each new material state is emitted once and later deltas compare against the last presented state. Vinted/OLX reviewed opportunities are suppressed across current, Fresh, catch-up and backfill unless the shared comparator finds an explicit trusted material delta. Fresh non-price evidence is capped after nested confidence resolution; missing/lower-confidence evidence cannot downgrade a stronger durable baseline; raw marketplace title wording is not canonical identity evidence; bundle representations compare like-for-like and component sets are order-independent. Explicit Deal Score recommendation upgrades are supported without recomputing Deal Score: only trusted Watch -> Strong/GRANDA BLAST or Strong -> GRANDA BLAST is material. Existing suppression, pipeline-visible `watch`, notification-state semantics, queues, budgets, thresholds, valuation, Deal Score and this roadmap's sole NEXT ACTION remain unchanged.

Only this explicitly evidenced seed is committed:

- Vinted `10018643770` — `SKIP`; issue evidence records €10, Driver 2 missing disc 1, and Final Fantasy VIII with one disc/wrong back cover.

The remaining issue-listed decisions are deliberately **not seeded yet** because the issue body records only a decision label and listing ID, not a trustworthy `reviewedAt`, canonical observation snapshot, price or material baseline. Inferring those fields would either invent evidence or create a permanent suppression without a safe re-alert baseline:

- Vinted `10029892202` — `SKIP`
- Vinted `10029921290` — `SKIP`
- Vinted `10040138901` — `SKIP`
- Vinted `10039398209` — `WATCH`
- Vinted `10039451602` — `SOLD`
- Vinted `10037676311` — `SKIP / low WATCH as agreed`
- Vinted `10032006991` — `SOLD`

**Concrete follow-up:** record each only after reviewing its original Hunter evidence and adding a canonical `reviewedAt` plus safe price/identity/condition/bundle baseline to `config/feedback.json`; then add one fixture asserting unchanged suppression and a trusted post-review delta. Until then, these IDs are not treated as durably reviewed by the gate.

CeX is explicitly deferred in #329/#330. The issue's `boxId + exact variant/condition` identity is not interchangeable with `source:listingId`; a follow-up must add a canonical CeX identity adapter and matching regressions before seeding or gating CeX opportunities. This PR does not claim CeX review coverage.

### Collection PLAN buyer-preference integration

**Priority:** P2 — personal target relevance / future queue and alert quality  
**State:** `IN PROGRESS — #323 MERGED; #326 MERGED; #326 LIVE SHADOW PASS; #327 MERGED; POST-#327 NATURAL LIVE GATE PASS (NES ZELDA II / YOSHI'S ISLAND / DARK MOON NOT OBSERVED IN SAMPLE; DETERMINISTIC REGRESSION ONLY); #325 FIX MERGED IN #328; BUYER PRICE SIGNAL STILL GATED`

Issue #288 resolved the architecture as `Sheet -> validated repo snapshot -> one conservative matcher -> persisted hunt identity -> separate buyer-target signal -> repo outputs -> scheduled-task consumer`.

PR #289 merged the inert contract/validator/import foundation. PR #294 then merged the real audited snapshot and conservative matcher: 189 source rows normalize to 192 stable target identities, with **147 Phase A automatic game/replacement targets, 25 Phase B manual targets, and 20 Phase C manual/special targets**. The snapshot remains `mode: shadow`; edition/replacement intent is data-driven so already-owned preferred-edition targets remain manual upgrades rather than ordinary missing-game hunts.

PR #302 merged the next observational slice, rebuilt on the current post-cutover/post-cleanup `main`. It adds one reusable fail-closed `huntTarget` projector and writes personal-target metadata only **after** existing product decisions are complete: Fresh is annotated at the publication boundary, after Fresh selection and notification decisions; final `deal-shortlist.json` is annotated only after valuation, objective Deal Score, shortlist selection and notification decisions. Stable target IDs, priority, match confidence/reasons, one-of fulfillment and condition-specific buyer ceilings are carried as inert shadow metadata only. No buyer-price classification is introduced in this slice.

Failure policy remains conservative: missing, malformed, non-shadow or projection-failing PLAN state removes stale `huntTarget` fields and records deterministic `meta.huntPriorities` disabled status. Marketplace discovery, eligibility, queue selection, valuation, objective deal classification and alert decisions continue unchanged.

The previous sequencing gate is cleared: normal external-scheduler Vinted Direct run `35068025938` completed discovery and detail end to end with zero Scrappa use, PR #308 subsequently removed the legacy Vinted Scrappa plumbing, and #302 passed focused current-main validation, the full regression suite and final PR Checks before merge.

**Live shadow audit — 2026-09-17:** repeated real Fresh matches were stable where present, but the audit found one concrete production false negative: `vinted:10017801638` / `Tombi Ps1` / platform `PS1` did not match the active automatic Phase-A target `ps1:tombi`. Root cause: after normalization the target is the single token `tombi`, while the listing is `tombi ps1`; exact-title failed and the existing phrase/token-set paths deliberately started at two/three target tokens, leaving no safe path for a one-token target plus benign platform metadata.

The follow-up fix is intentionally narrow and generic: only after platform compatibility has already been proven, a one-token candidate may be compared against the listing title with **only aliases of that same confirmed platform removed**, and the residual title must equal the candidate exactly. This admits `Tombi Ps1` and equivalent cases such as another one-token PS1 target plus `Sony PlayStation`, while `Tombi 2 PS1`, `Tombi manual PS1`, `Tombi box PS1`, another platform, and explicit incompatible region evidence remain rejected. No broad `includes()`, fuzzy matching, queue change, Deal Score change, buyer-price signal, notification change or threshold change is part of this fix.

**Post-#326 live shadow validation — 2026-09-18:** PR #323 remains live-proven in the natural Vinted publication: retained listing `vinted:10017801638` / `Tombi Ps1` projects `ps1:tombi` through `exact-title-after-platform-alias`. PR #326 merged at squash SHA `9e0578264d8f23a6178c91af29aea0267007876e`; its natural external-scheduler validation on run `35318952962` was **PASS**: the required sequel/Zelda boundaries were protected and the observed changes were explainable by the fix. A separate false negative was then isolated: `vinted:10018231634` / `Dino crisis 1 ps1 sony playstation 1` is an explicit first-entry designation that should remain eligible for base target `ps1:dino-crisis`. PR #327 merged at squash SHA `9cba943a31e122e16cd484a3dac505e0efabb4d2` and corrected only this base-title + decimal-1 boundary case, with the exception decided at target identity level across accepted aliases. Roman numerals, #325 region work, queues, budgets, Deal Score, notifications and buyer-price status remained out of scope.

**Post-#327 natural live shadow audit — 2026-09-20: PASS.** Inspected external-scheduler Vinted publications from runs `35385382381` -> fresh commit `2b3d376`, `35429052050` -> `85b943c`, `35464042141` -> `b7d2253`, and the successful Fresh publication from later cancelled-enrichment run `35496603062` -> `d722352`. Native schedule fallbacks after #327 were deduplicated and did not publish. Live evidence is positive for base `Dino Crisis` (`vinted:10051451669`), explicit decimal-first-entry `Dino crisis 1` (`vinted:10018231634` -> `ps1:dino-crisis`), sequel protection (`vinted:10018235492` / `Dino Crisis 2` -> no base target), `Crash Bandicoot 2` protection, and retained `Tombi Ps1` (`vinted:10017801638` -> `ps1:tombi`). Compared with pre-#327 natural publication `35318952962` / `18d3e5c`, the only overlapping match-set changes were the intended `Dino crisis 1` correction and `vinted:10024304124` / `Pack Dino Crisis 1 y 2 PS1 Japón Playstation`; the latter explicitly contains the first entry and also exposes the already-known #325 Japanese-region gap rather than a sequel-only base-title leak. NES Zelda II, Yoshi's Island and Dark Moon were not naturally observed in this sample and remain deterministic-regression-only caveats; #327 did not modify the Zelda II/Roman-numeral identity boundary, and PR #328's region classification runs only after candidate title matching, so it does not broaden or replace that identity logic. The #327 live shadow consistency gate is therefore complete without waiting indefinitely for a random natural fixture.

The separate #325 follow-up addresses Japanese-region evidence as a cross-pipeline normalization consistency fix. The real fixture `vinted:10018088762` / `Ps1 final fantasy VIII Playstation psx japones` was still retained in natural post-#327 publication `35385382381` / `2b3d376` and incorrectly projected `ps1:final-fantasy-viii` with `region-unverified`, confirming the live gap that existed before #328 merged. PR #328 freezes that fixture and keeps exact aliases on structured region fields, recognizes title descriptors only outside the matched identity, excludes `Made in <country>` manufacturing context, and treats contradictory PAL/non-PAL evidence across structured fields and title evidence as ambiguous rather than silently preferring one source. PR #328 merged as squash commit `ab669f9cec0fe71e11675448842cd27abe6dfb22`.

Collection PLAN remains observational. The #288 post-#327 live shadow consistency gate is complete; do not advance to buyer-target price status until the existing shadow evidence supports a separate decision. Natural Fresh→deep overlap may be recorded when it occurs but must not be manufactured by changing queues/budgets or manually dispatching production.

The completed Deal Recall audit did not reach its 30-timeline volume gate before the seven-day cutoff. The bounded deterministic policy comparison and conditional one-slot protection are recorded above. Run `35895232753` was operational PASS, but did not expose whether the reserve caused the strategic selection. That evidence gap is now closed by natural Heavy run `35933333502`, which recorded one `tier2_reserved_slot` selection for the first eligible FIFO candidate, as detailed in the completed validation above. Keep the 90-detail ceiling, CeX/PriceCharting budgets, semantic filters, Deal Score and alert thresholds unchanged.

The active ChatGPT `Retro Games Hunter` scheduled task remains a downstream consumer, not a second matcher/source of truth. Do not replace its current hard-coded priority behavior until stable `huntTarget` metadata has reached `main` and been observed in real repo output.

### OLX aggregate shadow / indexed SERP experiment

**Priority:** P4 — fallback/research only  
**State:** `PARKED — MANUAL FALLBACK ONLY; ZERO NORMAL SCRAPPA SPEND`

The indexed SERP lane was built during the direct-source 403 incident and remains useful as an emergency fallback/research surface. PR #278 added a conservative aggregate → canonical resolver in shadow mode and validated that it creates no synthetic Fresh listing, notification or valuation request.

Now that direct Heavy is healthy and scheduled, **do not run this lane automatically and do not spend provider credits duplicating data the direct crawler already obtains canonically**.

**Decision:**

- keep the existing SERP/Fresh lane and resolver code available for explicit manual recovery only;
- automatic `workflow_run`, scheduled and push-triggered executions must remain inert while Direct Heavy is healthy;
- keep aggregate rows shadow-only: **0 notifications, 0 valuation requests, no BUY/WATCH influence**;
- do not build an aggregate → Heavy bridge merely to increase identity-resolution counts;
- do not loosen resolver matching just to manufacture resolutions;
- re-enable automatic SERP only if new measured evidence shows Direct OLX is materially degraded and the fallback's product value justifies the provider cost.

### Vinted observed-market valuation source

**Priority:** P2 — proprietary European market evidence / valuation quality  
**State:** `PHASE 1 IMPLEMENTED — first natural post-#390 JSONL write observed; 90-day capacity remains in shadow validation`

Build a first-party Vinted market-evidence layer from listings the pipeline already observes. The objective is **last-observed public asks + lifecycle evidence**, never invented sold prices.

Core product idea:

`PriceCharting PAL + CeX Portugal + Vinted observed-market`

**Phase 1 (PR #351, merged at `85636760b849cf99dbd275c6a9e93d36ae26eba6`):** after successful existing Vinted enrichment and valuation, a fail-open writer reads the current candidates snapshot and prior ledger and writes only `data/vinted-observed-market-ledger.json`. It persists first/last observed ask and timestamps, capped price-change history, triage platform/category, condition and an explicit “observed in successful snapshot” marker. The ledger is not an input to any operational product stage and does not infer a sale, departure or active lifecycle from search absence.

Storage is capped at **90 days**, **55,000 listing IDs**, **8 ask points per ID**, **2,000 candidate rows per run**, and **32 MiB of compact JSONL** (a metadata header followed by one valid JSON object per record line). The reader remains compatible with the legacy JSON snapshot and reconstructs the in-memory schema `{ version, generatedAt, items }`; the next normal write performs the format transition. When the byte limit is reached, oldest records are evicted first. Only bounded identifiers and summary fields are stored; titles, URLs, seller data, photos and full payloads are omitted. Deterministic regressions exercise all limits and verify candidate/decision files stay unchanged.

**Manual write-path validation — run `36391128031`, attempt #2:** the manually dispatched retry completed `discover`, `enrich` and the ledger writer successfully after attempt #1 failed for budget. The committed ledger is JSONL with `generatedAt 2026-09-28T08:33:15.804Z`, **1,953 records** and **773,953 UTF-8 bytes**, within the configured limits. This validates a successful write, not a natural scheduled execution or sustained 90-day capacity. The first natural ledger write after PR #390 remains pending.

**Later, separately reviewed phases:**

1. establish trustworthy canonical identity and lifecycle evidence; absence from search remains `removed_or_unknown`, never `confirmed_sold`;
2. keep platform/region/edition/condition strict enough to avoid contaminating comparable samples;
3. compute robust 7/30/90-day market statistics only when sample size supports them;
4. shadow-compare against PriceCharting PAL and CeX before any production influence;
5. if ever promoted, use Vinted evidence first as a confidence/reality-check signal, not as a standalone BUY generator.

Prixel/PixelCote or another provider may later be useful if official machine-readable access/licensing exists, but external access is not a blocker for the first-party ledger.

### Realtime alerts + unified discovery fan-in

**Priority:** P3 — bounded time-to-deal improvement  
**State:** `NATURAL DELIVERY PROVEN FOR OLX AND VINTED; durable request-latency measurement added; sustained readiness and broader unified fan-in remain observational`

Architecture/design notes are captured in `docs/REALTIME_ALERTS_SPIKE.md`. The first natural JSONL write is observed; the 90-day capacity projection remains in shadow validation. The bounded alert path is implemented and merged; it does not promote ledger data into valuation or operational decisions.

Current direction:

- keep OLX Heavy and Vinted as the only active crawler inputs; OLX Fresh/SERP remains a parked manual fallback;
- trigger the delivery workflow only on successful OLX/Vinted `workflow_run` completions for `main`, with producer workflow ID, attempt, natural source, published run marker and output freshness all checked;
- use only the current final shortlist and existing `shouldNotify` decision; do not re-score, re-evaluate safety gates, or synthesize intents;
- allow one Discord message per producer run, for one new Strong Deal or GRANDA BLAST intent, through the existing `discord-shadow-canary` Environment and webhook;
- persist a hash-only one-shot claim before the POST, record delivery acknowledgement only after HTTP 2xx, and make no POST retry; a claim left by an uncertain outcome is terminal and prevents duplicate messages;
- use least GitHub permission needed for the state commit (`contents: write`); keep the webhook secret only in the send step;
- report aggregate eligibility, outcome and HTTP status without listing IDs or payloads;
- keep the broader fan-in, alternate destinations, extra workers and time-to-deal claims observational until separately justified by evidence.

The first qualifying natural producer run after merge was accepted by the sender, but had zero eligible intents, so no message was attempted, no HTTP request or acknowledgement occurred, and HTTP 2xx latency was not measured. This sample confirms that trigger qualification and the zero-intent path worked; it does not validate delivery and is not evidence of a sender failure. The pending 90-day ledger-capacity validation and measured HTTP 2xx delivery latency remain independent evidence gates. The dated October 11/14 successful deliveries and current measurement repair are recorded in the completed natural-delivery section above.

**Follow-up natural qualification — 2026-09-30:** OLX external-scheduler run `36750994491` completed successfully on `main` and published commit `f4fd18482ed23b4b0923bbda9e8bfe2007e740b9`. The associated `Discord Natural Alert Delivery` run `36752878167` accepted the exact current producer output but found **0 eligible intents** and selected **0**. It attempted **0 messages**; the claim, send and persist/acknowledge steps were skipped, so there was **no Discord HTTP request, no HTTP status or latency measurement, and no acknowledgement**. This is a second successful qualification/zero-intent observation; it validates neither the HTTP delivery path nor delivery latency, and does not indicate a sender failure. Readiness remains **NOT READY**.

**Third natural qualification — 2026-09-30:** Vinted producer run `36764980784` completed successfully. GitHub reports the event as `workflow_dispatch`, but the workflow log normalized the effective trigger source to `external_scheduler`; discovery produced and published its fresh feed, and enrichment plus the observed-market ledger step completed successfully. The associated `Discord Natural Alert Delivery` run `36765590762` qualified the producer output with `accepted=true`, **0 eligible intents**, **0 selected** and **0 messages attempted**. The dedupe claim, send and persist/acknowledge steps were skipped: **no Discord HTTP request and no acknowledgement**. This confirms natural qualification and the zero-intent path only; no HTTP delivery or latency was measured, and this is not evidence of sender failure. Readiness remains **NOT READY**.

### OLX Fresh / SERP latency optimization

**Priority:** P3  
**State:** `PARKED — AUTOMATIC PROVIDER TRAFFIC DISABLED; MANUAL FALLBACK ONLY`
Fresh/SERP is no longer an active complement while direct Heavy is healthy. Do not spend engineering time or Scrappa credits optimizing it. Revisit only if measured evidence shows Direct OLX has degraded or a separately justified fast lane materially improves deal capture enough to warrant its provider cost.

### Generated-data Git churn audit

**Priority:** P4  
**State:** `QUEUED — SECONDARY`

OLX publication can rewrite large generated-data diffs and frequently rebase shared state. Measure checkout/commit/rebase/push cost and repository growth before changing representation or publication granularity. Preserve atomic generation, stale-generation guards and notification-ledger correctness.

---

# BLOCKED / WAITING FOR EVIDENCE

### Prixel automated valuation access

**Priority:** P4 — optional external dependency  
**State:** `BLOCKED — NEEDS OFFICIAL API / WRITTEN DATA-USE PERMISSION`

Do not add scraping, browser automation, private-endpoint access or production caching from the public site. Re-open only if Prixel provides an official machine-readable interface or explicit written permission covering automated lookup and caching. See `docs/PRIXEL_SPIKE.md`.

### Pre-valuation visual-bundle deep-discovery signal

**Priority:** P4  
**State:** `BLOCKED — NEEDS REAL MISSED/DELAYED PRODUCTION FIXTURE`

When evidence appears, preserve listing ID plus Fresh/review/visual/valuation timestamps and freeze the smallest deterministic regression before changing behavior. Do not increase visual budgets speculatively or weaken GRANDA BLAST / authenticity / packaging safeguards.

### CeX `no accepted match` audit

**State:** `AUDIT CLOSED; #405/#406 MERGED; SPECIFIC NATURAL ALIAS/YEAR PATHS PENDING`

The published OLX snapshot finalized `2026-09-29T11:37:48.427Z` contains the visual component/query `AND1 Streetball` PS2. Its persisted lookup (`2026-09-28T23:38:26.231Z`) returns the exact CeX product `3307210196972`, `And 1 Streetball`, `Playstation2 Jogos`, but rejects it: platform, product kind and edition gates pass; numbering compares `[]` against `[1]`. The current complete catalog (generated `2026-10-01T07:47:37.345Z`) independently retains that product. A bounded lexical alias for `AND1 Streetball` / `And 1 Streetball` repairs the same identity without splitting arbitrary alphanumeric names or relaxing numbering/edition/platform gates. Matcher policy moves to `m22` so stale `m21` negative-cache results cannot mask the correction.

The frozen fixture records the real component, visual finding, failed lookup and catalog product in `test/fixtures/olx-and1-streetball-no-match.json`; tests reproduce rejection before the fix and retain negative controls for sequel numbers, wrong platform, product kind and branded editions. Component condition remains `Unknown`; the listing states original boxes, but this does not attest a manual or CIB, and the catalog product has no condition-specific packaging qualifier. No completeness, price, scoring or alert rule is changed. Rechecking historical observations offline does not validate a new production publication. The Discord `NEXT ACTION` is unchanged.

**Separate reproduced rejection:** the persisted OLX `Wario Land 4 [Nintendo Game Boy Advance, 2001] Loose | Authentic | PAL` lookup from `2026-09-10T13:32:47.471Z` returns exact product `SNINGBAG114C`, `Wario Land 4, Sem Caixa`, `GBA Jogos`; the snapshot finalized `2026-09-10T13:32:51.907Z` records condition `Loose`, and the description confirms cartridge-only, tested and English text. The original candidate passes platform, product kind and edition checks, but numbering compares `[4, 2001]` against `[4]`. The generic fix merged in PR #406 excludes only a four-digit release year inside a complete `[platform, year]` annotation whose platform label is an existing alias of the lookup platform. Sequel numbers and identity years outside that bounded annotation remain strict; malformed or mismatched annotations remain conservative. The persisted query is unchanged. Matcher policy moves to `m23` for cache invalidation.

See the frozen actual lookup evidence in `test/fixtures/olx-wario-land-4-metadata-year.json`; its regression fails on `m22` and passes with unchanged confidence thresholds. Controls preserve edition, platform, product-kind and numbering rejection, including FIFA identity years. The catalog at the time of that audit did not index GBA; the exact product was attested by the original CeX response. The current complete catalog now indexes GBA as recorded in the completed #409 section; that does not by itself prove the historical item was naturally revalued. This is offline evidence, not validation of a new natural publication, price or delivery. No scoring, condition, budgets, alerts or the then-current Discord `NEXT ACTION` change.

### Dragon Ball Z: Budokai Tenkaichi 3 PS2

**State:** `#404 MERGED — GENERIC EDITION TRANSPORT NATURALLY EXERCISED; CONFLICT PATH PENDING; HISTORICAL EXACT PRODUCT UNATTESTED`

The persisted OLX visual/detail evidence for `olx:IDGJjHy` identifies this copy as Platinum (confidence 0.99, image 3). The published valuation snapshot retains `edition: Platinum` in `visualComponents`, but loses it when constructing the normalized bundle component and then the lookup query. The bounded fix preserves the component metadata and carries supported edition labels in the existing query through queue serialization to the strict matcher; a frozen production-evidence regression and explicitly synthetic normal/Platinum/unknown controls cover that path. Incompatible explicit editions remain recorded as a conflict through visual deduplication and component merging, blocking bundle lookup targets until resolved; unknown observations cannot erase a known edition, and equivalent labels retain the valid path. See `test/fixtures/olx-budokai-platinum-transport.json` and `scripts/test-bundle-valuation-path.mjs`.

The generic edition transport is now naturally exercised, as recorded in [the consolidated validation](NATURAL_MATCHER_DISCORD_VALIDATION_2026-10-05.md). Conflict blocking, the AND1 alias and platform/year annotations remain pending in natural output; deterministic regressions are separate evidence. This does not prove a successful valuation of the historical exemplar. The current CeX catalog contains standard PS2 variants and the Wii product, but no attested PS2 Platinum product for this title; the corrected Platinum query must continue to reject those alternatives. Do not relax the matcher or infer a Platinum price. Scoring, thresholds, budgets, alerts and the then-current Discord `NEXT ACTION` are unchanged.

### GBA SP / `GBA Consolas`

Need a genuine production console fixture.

### Wii / `Wii Consolas`

Need a genuine production fixture isolating category mapping from model/variant/residual differences.

### Future fast-lane filter changes

Add filters only from a real observed leak with positive controls proving valid games/bundles remain eligible.

---

### CeX rate-limit recovery — incident of 2026-10-30

The natural CeX Scout run [41132836607](https://github.com/mistercimba/vinted-retro-search/actions/runs/41132836607) finished at workflow level but its catalog refresh was **incomplete** (13,399 / 14,864 expected unique hits) after a PS2 partition query received HTTP 429/provider challenge. `data/cex-catalog-events.json` correctly recorded `status: skipped` and `eventCount: 0`; the previous complete catalog and event state were preserved. A green workflow result does not prove a complete stock refresh.

The bounded client fix honors `Retry-After`, backs off on transient HTTP 429 even without that header, avoids immediate/double retries, and continues to fail closed on persistent throttling, long `Retry-After`, permanent HTTP errors, or malformed JSON. Deterministic regression tests cover these paths. The three-attempt ceiling, existing per-request delay, pagination/partition limits, CeX and PriceCharting budgets, event deduplication, and previous-catalog preservation remain unchanged. **A later natural completed CeX refresh is needed for live verification**; do not manufacture it with a manual scan. This does not replace the single Retro Hub R5 NEXT ACTION.

---

# CURRENT BASELINE / INVARIANTS

- `docs/ROADMAP.md` is the live source of truth. Before changing `NEXT ACTION`, check open issues, open PRs and running/queued workflows. Keep exactly one active next action.
- **Direct OLX Heavy is the primary and authoritative OLX discovery path.** The 403 incident is closed; do not continue recovery work without new evidence of source degradation.
- **Pre-403 functional parity is accepted.** The product logic at the intended pre-incident baseline `d9bea8c...` and current `main` is byte-for-byte identical across the audited search/config, queue, filtering/refine, valuation safety, CeX matcher, Deal Score/buyer-profile, shortlist/notification, price-drop and visual/deep-analysis surfaces. See `docs/OLX_PRE403_PARITY_AUDIT_2026-09-14.md`.
- The controlled Heavy architecture is **validated in natural production on GitHub-hosted Ubuntu 24.04 + Xvfb + one reused ordinary headful Microsoft Edge browser/context per run**; Windows Program Files discovery remains retained for rollback.
- Ordinary headful Edge with browser-native identity is the validated transport. Headless hosted evidence was negative. Do not add custom/fake User-Agent, header spoofing, stealth/fingerprint masking, proxies, VPN/IP rotation, runner rotation as avoidance, private endpoints or CAPTCHA bypass.
- Block detection uses visible/title evidence. Generic strings inside application HTML such as `forbidden` are not sufficient to reject a normal HTTP-200 OLX page.
- Normal OLX Heavy uses a **38-query selection limit**, a separate **60 HTTP search-request ceiling** (leaving up to 22 requests for pagination after first-page coverage), and **90 detail attempts**. Strategic searches with configured priority **≥120** run every Heavy; lower-priority discovery rotates deterministically by six-hour slot. The intended external cadence is four slots/day: **05:23, 11:23, 17:23 and 23:23 UTC**. Search pacing remains **700 ms**, detail pacing **900 ms**, and detail concurrency **2** with safety cap **3**. Do not change these without measured evidence.
- Terminal listing churn such as HTTP 404/410 after discovery is normal marketplace churn, not transport failure.
- OLX Fresh/SERP code remains available only as a **manual recovery fallback**. Automatic schedule/push/workflow-run execution is intentionally inert while Direct Heavy is healthy, so normal OLX operation consumes **zero Scrappa credits**. Provider/read failure is never evidence of an empty market. Aggregate slot-3 rows remain shadow-only and cannot notify, score or request valuation.
- PR #278's aggregate identity resolver remains valid but is no longer active product work. No Heavy bridge is planned while direct discovery is healthy.
- `cex-shared-state` remains a correctness invariant.
- Marketplace PriceCharting HTTP budget remains **0** in the normal marketplace hot path.
- Marketplace Reality Check remains downgrade-only (`BUY → WATCH`).
- Vinted visual budget starvation (#264) and visual-only same-run valuation (#268) are fixed and production-validated. Existing Vinted request/visual/CeX ceilings remain unchanged absent new evidence.
- Vinted source-wide failures remain fail-closed. Scrappa quota/subscription exhaustion is classified as `scrappa_quota`; provider-wide HTTP 404 remains separately classifiable as `scrappa_vinted_http_404`. Neither may be interpreted as an empty/no-deal market.
- Vinted discovery/detail now run through the validated direct-browser path in normal production; PR #308 removed the legacy Vinted Scrappa plumbing. The direct-browser probe remains bounded/manual-only where applicable and must not bypass public-page or source-health safeguards.
- PSP remains excluded.
- Ordinary console-only hardware is suppressed from interesting alerts unless collectible/special. Mixed console+games bundles need games-alone deal evidence unless safe GRANDA BLAST criteria already apply.
- Generated-output publishers retain stale-generation guards and semantic notification-ledger conflict handling. An empty, truncated or unindexed catalog read is never evidence of product absence.

---







