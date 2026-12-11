# Lembretes push: ligar na produção (guia do dono do projeto)

Este guia é para quem administra o Supabase e a Vercel de produção. **Nada do push é aplicado automaticamente**: o repositório traz só as migrações, as reversões, a Edge Function e os testes. Sem estes passos, Preferências → Notificações mostra “ainda não disponível” e o resto do app funciona igual.

Como funciona: o app de cada pessoa calcula os disparos dos próximos 14 dias e os publica na tabela `reminders` (com o título só se ela escolheu mostrá-lo). A cada minuto, o `pg_cron` chama a Edge Function `send-due-reminders`, que pega os lembretes vencidos e os entrega por Web Push (VAPID, `aes128gcm`).

**Custo:** nada além do plano gratuito do Supabase e da Vercel. São cerca de 43.200 invocações por mês (uma por minuto), contra 500 mil do plano gratuito; o envio em si passa pelos serviços de push dos navegadores, sem conta nem custo.

**Ordem recomendada:** passos 1 a 7 antes do deploy do front que mostra a seção (ou depois, tanto faz: o front é seguro em qualquer ordem). Rode cada passo, confira e só então siga. Cada passo diz como desfazer.

| Caminho                                                 | O que é                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `supabase/migrations/20261207000001_push_tables.sql`    | Tabelas, RLS e permissões por coluna                                            |
| `supabase/migrations/20261207000002_push_functions.sql` | Funções do app (registrar, sincronizar, preferências, teste)                    |
| `supabase/migrations/20261207000003_push_server.sql`    | Funções do servidor (coletar, registrar resultado, limpeza) e o cron de exemplo |
| `supabase/rollback/20261207*.down.sql`                  | Reversões (aplicar em ordem inversa: 3, 2, 1)                                   |
| `supabase/tests/push_security.test.sql`                 | Testes pgTAP (rodam no CI num Supabase local, nunca na produção)                |
| `supabase/functions/send-due-reminders/`                | Edge Function (`index.ts`) e a lógica pura testada (`logic.ts`)                 |

As migrações só acrescentam: não mexem em `user_data`, em `delete_my_account()` nem no social. Tudo cai em cascata quando a conta é excluída.

## 1. Gerar as chaves VAPID

No seu computador (não no servidor):

```bash
npx web-push@3.6.7 generate-vapid-keys
```

Guarde a **pública** e a **privada** num gerenciador de senhas. A privada nunca vai para o Git nem para o front.

- **Verificar:** a pública tem 87 caracteres (base64url) e começa com `B`.
- **Reverter:** nada a desfazer; para trocar de par, gere outro e refaça os passos 2 e 6 (os dispositivos ativados precisarão ativar de novo).

## 2. Variável na Vercel

Vercel → projeto → Settings → Environment Variables: `VITE_VAPID_PUBLIC_KEY` = a chave **pública**, em Production (e Preview, se quiser testar lá). Faça um redeploy.

- **Verificar:** no app publicado, Preferências → Notificações mostra o botão “Ativar neste dispositivo” para quem entrou na conta (antes dos passos 3 e 6, ativar responde “ainda não disponível”, o que é esperado).
- **Reverter:** apague a variável e faça um redeploy: a seção volta a “ainda não disponível”.

## 3. Aplicar as migrações

Antes, confira que nada colide (SQL Editor):

```sql
select table_name from information_schema.tables
 where table_schema = 'public'
   and table_name in ('push_subscriptions','notification_prefs','reminders','push_rate_limits');
select proname from pg_proc
 where proname like 'push\_%' or proname like 'lembretes\_%' or proname = 'prefs_salvar';
```

Depois aplique os três arquivos `20261207…`, na ordem, pelo SQL Editor (cada um roda numa transação) ou com `npx supabase@2.122.1 db push` no projeto vinculado.

- **Verificar:** as quatro tabelas aparecem com RLS ligada (Database → Tables, cadeado) e esta consulta devolve 0 linhas (nenhuma função do servidor exposta ao app):

  ```sql
  select p.proname from pg_proc p
   where p.proname in ('lembretes_coletar_vencidos','lembretes_registrar_resultado','push_limpeza')
     and (has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('anon', p.oid, 'execute'));
  ```

- **Reverter:** rode `supabase/rollback/20261207000003_push_server.down.sql`, depois o `…02` e o `…01`. Apaga as tabelas e os dados do push (os estudos não são tocados).

## 4. Ligar `pg_cron` e `pg_net`

Database → Extensions: ative **pg_cron** e **pg_net**.

- **Verificar:** `select extname from pg_extension where extname in ('pg_cron','pg_net');` devolve as duas.
- **Reverter:** desative as duas na mesma tela (antes, apague os jobs do passo 7).

## 5. Guardar o segredo do cron no Vault

Gere um segredo longo (≥ 32 caracteres), por exemplo com `openssl rand -base64 48`, e guarde no Vault:

```sql
select vault.create_secret('<segredo-longo-aleatorio>', 'push_cron_secret');
```

O mesmo valor vai para a Edge Function no passo 6. Ele nunca fica no Git nem no SQL dos jobs (que o lê do Vault).

- **Verificar:** `select name from vault.secrets where name = 'push_cron_secret';` devolve uma linha.
- **Reverter:** `delete from vault.secrets where name = 'push_cron_secret';`

## 6. Publicar a Edge Function e os segredos dela

```bash
npx supabase@2.122.1 functions deploy send-due-reminders --project-ref <ref-do-projeto>
npx supabase@2.122.1 secrets set --project-ref <ref-do-projeto> \
  VAPID_PUBLIC_KEY=<pública> VAPID_PRIVATE_KEY=<privada> \
  VAPID_SUBJECT=mailto:<seu-email> PUSH_CRON_SECRET=<o-segredo-do-passo-5>
```

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já existem nas Edge Functions. A função é implantada **sem verificação de JWT** (`supabase/config.toml`): quem a autentica é o segredo `x-cron-secret`, comparado em tempo constante; sem ele, ou com um segredo curto, ela recusa tudo.

- **Verificar:** `curl -i -X POST https://<ref>.supabase.co/functions/v1/send-due-reminders` responde **401**; com `-H "x-cron-secret: <segredo>"` responde **200** com `{"lembretes":0}` (nada vencido).
- **Reverter:** `npx supabase@2.122.1 functions delete send-due-reminders --project-ref <ref>` e `secrets unset` das quatro variáveis.

## 7. Criar os jobs do cron

No SQL Editor (troque `<ref-do-projeto>`):

```sql
select cron.schedule('daily-send-due-reminders', '* * * * *', $cron$
  select net.http_post(
    url := 'https://<ref-do-projeto>.supabase.co/functions/v1/send-due-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (
        select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
$cron$);

select cron.schedule('daily-push-cleanup', '17 6 * * *', $cron$ select public.push_limpeza(); $cron$);
```

- **Verificar:** depois de 2 minutos, `select status, return_message from cron.job_run_details order by start_time desc limit 5;` mostra `succeeded`, e `select status_code from net._http_response order by created desc limit 5;` mostra `200`.
- **Reverter:** `select cron.unschedule('daily-send-due-reminders'); select cron.unschedule('daily-push-cleanup');`

## 8. Notificação de teste

No app publicado, entre na conta, abra Preferências → Notificações, toque em “Ativar neste dispositivo”, aceite a permissão e toque em “Enviar notificação de teste”. No iPhone ou iPad, só funciona no app instalado (Compartilhar → “Adicionar à Tela de Início”).

- **Verificar:** a notificação de teste do Daily chega em até 1 minuto, com o app fechado; tocar nela abre o Daily. Em seguida, crie uma tarefa para daqui a 20 minutos com o lembrete “10 min antes” e confira que ela chega na hora.
- **Reverter:** “Desativar neste dispositivo” apaga o dispositivo e os lembretes pendentes.

## 9. Acompanhar os logs

- Supabase → Edge Functions → `send-due-reminders` → Logs: uma linha por execução, **só com contagens**, nunca títulos nem endereços.
- Saúde no banco:

  ```sql
  select status, failure, count(*) from public.reminders group by 1, 2;
  select count(*) from public.push_subscriptions;
  ```

  Muitos `falhou/atrasado` = o cron parou (passo 7); muitos `falhou/entrega` = confira as chaves VAPID (passo 6).

- **Reverter:** nada a desfazer (só leitura).

## 10. Desligar tudo

Para pausar sem perder nada: `select cron.unschedule('daily-send-due-reminders');` (os lembretes vencidos há mais de 15 minutos viram `falhou/atrasado`, sem rajada ao religar). Para remover de vez, na ordem:

1. `cron.unschedule` dos dois jobs (passo 7);
2. apagar a Edge Function e os segredos (passo 6) e o segredo do Vault (passo 5);
3. reverter as migrações (passo 3: `…03`, `…02`, `…01`);
4. apagar `VITE_VAPID_PUBLIC_KEY` na Vercel e fazer um redeploy (passo 2);
5. desativar `pg_cron` e `pg_net`, se nada mais os usar (passo 4).

- **Verificar:** Preferências → Notificações mostra “ainda não disponível”; o resto do app segue igual (o e2e “sem login ou sem as tabelas do push” prova isso).
- **Reverter:** refaça os passos 2 a 7.
