# Modelo de dados

> **v4 (prompt 11):** tipos `tarefa | prova | especial`, status `pendente | concluido | cancelado`, subtarefas em qualquer compromisso, dias de descanso, tempo de foco manual, marca `onboarding` e paleta nova. Chave `daily:v4` (seção “Entidades da versão 4”, no fim). O que está acima dessa seção descreve as versões anteriores.
>
> **v3 (v0.5.0):** as metas viraram **hábitos** (`habits`, `habitLogs`; seção “Entidades da versão 3”, no fim), a chave passou a `daily:v3` e `goals`/`goalLogs` saíram do snapshot (os schemas ficam em `legacy-goals.ts` só para migrar e importar).
>
> **v2 (v0.3.0):** o snapshot ganhou `preferences`, `goals`, `goalLogs`, `waterLogs` e `focusSessions` (seção “Entidades da versão 2”, no fim). O restante deste documento continua valendo.

Definido com zod em `packages/shared/src` (fonte de verdade dos tipos). Hoje os dados vivem no
navegador; os mesmos schemas serão usados pela API.

## Entidades

```
Subject (Matéria)            StudyEvent (união discriminada por `type`)
├─ id                        ├─ id
├─ name (1–60)               ├─ type: prova | estudo | entrega | revisao | especial
└─ color (paleta fixa)       ├─ title (1–120)
                             ├─ start / end   (ISO 8601 local, end ≥ start)
                             ├─ subjectId     → Subject.id | null
                             ├─ status: pendente | em-andamento | concluido | cancelado
                             └─ notes (≤ 2000)
```

| `type`     | Especialização      | Campos extras                                             |
| ---------- | ------------------- | --------------------------------------------------------- |
| `prova`    | **Prova**           | `contents: ContentItem[]` (mini tarefas)                  |
| `estudo`   | **Bloco de estudo** | `examId → Exam.id \| null` (vínculo opcional a uma prova) |
| `entrega`  | **Tarefa**          | — (`end` é o prazo; a tarefa rápida usa `start = end`)    |
| `revisao`  | Revisão             | —                                                         |
| `especial` | Especial            | —                                                         |

`ContentItem` (Conteúdo): `id`, `title` (1–120), `done`, `order` (inteiro ≥ 0; posição na lista).

Cores de matéria: `vermelho, laranja, amarelo, verde, turquesa, azul, violeta, rosa` — cada uma
é um token `--ds-color-subject-<cor>` em `tokens.css`.

## Relações e integridade

```
Subject 1 ──── * StudyEvent        (subjectId, opcional)
Exam    1 ──── * StudyBlock        (examId, opcional)
Exam    1 ──── * ContentItem       (embutido no evento)
```

`dataSnapshotSchema` (`{ subjects, events }`) valida na gravação, no carregamento e na
importação: ids únicos, `subjectId` existente e `examId` apontando para uma **prova** existente.

Regras (em `apps/web/src/lib/data/rules.ts`):

- **Excluir prova:** blocos de estudo vinculados passam a `examId = null`.
- **Excluir matéria sem eventos:** direto. **Com eventos:** é obrigatório escolher entre _apagar os
  eventos_ (aplica a regra acima) ou _movê-los_ para outra matéria existente.
- **Duplicar:** título “(cópia)”, status `pendente`; numa prova, conteúdos novos e desmarcados.
- **Desfazer:** restaura o snapshot de antes da exclusão (`replaceAll`).

## Armazenamento (`localStorage`)

| Chave                                | Conteúdo                                                               |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `daily:v8`                           | Envelope `{ app: "daily", version: 8, savedAt, data }` (formato atual) |
| `daily:v7`, `daily:v7:pre-v8`        | Formato anterior e cópia antes de migrar; removidos 30 dias depois     |
| `daily:v6`, `daily:v6:pre-v7`        | Formato v6 e cópia antes de migrar; removidos 30 dias depois           |
| `daily:v5`, `daily:v5:pre-v6`        | Formato v5 e cópia antes de migrar; removidos 30 dias depois           |
| `daily:v4`, `daily:v4:pre-v5`        | Formato v4 e cópia antes de migrar; removidos 30 dias depois           |
| `daily:v3`, `daily:v3:pre-v4`        | Formato v3 e cópia antes de migrar; removidos 30 dias depois           |
| `daily:v8:backup`                    | Último estado **válido** anterior à gravação mais recente              |
| `daily:v8:corrupt`                   | Cópia do dado ilegível, guardada para recuperação manual               |
| `daily:v8:migrated-at`               | Quando a última migração rodou (marca o prazo da limpeza)              |
| `daily:v2`, `daily:v1`               | Formatos antigos: lidos uma vez na migração e **nunca alterados**      |
| `daily:v2:pre-v3`, `daily:v1:pre-v2` | Cópia do original feita **antes** de migrar                            |
| `daily:v2:focus`                     | Sessão de foco ativa (fora do snapshot e do backup; chave histórica)   |
| `daily:push:<userId>`                | Lembretes push deste aparelho (fora do snapshot, do backup e da sync)  |

A chave leva a versão do formato; o campo `version` do envelope dispara as migrações
(`MIGRATIONS[n]` converte n → n+1). Arquivos exportados têm o mesmo formato do envelope.

### Histórico de versões

| Versão | Mudança                                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 0      | (Protótipo da v0.1, nunca gravado em disco.) Matérias sem cor; status `agendada`/`concluida`; conteúdos sem `order`.           |
| 1      | Matérias com `color`; status `pendente/em-andamento/concluido/cancelado`; `notes`; conteúdos com `order`; blocos com `examId`. |

### Fluxo de carregamento

```
getItem(daily:v8) ─ null ─▶ getItem(daily:v7) ─ null ─▶ getItem(daily:v6) ─ null ─▶ getItem(daily:v5) ─ null ─▶ getItem(daily:v4) ─ null ─▶ getItem(daily:v3) ─ null ─▶ getItem(daily:v2) ─ null ─▶ getItem(daily:v1) ─ null ─▶ vazio
        │ (v2 ou v1 presentes: guarda o original em :pre-v3 / :pre-v2, migra e grava em daily:v3)
        │
        ▼ parseEnvelope (JSON → versão → migração → zod)
   ok ──┴── erro ──▶ vazio + issue{corrupt} + salva original em :corrupt
   │                      └─ UI oferece “Restaurar último backup” / “Começar do zero”
   └─ versão antiga? regrava migrado (o original vira :backup)
```

## Camadas

```
componentes ──▶ useData (Zustand) ──▶ DataRepository ──▶ LocalStorageRepository ──▶ StorageLike
                     │                     ▲ interface            (adaptador)         (localStorage | memória)
                     └─ regras puras (rules.ts, selectors.ts, task-filters.ts, countdown.ts)
```

## Entidades da versão 2

| Entidade (`packages/shared`)    | Campos                                                                                                                                                                                                         | Observações                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Preferences` (uma)             | `name` (≤ 40), `waterGoalMl` (250–10 000, padrão 2000), `cupMl` (50–1000, padrão 250), `focusDurationSec` (60–10 800, padrão 1500; o antigo `focusDurationMin` ainda é lido), `lockByDefault` (padrão `false`) | Nomes do prompt: nome, metaÁguaMl, copoMl, duraçãoFocoSeg, travarPorPadrão                                       |
| `Goal` (Meta)                   | `id`, `title`, `icon` (10 ícones lucide), `kind` (`manual` \| `auto-agua` \| `auto-estudo`), `order`, `createdAt`, `archivedAt?`                                                                               | Metas padrão no primeiro acesso: Dormir 7h, Beber 2 L de água, Exercício, Cumprir blocos de estudo de hoje       |
| `GoalLog` (RegistroMeta)        | `id` (= `goalId:data`), `goalId`, `date` (`yyyy-MM-dd` local), `done`                                                                                                                                          | O `id` determinístico permite `upsert` idempotente                                                               |
| `WaterLog` (RegistroÁgua)       | `id`, `date`, `ml`, `time` (`HH:mm`)                                                                                                                                                                           |                                                                                                                  |
| `FocusSession` (SessãoFoco)     | `id`, `startedAt`, `plannedSec`, `actualSec`, `status` (`concluida` \| `interrompida`), `subjectId?`, `examId?`, `blockId?`                                                                                    | Entra no backup. Excluir a matéria/prova/bloco vinculado zera o vínculo                                          |
| `ActiveFocus` (SessãoFocoAtiva) | `id`, `status` (`ocioso` \| `rodando` \| `pausado`), `durationSec`, `startedAtMs`, `endsAtMs` (rodando), `remainingMs` (pausado), `locked`, `link`, `tabId`                                                    | **Fora do snapshot e do backup**: chave `daily:v2:focus` (histórica). No máximo uma. Só persiste rodando/pausada |

Integridade (`dataSnapshotSchema`): ids únicos em todas as coleções; `GoalLog.goalId` e os vínculos das sessões precisam existir (matéria, prova **do tipo prova**, bloco **do tipo estudo**).

### Migração v1 → v2

1. Primeiro acesso a `daily:v2` vazio, mas com `daily:v1` presente: o v1 é copiado para `daily:v1:pre-v2` (backup **antes** de migrar) e permanece intacto.
2. O envelope passa pelas migrações (`1 → 2`): preserva matérias e eventos e cria `preferences` padrão, as 4 metas padrão (`createdAt` = agora, relógio injetável) e coleções vazias.
3. O resultado é validado com zod e gravado em `daily:v2`.
4. Arquivos de backup v1 também são aceitos na importação (mesma migração, sem tocar nos dados atuais até a confirmação).

| Versão | Mudança                                                                                                           |
| ------ | ----------------------------------------------------------------------------------------------------------------- |
| 2      | `preferences`, `goals`, `goalLogs`, `waterLogs`, `focusSessions`; chave `daily:v2`; sessão ativa em chave própria |

## Entidades da versão 3 (hábitos)

| Entidade (`packages/shared/src/habits.ts`) | Campos                                                                                                                                                                                                                                      | Observações                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `Habit` (Hábito)                           | `id`, `name` (≤ 60), `icon` (12 ícones lucide), `color` (7 chaves da paleta), `type` (`check` \| `quantidade`), `unit` (≤ 12), `source` (`manual` \| `agua` \| `foco` \| `blocos`), `rules`, `createdAt`, `archivedAt?`, `endsOn?`, `order` | Fontes `agua`/`foco` exigem `quantidade`; `blocos` exige `check`. `endsOn` encerra a agenda sem arquivar        |
| `HabitRule` (Regra, versionada)            | `since` (início, âncora do intervalo), `repeat`, `target` (> 0 e obrigatória em `quantidade`), `time?` (`start` `HH:mm` + `durationMin`)                                                                                                    | Lista com ≥ 1 item, em ordem **estritamente crescente** de `since`; a última com `since ≤ dia` vale naquele dia |
| `Repeat`                                   | `dias-da-semana` (`days` 0–6, 0 = domingo; “todo dia” = os 7) ou `a-cada-n-dias` (`interval` 2–365)                                                                                                                                         | Módulo próprio (`lib/habits/repeat.ts`), reaproveitável pela recorrência de eventos                             |
| `HabitLog` (RegistroHábito)                | `id` (= `habitId:data`), `habitId`, `date`, `value` (≥ 0), `updatedAt`                                                                                                                                                                      | Só hábitos `manual`; `upsert` idempotente. Check: 0 ou 1                                                        |

Integridade: ids únicos; `HabitLog.habitId` precisa existir. Editar repetição, meta ou horário **acrescenta uma regra com `since` = hoje** (ou substitui a de hoje); o passado continua como era. Arquivar define `archivedAt`: o próprio dia conta, os seguintes não. Excluir remove também os registros (o “Desfazer” restaura o snapshot de antes).

### Migração v2 → v3

1. Primeiro acesso a `daily:v3` vazio com `daily:v2` presente: o v2 é copiado para `daily:v2:pre-v3` (antes de migrar) e permanece intacto.
2. Cada `Goal` vira um `Habit` **com o mesmo `id`**: `manual` → check/manual; `auto-agua` → quantidade em `ml`, fonte `agua`, meta = `waterGoalMl` das preferências; `auto-estudo` → check, fonte `blocos`. Todos “todo dia”, com `since` = dia de `createdAt`. Preservam título, `createdAt`, `archivedAt`, ordem e ícone (fora do conjunto → `target`); as cores são distribuídas pela paleta.
3. Cada `GoalLog` vira um `HabitLog` com valor 1 (concluída) ou 0. Diferença sutil: a meta antiga valia **até o dia anterior** ao arquivamento; o hábito vale **até o próprio dia**.
4. Idempotente: roda só sobre dados v2; dado ilegível segue o fluxo de corrupção (aviso + restaurar backup). Importar aceita arquivos v1, v2 e v3.

| Versão | Mudança                                                                |
| ------ | ---------------------------------------------------------------------- |
| 3      | `habits`, `habitLogs` no lugar de `goals`/`goalLogs`; chave `daily:v3` |

### Derivados dos hábitos (não são salvos; `apps/web/src/lib/habits`)

- **Agendado** (`isScheduled`): regra vigente na data + repetição + `archivedAt` + `endsOn`; fonte `blocos` sem blocos no dia = não agendado.
- **Valor** (`valueOn`): manual = registro; `agua` = ml do dia; `foco` = minutos reais das sessões (por dia de início); `blocos` = proporção concluída.
- **Estado do dia**: `futuro` | `nao-agendado` | `feito` | `parcial` | `perdido` | `pendente` (hoje, agendado e ainda não cumprido). **Nível** 0–4: check = 0 ou 4; quantidade = 0, ≤ 25 %, ≤ 50 %, < 100 %, ≥ 100 % da meta.
- **Sequência** e **melhor**: contam só dias agendados; dias não agendados não quebram nem somam; hoje pendente não quebra. **Taxa**: cumpridos ÷ agendados na janela (30 e 90 dias; hoje pendente fica de fora).
- **Agregado**: `dayConsistency` (% dos hábitos agendados cumpridos; sem hábitos agendados = neutro), `generalStreaks`, `aggregateMatrix` (52 semanas) e `generalRate`.
- Contas sempre em dias locais (sem `toISOString`/UTC): testadas em meses de 28 a 31 dias, ano bissexto e virada de ano. Edição retroativa: só hábitos manuais, de hoje até 366 dias atrás.

### Derivados das estatísticas (não são salvos)

Tudo em `apps/web/src/lib/stats` é função pura sobre o snapshot, com o “hoje” injetado:

- **Dia** = `yyyy-MM-dd` local; **semana** = segunda a domingo.
- **Próxima prova** e **preparação** (`nextExam`, `examPrep`): conteúdos concluídos ÷ total; prova sem conteúdos mostra “Adicione conteúdos”.
- **Horas** (`studyHoursByDay`): blocos de estudo planejados × concluídos por dia; **foco** (`focusSecondsByDay`): sessões por dia.
- **Água** (`waterOn`): soma por dia contra `waterGoalMl` (usada em “Hoje” e na meta automática de água).
- **Hábitos**: ver “Derivados dos hábitos” (sequência, taxa e consistência); as Estatísticas só consomem `lib/habits`.
- **Períodos** (`analysis.ts`): semana = 7, mês = 30, 90 dias = 90 (em barras semanais); a variação compara com o período anterior de mesmo tamanho.

### Sincronização com a nuvem (opcional, Supabase)

Local-first: o `localStorage` continua sendo a fonte usada pela UI; a nuvem é uma cópia por usuário. Código em `apps/web/src/lib/sync` e `lib/cloud`.

- **Tabela** `public.user_data(user_id pk → auth.users, data jsonb, version int, revision bigint, created_at, updated_at)`. RLS: `select/insert/update` só da própria linha, sem `delete` (a exclusão é a RPC `delete_my_account()`, que apaga o usuário e, em cascata, a linha). `revision` é incrementada **no servidor** por trigger; `data` tem checks de formato (objeto JSON) e tamanho (≤ 2 MB).
- **Concorrência otimista:** o envio é `UPDATE … WHERE revision = <última conhecida>`; zero linhas = outro dispositivo gravou antes.
- **Estado local de sync** (`daily:sync:<userId>` = `{ revision, hash }`): o último ponto em que dispositivo e nuvem eram iguais. `reconcile()` (puro, testado) decide: `push` (só o local mudou), `pull` (só a nuvem mudou ou local virgem no primeiro login), `adopt` (iguais), `conflict` (os dois mudaram — o usuário escolhe; antes de substituir o local, uma cópia vai para `daily:v3:pre-sync`).
- Comparação por SHA-256 do JSON **canônico** (chaves ordenadas), porque o `jsonb` do Postgres reordena chaves.
- **Segurança de formato:** a nuvem com `version` maior que `DATA_VERSION`, ou com dados que não passam no schema, nunca é sobrescrita (o app pede atualização/mostra erro).
- A sessão de foco ativa (`daily:v2:focus`) **não** é sincronizada.
- Mudou o formato salvo? Além de `DATA_VERSION` e da migração, lembre que dispositivos antigos passam a ver a nuvem como "mais nova".

### Sincronização entre abas

O evento `storage` (disparado só nas **outras** abas) chama `reload()` no store. **Limitação:** última escrita vence; não há mesclagem de edições simultâneas. Duas abas que finalizam a mesma sessão de foco gravam um único registro (`upsert` pelo `id`).

## Entidades da versão 4

### Compromisso (`StudyEvent`, `packages/shared/src/event.ts`)

Um objeto só (deixou de ser união discriminada):

| Campo       | Tipo                                     | Observação                                          |
| ----------- | ---------------------------------------- | --------------------------------------------------- |
| `id`        | string                                   |                                                     |
| `type`      | `tarefa` \| `prova` \| `especial`        | Tarefa é o padrão                                   |
| `title`     | 1–120                                    |                                                     |
| `start`     | ISO local                                | prazo/início                                        |
| `end`       | ISO local, ≥ `start`                     | término; igual ao início = pontual                  |
| `subjectId` | `Subject.id` \| null                     | matéria opcional                                    |
| `status`    | `pendente` \| `concluido` \| `cancelado` | cores reservadas (design system, seção 16)          |
| `notes`     | ≤ 2000                                   | “Descrição” no painel                               |
| `subtasks`  | `Subtask[]`                              | qualquer tipo; a UI chama de “Conteúdos” numa prova |
| `createdAt` | ISO local                                | “Criada em”; dados migrados usam o início           |

`Subtask`: `id`, `title` (1–120), `done`, `order` (o antigo `ContentItem`). Progresso = concluídas ÷ total (`subtaskProgress`).

### Outras mudanças

| Entidade            | Mudança                                                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FocusSession`      | sai `blockId`; entram `origin: 'cronometro' \| 'manual'` (padrão `cronometro`) e `note` (≤ 200). Registro manual: concluída, `plannedSec = actualSec`, `startedAt` = dia às 12:00 |
| `FocusLink` ativo   | sai `blockId` (o zod descarta a chave antiga ao ler `daily:v2:focus`)                                                                                                             |
| `Habit`             | fontes `manual` \| `agua` \| `foco` (sai `blocos`); cores da paleta nova                                                                                                          |
| `Subject`           | cores da paleta nova (`ciano, petroleo, gelo, lilas, fucsia, rosa, cinza`)                                                                                                        |
| `RestDay` (novo)    | `{ id, habitId \| null, date }`; `null` = todos os hábitos; id determinístico `rest:<habitId\|*>:<data>`                                                                          |
| `onboarding` (novo) | `{ waterHabitCreated }`: o hábito “Água” automático já foi criado (ou a conta já tinha dados). Sincroniza, para nunca recriar                                                     |

Integridade nova: subtarefas sem id repetido; descanso aponta para hábito existente (ou `null`) e não se repete por (hábito, data). Excluir um hábito remove os descansos dele.

### Derivados (v4)

- **Descanso** conta como não agendado: não quebra a sequência nem entra na taxa; cumprir num dia de descanso conta como feito. Estado do dia `descanso`; o calendário e os painéis do dia não listam o hábito.
- **Chama por hábito** = `streaks(habit).current`.
- **Tempo de foco** por dia = soma das sessões do cronômetro e dos registros manuais (`focusSecondsByDay`).
- **Página Tarefas** (`lib/tasks/sections.ts`): Atrasadas (prazo < agora), Hoje, Próximas (todas as futuras, sem limite, em Amanhã / Esta semana / Mais tarde) e Concluídas (últimos 30 dias). Prazo = `end`.
- **Perfil** (`lib/stats/profile.ts`): tarefas concluídas, foco na semana e total, melhor sequência entre os hábitos e dias ativos.

### Migração v3 → v4

1. Primeiro acesso a `daily:v4` vazio com `daily:v3` presente: o v3 é copiado para `daily:v3:pre-v4` e `daily:v3` **nunca é reescrito** (uma aba antiga que ainda escute essa chave não lê um formato que não entende). A data da migração fica em `daily:v4:migrated-at`.
2. Conversões: `entrega`, `estudo` e `revisao` → `tarefa`; `em-andamento` → `pendente`; `contents` da prova → `subtasks` (mesmos ids, ordem e estado); `examId` dos blocos sai; `blockId` sai das sessões (`origin: 'cronometro'`, `note: ''`); hábito `blocos` → manual de check (o histórico dele começa vazio: era derivado dos blocos, não havia registros); cores remapeadas; `restDays: []`; `onboarding.waterHabitCreated = true` se houver qualquer dado.
3. Idempotente: só roda sobre envelopes `version: 3`, e a função é estável sobre a própria saída. Dado ilegível segue o fluxo de corrupção (nada é inventado).
4. **Limpeza:** `daily:v3` e `daily:v3:pre-v4` são removidos 30 dias depois da migração (na abertura do app).
5. Exportar grava v4; importar aceita v1 a v4.
6. Uma aba antiga que grave em `daily:v3` depois da atualização dispara um aviso (“feche-a e recarregue”); o que ela gravar não é mesclado.

| Versão | Mudança                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------- |
| 4      | tipos e status novos, subtarefas, descansos, foco manual, `onboarding`, paleta nova; chave `daily:v4` |

### Sincronização com o v4

- A linha da nuvem com `version` < 4 passa pela mesma cadeia de migrações antes de ser validada; ela só é reescrita (já em v4) no próximo envio normal, isto é, numa edição de verdade.
- `version` > a do app continua bloqueando o envio (fase `outdated`, “Atualize o app”); o envio é compare-and-set por `revision`, então um app antigo que leu antes de o v4 gravar recebe conflito, relê e para.
- **Rebase do ponto de sincronia:** `daily:sync:<userId>` ganhou `version`. Se a meta é de um formato anterior e o local antigo (`daily:v3:pre-v4`) é exatamente o que foi sincronizado, o novo hash é o do local antigo migrado; sem essa cópia, o primeiro ciclo usa a nuvem como referência quando a revisão não mudou. Assim, atualizar o app não gera conflito falso.
- **Local vazio** é um predicado (`isPristineSnapshot`): o estado inicial ou só o hábito de água automático sem registros. Um dispositivo novo continua baixando a nuvem no primeiro login.
- A cópia de segurança antes de substituir o local passou a `daily:v4:pre-sync` (hoje `daily:v5:pre-sync`).

## Entidades da versão 5 (tarefas recorrentes)

### Regra de repetição (`Recurrence`, `packages/shared/src/recurrence.ts`)

Campo opcional `recurrence` do compromisso (ausente = não repete; Prova nunca tem). Nomes de campo em inglês, valores em pt-BR, como no resto do modelo.

| Campo      | Tipo                                                                                | Observação                                           |
| ---------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `freq`     | `diaria` \| `semanal` \| `mensal` \| `anual`                                        |                                                      |
| `interval` | 1–99                                                                                | “a cada N”                                           |
| `weekdays` | `0–6[]` (0 = domingo), ordenado e sem repetição                                     | só em `semanal`; ausente = o dia da semana do início |
| `monthDay` | 1–31 \| `ultimo`                                                                    | só em `mensal`; ausente = o dia do início            |
| `end`      | `{kind:'nunca'}` \| `{kind:'em', date}` (inclusiva) \| `{kind:'apos', count 1–999}` | a data final não pode ser antes do início            |

O compromisso com `recurrence` é a **série**: `start`/`end` são a primeira ocorrência (a âncora) e definem horário e duração de todas; `status` e `subtasks` são o modelo de cada ocorrência.

### Exceção de ocorrência (`OccurrenceException`, `exceptions[]`)

| Campo          | Tipo                                         | Observação                                 |
| -------------- | -------------------------------------------- | ------------------------------------------ |
| `id`           | `serieId@aaaa-mm-dd`                         | determinístico (uma por ocorrência)        |
| `eventId`      | id da série                                  | precisa existir e ser recorrente           |
| `originalDate` | `aaaa-mm-dd`                                 | o dia que a regra gerou                    |
| `kind`         | `pulada` \| `alterada`                       | pulada = excluída “somente esta”           |
| `changes`      | parcial de `title`, `start`, `end`, `notes`  | edição “somente esta”                      |
| `status`       | `concluido` \| `cancelado`                   | ausente = pendente                         |
| `doneSubtasks` | ids das subtarefas marcadas nesta ocorrência | as subtarefas recomeçam em cada ocorrência |

Só o que difere da série é salvo. Excluir a série remove as exceções dela.

### Regras de borda (`lib/recurrence/engine.ts`, com teste)

- Datas locais (`aaaa-mm-dd`), sem fuso; a hora vem da série.
- A semana começa no domingo; “a cada 2 semanas” conta semanas a partir da semana da âncora.
- Dia 29–31 num mês mais curto cai no último dia; 29/02 anual cai em 28/02 nos anos comuns.
- “Até” é inclusivo; “após N” conta todas as ocorrências geradas, inclusive as puladas.
- Expansão só na janela pedida (fórmula fechada por frequência, sem iterar desde a âncora); no máximo 1000 ocorrências por janela; a próxima ocorrência é procurada até 730 dias à frente.

### Derivados (v5)

- **Calendário:** `expandEvents(events, exceptions, janela)` gera `EventView` (o compromisso + `seriesId`, `originalDate`) com id `serie@data` só para a janela visível de cada visão.
- **Tarefas:** “Próximas” mostra a próxima ocorrência pendente de cada série e “+N nesta semana”; “Atrasadas” inclui ocorrências perdidas só dos últimos 7 dias (`OVERDUE_WINDOW_DAYS`; avulsos não têm limite). O contador da sidebar soma avulsos pendentes vencidos e ocorrências pendentes até hoje nessa janela.
- **Perfil:** tarefas concluídas contam as ocorrências concluídas.

### Escopo de edição e exclusão (`lib/data/series.ts`)

| Escopo             | Editar                                                                                                                                                 | Excluir                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Somente esta       | exceção `alterada` com as mudanças (só título, horário e notas)                                                                                        | exceção `pulada`                                  |
| Esta e as próximas | a série antiga termina na véspera; uma série nova começa nesta data (dias e “após N” restantes calculados); as exceções dali em diante passam para ela | a série termina na véspera (ou some, se for a 1ª) |
| Todas              | muda a série (a data da âncora fica)                                                                                                                   | remove a série e as exceções                      |

### Migração v4 → v5

1. Mesmo padrão do v4: `daily:v4` é copiado para `daily:v4:pre-v5` e **nunca reescrito**; a data vai para `daily:v5:migrated-at`; `daily:v4`, `daily:v4:pre-v5` e as chaves auxiliares do v4 (e o que restar do v3) são removidos 30 dias depois.
2. Conversão: só acrescenta `exceptions: []` (nenhum compromisso antigo repete).
3. Idempotente; exportar grava v5; importar aceita v1 a v5.

| Versão | Mudança                                                        |
| ------ | -------------------------------------------------------------- |
| 5      | `recurrence` no compromisso e `exceptions[]`; chave `daily:v5` |

### Sincronização com o v5

- Sem mudança no esquema do Supabase: a linha continua sendo um envelope JSON (agora `version: 5`).
- Um app v4 em cache que leia uma linha v5 bloqueia o envio (fase `outdated`, “Atualize o app”); o envio é compare-and-set por `revision`, então ele nunca sobrescreve dados v5.
- O rebase do ponto de sincronia ficou genérico: a meta guarda a `version`, e a cópia pré-migração daquela versão (`daily:vN:pre-vN+1`) é a referência. Testes em `lib/sync/engine-v5.test.ts`.

## Entidades da versão 6 (medalhas)

### Conquista (`Achievement`, `packages/shared/src/achievement.ts`)

| Campo      | Tipo                          | Observação                                                                      |
| ---------- | ----------------------------- | ------------------------------------------------------------------------------- |
| `id`       | `[a-z0-9-]{1,40}`             | id do catálogo (`lib/achievements/catalog.ts`), estável; desconhecido é mantido |
| `level`    | 1–3                           | 1 bronze, 2 prata, 3 ouro (medalha de nível único só tem o 1)                   |
| `levels`   | ISO local[] (tamanho = level) | quando cada nível foi alcançado; o último é o nível atual                       |
| `featured` | boolean                       | na vitrine do perfil (até 3)                                                    |

Outras mudanças: `onboarding.achievementsSeededAt` (ISO local ou `null` = concessão retroativa pendente) e `preparedAt` (ISO local, opcional) na **Prova**: posta quando todos os conteúdos (≥ 1) ficam prontos **antes do início**, tirada se um for desmarcado antes, congelada depois do início. Integridade: medalhas sem id repetido; o histórico de níveis tem o tamanho do nível. **Só a conquista é gravada; o progresso é sempre calculado.** Um snapshot com medalha não é “virgem”.

### Motor (`lib/achievements`, puro)

- `facts.ts` monta, num passe, listas datadas (uma unidade por item: tarefa, dia, sessão…); a meta N é alcançada na data do N-ésimo item. Datas de dia ficam ao meio-dia e nunca passam de “agora”. As séries são expandidas só até hoje, e só para “Dia limpo” (as contagens leem as exceções).
- `evaluate` devolve só o novo (medalha nova ou nível acima), é idempotente e nunca rebaixa. Na **concessão retroativa**, cada nível leva a data em que o histórico atingiu a meta; fora dela, a data da avaliação.
- Regras: Tarefa e Especial contam como tarefas (Prova tem medalha própria); cancelada, pulada e subtarefa apagada do modelo não contam; dia sem tarefa não conta em “Dia limpo”; descanso e dia não agendado não quebram sequência; água pela meta do dia (regra versionada do hábito Água, ou a preferência); registro manual de foco soma horas, mas não é “sessão completa”.
- O runner (`runner.ts`) avalia com debounce de 600 ms depois de mudanças relevantes, grava numa escrita só (medalhas, marca retroativa e `preparedAt`) e avisa uma vez, agrupado; com o Modo Foco rodando, o aviso espera. Desfazer não remove medalhas.

### Migração v5 → v6

1. Mesmo padrão: `daily:v5` → `daily:v5:pre-v6` (nunca reescrito), data em `daily:v6:migrated-at`, limpeza das chaves do v5 (e do que restar do v4/v3) em 30 dias.
2. Conversão: `achievements: []` e `onboarding.achievementsSeededAt: null` (a 1ª avaliação concede o histórico com um único resumo).
3. Idempotente; exportar grava v6; importar aceita v1 a v6.

| Versão | Mudança                                                                                      |
| ------ | -------------------------------------------------------------------------------------------- |
| 6      | `achievements[]`, `onboarding.achievementsSeededAt`, `preparedAt` na prova; chave `daily:v6` |

### Sincronização com o v6

- Sem mudança no esquema do Supabase. App v5 diante de uma nuvem v6 fica em “Atualize o app” e não envia (compare-and-set por `revision`).
- **Conflito:** qualquer que seja a escolha, as medalhas dos dois lados são unidas (`withAchievementsOf` em `lib/sync/engine.ts`): nível mais alto, data mais antiga de cada nível, destaque da versão escolhida (até 3); a concessão retroativa fica com a marca mais antiga. Escolher a nuvem com medalhas a mais no dispositivo reenvia a união no ciclo seguinte. Testes em `lib/sync/engine-v6.test.ts`.

## Entidades da versão 7 (lembretes)

| Campo        | Onde        | Tipo                         | Observação                                                                                         |
| ------------ | ----------- | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `reminders?` | Compromisso | `{ beforeMin }[]`, até 3     | minutos antes do início (0 a 43 200 = 30 dias), sem repetidos; numa série vale para as ocorrências |
| `reminder?`  | Hábito      | `{ time: "HH:mm", enabled }` | desligado guarda o horário; não é regra (mudar não cria regra nova nem reescreve o passado)        |

Compromisso “dia inteiro” (prazo 23:59 ou meia-noite) lembra na hora padrão das preferências de notificação, `beforeMin` arredondado para dias.

### Materialização (`lib/reminders`, puro)

- `plan.ts` calcula os disparos dos **próximos 14 dias** (teto de 300): ocorrências pendentes (concluída, cancelada ou pulada não lembram; exceções valem), hábitos só em dia agendado, fora do descanso e ainda não cumpridos hoje. Ids estáveis: `tarefa:{eventoId}@{aaaa-mm-dd}:{antesMin}` (a data é a original da ocorrência) e `habito:{habitoId}:{aaaa-mm-dd}`.
- `zone.ts` converte hora local → UTC no fuso IANA do aparelho (virada de mês e ano, bissexto; hora que não existe no horário de verão vai para depois do salto, hora repetida fica com a primeira).
- O servidor não conhece tarefas nem hábitos: recebe só esta lista (`lembretes_sincronizar`). O título só vai se a pessoa ligou “Mostrar o título”.
- `publisher.ts` publica com debounce de 2 s, de hora em hora e ao voltar a rede, só com login **e** o dispositivo ativado; o que falhar fica no outbox (`dirty` em `daily:push:<userId>`).

### Migração v6 → v7

1. Mesmo padrão: `daily:v6` → `daily:v6:pre-v7` (nunca reescrito), data em `daily:v7:migrated-at`, limpeza das chaves do v6 em 30 dias.
2. Conversão: nenhuma (os campos novos são opcionais). Idempotente; exportar grava v7; importar aceita v1 a v7.

| Versão | Mudança                                                            |
| ------ | ------------------------------------------------------------------ |
| 7      | `reminders` no compromisso, `reminder` no hábito; chave `daily:v7` |

### Sincronização com o v7

- Sem mudança no esquema do Supabase (`user_data` guarda o envelope como está). App v6 em cache diante de uma nuvem v7 fica em “Atualize o app” e não envia; ele também não lê `daily:v7` (grava só em `daily:v6`, que o v7 já não usa). Testes em `lib/sync/engine-v7.test.ts`.
- Os lembretes publicados (tabela `reminders`) são derivados: cada aparelho ativado republica a partir dos próprios dados; o mais recente vence.

## Entidades da versão 8 (eventos em conjunto)

| Campo            | Onde        | Tipo                                                         | Observação                                                                                                        |
| ---------------- | ----------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `compartilhado?` | Compromisso | `{ conviteId, comUsuario, papel, estado }` (`isSharedEvent`) | `papel`: `convidante`/`convidado`; `estado`: `aguardando`/`aceito`/`expirado`; `comUsuario` = o @ da outra pessoa |

- Quem convida cria o evento na hora (`aguardando`); ao saber do aceite vira `aceito` (“Com @amigo”), e um convite vencido vira `expirado`. Cancelar tira a marca. Uma ocorrência de série convidada sai da série (“só esta”) e vira um evento avulso.
- Quem aceita: o **próprio aparelho** cria o evento a partir do instantâneo do convite (o servidor nunca escreve agendas), idempotente pelo `conviteId`; `convites_aceitos_pendentes_de_materializar` recupera o que faltou e `convites_confirmar_materializados` encerra. Depois do aceite, as cópias não se propagam. Duplicar um evento não leva a marca.

### Migração v7 → v8

1. Mesmo padrão: `daily:v7` → `daily:v7:pre-v8` (nunca reescrito), limpeza das chaves do v7 em 30 dias.
2. Conversão: nenhuma (campo opcional). Exportar grava v8; importar aceita v1 a v8. Testes em `lib/data/v8-shared-events.test.ts`.

| Versão | Mudança                                          |
| ------ | ------------------------------------------------ |
| 8      | `compartilhado` no compromisso; chave `daily:v8` |

### Sincronização com o v8

- Sem mudança no esquema do Supabase. App v7 em cache diante de uma nuvem v8 fica em “Atualize o app” e não envia (`lib/sync/engine-v8.test.ts`).
- O `@` da outra pessoa vai na marca e, portanto, no backup e na sincronização da própria conta (é o único dado de outra pessoa gravado; nome e foto, não).
- Riscos: dois aparelhos aceitando o mesmo convite ao mesmo tempo criam o evento cada um; a sincronização (último a gravar vence) fica com uma cópia, e o `conviteId` impede uma segunda materialização depois disso.

## Supabase: caixa de notificações e convites (Prompt 20)

Migrações `20261211000001`–`20261211000003` (reversões em `supabase/rollback/`, testes em `supabase/tests/inbox_security.test.sql`). Aplicar **depois** das do 15 e do 16.

| Tabela          | Colunas principais                                                                                                                                                 | Regras                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notifications` | `id`, `user_id` (cascata), `tipo` (`amizade_pedido`, `amizade_aceita`, `convite_evento`, `convite_aceito`), `payload` (≤ 512 B), `criada_em`, `lida_em`            | o dono lê (RLS); marcar, apagar e contar só por função; inserção só por gatilho ou função; 90 dias                                                         |
| `event_invites` | `id`, `de_user`, `para_user` (nulos ao excluir a conta), `instantaneo` (validado, ≤ 2 KB), `estado`, `criado_em`, `respondido_em`, `expira_em`, `materializado_em` | não para si; vence em 30 dias ou no início do evento; quem convidou vê `recusado` como `pendente`; excluir a conta apaga pendentes e anonimiza respondidos |
| `inbox_prefs`   | `user_id`, `amizades`, `convites`                                                                                                                                  | só por função                                                                                                                                              |

**Gatilhos aditivos:** `friend_requests` (pedido criado → aviso; pedido apagado → aviso some) e `friendships` (amizade criada → “aceitou seu pedido” para quem pediu).

**Funções** (`SECURITY DEFINER`, `search_path = ''`, só `authenticated`): `convite_enviar` (20/dia, 20 pendentes, 10 para a mesma pessoa; só amigos ativos sem bloqueio, senão `nao_encontrado`), `convite_cancelar`, `convite_responder` (aceitar devolve o instantâneo), `convites_listar`, `convites_aceitos_pendentes_de_materializar`, `convites_confirmar_materializados`, `notificacoes_listar` (paginada), `notificacoes_marcar_lidas`, `notificacoes_apagar`, `notificacoes_contar_nao_lidas`, `notificacoes_prefs_ler`, `notificacoes_prefs_salvar`. `inbox_limpeza()` (só `service_role`, pelo `pg_cron`) vence convites e apaga o que passou de 90 dias.

**Cliente:** `lib/notifications` (repositório, regras puras de convite e materialização, store em memória `useInbox`, limpo ao sair). O distintivo único de Notificações é atualizado ao abrir, ao focar e a cada 60 s, só com a aba visível e o perfil social ativo.

## Supabase: lembretes push (Prompt 19)

Só no servidor; configuração em `docs/push-setup.md`. Migrações `20261207000001`–`20261207000003` (reversões em `supabase/rollback/`, testes em `supabase/tests/push_security.test.sql`).

| Tabela               | Colunas principais                                                                                               | Regras                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `push_subscriptions` | `endpoint` (https, único), `p256dh`, `auth`, `label`, `created_at`, `last_seen_at`, `last_success_at`            | até 10 por conta; o cliente lê só id, rótulo e datas; 404/410 na entrega apaga; 90 dias sem uso apaga |
| `notification_prefs` | `tarefas`, `habitos`, `mostrar_titulo` (falso), `silencio_inicio/fim`, `fuso`, `hora_dia_inteiro` (09:00)        | categoria desligada apaga os pendentes dela; desligar o título apaga os títulos guardados             |
| `reminders`          | PK (`user_id`, `id`), `kind`, `fire_at`, `title?`, `detail`, `url`, `status`, `failure`, `generation`, `sent_at` | 300 pendentes por geração (600 no total), 30 dias à frente; atraso > 15 min = `falhou`; silêncio adia |
| `push_rate_limits`   | `user_id`, `action`, `window_start`, `count`                                                                     | limite por função (registrar, sincronizar, preferências, teste)                                       |

Escritas só pelas funções `push_*`, `lembretes_*` e `prefs_salvar` (SECURITY DEFINER, `search_path` vazio); coleta e resultado (`lembretes_coletar_vencidos`, `lembretes_registrar_resultado`) só para `service_role`, usadas pela Edge Function `send-due-reminders`. Tudo cai em cascata com a conta.

## Supabase: perfil social (fundação, Prompt 15)

Só no servidor (nada no `daily:v6`, no backup local de estudos nem na sincronização). Migrações em `supabase/migrations/` (aplicadas pelo dono, veja `docs/social-setup.md`), reversões em `supabase/rollback/`, testes pgTAP em `supabase/tests/`.

| Tabela               | Colunas principais                                                                                                                                                                                                                                            | Regras                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`           | `user_id` (PK → `auth.users`, cascata), `username`, `display_name`, `avatar_path`, `avatar_version`, `discoverable`, `show_achievements`, `show_streaks`, `show_stats`, `created_at`, `updated_at`, `social_enabled_at`, `disabled_at`, `username_changed_at` | @: 3–20, `a–z 0–9 . _`, minúsculo, sem bordas nem sinais seguidos, não reservado, único (`lower`); nome 1–40 sem controle; foto só em `{user_id}/avatar.webp`; padrões seguros; 14–17 sem busca, sequências nem estatísticas |
| `profile_private`    | `user_id`, `birth_month` (1º dia do mês)                                                                                                                                                                                                                      | só ano e mês; a data completa vai só à função de ativação e não é guardada                                                                                                                                                   |
| `consents`           | `kind` (`perfil_social`, `politica_privacidade`), `text_version`, `accepted_at`, `revoked_at`                                                                                                                                                                 | auditável; só a exclusão do perfil apaga                                                                                                                                                                                     |
| `username_history`   | `user_id` (nulo após excluir), `username`, `released_at`                                                                                                                                                                                                      | @ liberado reservado por 90 dias para outras pessoas                                                                                                                                                                         |
| `reserved_usernames` | `name`                                                                                                                                                                                                                                                        | a mesma lista de `packages/shared` (teste compara)                                                                                                                                                                           |
| `social_rate_limits` | `user_id`, `action`, `window_start`, `count`                                                                                                                                                                                                                  | interna das funções                                                                                                                                                                                                          |

**RLS (nesta etapa, só o dono):** `select` só da própria linha em `profiles`, `profile_private`, `consents` e `username_history`; `update` direto só em `profiles` e só nas colunas de nome, foto e privacidade; nada para `anon`; `reserved_usernames` e `social_rate_limits` sem acesso direto. Storage `avatars`: privado, 300 KB, só `image/webp`, o dono lê, envia, troca e apaga só o seu (enviar exige perfil ativo).

**Funções** (`SECURITY DEFINER`, `search_path = ''`, só `authenticated`): `social_username_status` (30/min e 300/dia; não revela de quem é o @), `social_activate` (idade ≥ 14 exata pelo `age()`, 5 tentativas por hora, devolve um código em vez de exceção para o limite valer), `social_change_username` (1 a cada 30 dias), `social_set_active` (desativar revoga o aceite; reativar pede novo aceite) e `social_delete_profile` (recusa enquanto a foto existir no Storage; o app a apaga antes).

**Cliente:** `lib/social` só fala com o servidor quando a pessoa abre Preferências → Perfil social; um cache mínimo por usuário (`daily:social:<id>` = @, nome, versão da foto) e a foto no Cache Storage (`daily-avatar`, por versão) mostram o perfil sem rede e somem ao sair da conta. Tabela, função ou bucket ausentes deixam o recurso “indisponível” sem afetar o resto. O backup inclui um campo de topo `social` (perfil e aceites, sem a foto em binário), fora de `data`: a importação o ignora.

## Supabase: amizades, bloqueios e denúncias (Prompt 16)

Migrações `supabase/migrations/2026111600000{1..4}_friends_*.sql` (aplicadas pelo dono **depois** das do Prompt 15), reversões em `supabase/rollback/`, testes em `supabase/tests/friends_security.test.sql`.

| Tabela            | Colunas principais                                                                                                                                                                                                                        | Regras                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles` (+)    | `suspended_at`, `suspended_reason` (≤ 500)                                                                                                                                                                                                | só o dono do projeto escreve (sem GRANT de coluna); a pessoa lê a própria linha                                                                             |
| `friend_requests` | `id`, `from_user`, `to_user`, `status` (`pendente`/`recusada`), `created_at`, `responded_at`, `sender_visible_until`                                                                                                                      | não para si; 1 linha por sentido; 1 pendente por par; aceitar cria a amizade e apaga; cancelar apaga (recusado: só esconde, a carência de 30 dias continua) |
| `friendships`     | `user_a`, `user_b`, `created_at`                                                                                                                                                                                                          | par canônico `user_a < user_b`, uma linha por par                                                                                                           |
| `blocks`          | `blocker`, `blocked`, `blocked_username`, `blocked_display_name`, `created_at`                                                                                                                                                            | não a si; o retrato serve só à lista de quem bloqueou                                                                                                       |
| `reports`         | `reporter_id`, `reported_id` (nulos ao excluir a conta), `reported_username`, `reported_display_name` (retrato), `reason` (5 valores), `detail` (≤ 500), `status` (`pendente`/`resolvida`/`descartada`), `resolved_at`, `resolution_note` | ninguém lê pelo app                                                                                                                                         |

**RLS:** ligada nas quatro tabelas, sem nenhuma política e com `revoke all` de `anon` e `authenticated`: qualquer acesso direto falha. Storage `avatars`: nova política de leitura “amigos leem” (`social_pode_ver_avatar(name)`: amizade, sem bloqueio, os dois perfis ativos e não suspensos, mesma faixa).

**Funções** (`SECURITY DEFINER`, `search_path = ''`, só `authenticated`, todas com limite de taxa): `social_buscar_perfis` (30/min, 500/dia), `social_enviar_solicitacao` (20/dia, 20 pendentes, 200 amigos), `social_responder_solicitacao`, `social_cancelar_solicitacao`, `social_desfazer_amizade`, `social_listar_amigos`, `social_listar_solicitacoes`, `social_contar_solicitacoes_recebidas`, `social_bloquear`, `social_desbloquear`, `social_listar_bloqueados`, `social_denunciar` (5/dia). Internas: `social_estado_proprio`, `social_perfil_utilizavel`, `social_podem_conectar` (a origem de todo “não encontrado”), `social_total_amigos`, `social_pendentes_enviadas`, `social_aplicar_bloqueio`.

**Exclusões:** excluir a conta apaga pedidos, amizades e bloqueios em cascata e deixa as denúncias sem os identificadores (conteúdo mantido; retenção sugerida de 12 meses depois de resolvida). Excluir o perfil social (função do Prompt 15, intocada) dispara o gatilho novo `profiles_friends_cleanup`, que apaga amizades, pedidos e os bloqueios feitos pela pessoa (os feitos contra ela continuam).

**Cliente:** `lib/social/friends-*` (repositório, máquina de estados pura, store em memória `useFriends`, contador `friend-counter.ts`). Nada de outras pessoas no `localStorage`, no IndexedDB, no `daily:v6`, no backup ou na sincronização.
