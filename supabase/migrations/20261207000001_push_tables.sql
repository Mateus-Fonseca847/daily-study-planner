-- =============================================================================================
-- Lembretes push (Prompt 19) — 1/3: tabelas, RLS e auxiliares internas.
--
-- Só ACRESCENTA objetos novos. Não altera `user_data`, `delete_my_account()` nem nada do perfil
-- social ou das amizades. Excluir a conta (auth.users) apaga tudo daqui em cascata.
-- Sem extensões: pg_cron e pg_net são ligados pelo dono do projeto (docs/push-setup.md).
-- Reversão: supabase/rollback/20261207000001_push_tables.down.sql (depois das 3 e 2).
--
-- Dados guardados (o mínimo, LGPD): por dispositivo, o endereço de entrega do navegador, as duas
-- chaves públicas da assinatura e um rótulo (“Chrome no Windows”); por lembrete, a hora de
-- disparo, um texto curto (“Começa às 14:00”), o destino interno e o título só se a pessoa
-- escolher “Mostrar o título”. Nenhum outro dado dos estudos sai do aparelho.
-- =============================================================================================

-- Dispositivos que recebem push (uma assinatura Web Push por navegador). O endereço de entrega
-- é único: o mesmo navegador numa conta nova passa a ser da conta nova.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null
    constraint push_subscriptions_endpoint check (
      char_length(endpoint) between 20 and 1000 and endpoint ~ '^https://[^[:space:]]+$'
    ),
  p256dh text not null
    constraint push_subscriptions_p256dh check (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
  auth text not null
    constraint push_subscriptions_auth check (auth ~ '^[A-Za-z0-9_-]{16,30}={0,2}$'),
  label text not null
    constraint push_subscriptions_label check (char_length(btrim(label)) between 1 and 60),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_success_at timestamptz,
  constraint push_subscriptions_endpoint_unique unique (endpoint)
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

-- Preferências de notificação (uma linha por conta). Valem em todos os dispositivos.
-- `fuso`: fuso IANA do último dispositivo que salvou (para o silêncio ser avaliado no servidor).
create table public.notification_prefs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tarefas boolean not null default true,
  habitos boolean not null default true,
  -- Privacidade por padrão: sem o título, a notificação diz só o tipo e a hora.
  mostrar_titulo boolean not null default false,
  silencio_inicio time,
  silencio_fim time,
  fuso text not null default 'America/Sao_Paulo'
    constraint notification_prefs_fuso check (char_length(fuso) between 1 and 64),
  hora_dia_inteiro time not null default '09:00',
  updated_at timestamptz not null default now(),
  constraint notification_prefs_silencio check (
    (silencio_inicio is null) = (silencio_fim is null)
    and (silencio_inicio is null or silencio_inicio <> silencio_fim)
  )
);

-- Próximos disparos, materializados pelo app (o servidor só entrega o que está aqui).
-- Ids determinísticos: `tarefa:{eventoId}@{aaaa-mm-dd}:{antesMin}`, `habito:{habitoId}:{aaaa-mm-dd}`
-- e `teste:{dispositivo}:{epoch}` (notificação de teste, só para um dispositivo).
-- `generation`: a publicação completa a que o lembrete pertence (a última apaga os órfãos).
create table public.reminders (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  kind text not null constraint reminders_kind check (kind in ('tarefa', 'habito', 'teste')),
  fire_at timestamptz not null,
  title text constraint reminders_title check (
    title is null or char_length(btrim(title)) between 1 and 120
  ),
  detail text not null constraint reminders_detail check (char_length(btrim(detail)) between 1 and 80),
  url text not null constraint reminders_url check (
    char_length(url) between 1 and 200 and url ~ '^/[A-Za-z0-9/?=&_-]*$' and url !~ '^//'
  ),
  subscription_id uuid references public.push_subscriptions (id) on delete cascade,
  status text not null default 'pendente'
    constraint reminders_status check (status in ('pendente', 'enviado', 'falhou')),
  failure text constraint reminders_failure check (
    failure is null or failure in ('atrasado', 'sem_dispositivo', 'entrega')
  ),
  generation uuid,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint reminders_id check (
    (kind = 'tarefa' and id ~ '^tarefa:[A-Za-z0-9_-]{1,64}@[0-9]{4}-[0-9]{2}-[0-9]{2}:[0-9]{1,5}$')
    or (kind = 'habito' and id ~ '^habito:[A-Za-z0-9_-]{1,64}:[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    or (kind = 'teste' and id ~ '^teste:[0-9a-f-]{36}:[0-9]{1,20}$' and subscription_id is not null)
  ),
  constraint reminders_status_failure check ((status = 'falhou') = (failure is not null))
);
create index reminders_due on public.reminders (fire_at) where status = 'pendente';
create index reminders_user_status on public.reminders (user_id, status);
create index reminders_subscription on public.reminders (subscription_id)
  where subscription_id is not null;

-- Contadores do limite de taxa destas funções (independentes dos do perfil social).
create table public.push_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (user_id, action, window_start)
);

-- ── RLS: o cliente só LÊ as próprias linhas, e só as colunas necessárias. Escrita = funções. ──
alter table public.push_subscriptions enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.reminders enable row level security;
alter table public.push_rate_limits enable row level security;

create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy notification_prefs_select_own on public.notification_prefs
  for select to authenticated using (user_id = (select auth.uid()));
create policy reminders_select_own on public.reminders
  for select to authenticated using (user_id = (select auth.uid()));
-- push_rate_limits: sem política (ninguém lê nem escreve pelo app).

-- O Supabase dá privilégios padrão em tabelas novas: tudo revogado, e só a leitura volta.
revoke all on public.push_subscriptions from public, anon, authenticated;
revoke all on public.notification_prefs from public, anon, authenticated;
revoke all on public.reminders from public, anon, authenticated;
revoke all on public.push_rate_limits from public, anon, authenticated;
-- Do dispositivo, o app vê o rótulo e as datas (o endereço e as chaves não voltam ao cliente).
grant select (id, label, created_at, last_seen_at, last_success_at)
  on public.push_subscriptions to authenticated;
grant select on public.notification_prefs to authenticated;
-- Dos lembretes, só o que serve para mostrar “N lembretes agendados” (nunca o título).
grant select (id, kind, fire_at, status, sent_at) on public.reminders to authenticated;

-- ── Auxiliares internas (sem EXECUTE para o cliente) ──────────────────────────────────────────

-- Limite de taxa: conta uma chamada de `action` na janela atual e diz se ainda cabe.
create function public.push_rate_hit(p_action text, p_bucket interval, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  start_at timestamptz := to_timestamp(
    floor(extract(epoch from now()) / extract(epoch from p_bucket)) * extract(epoch from p_bucket)
  );
  used integer;
begin
  insert into public.push_rate_limits as r (user_id, action, window_start, count)
    values (uid, p_action, start_at, 1)
    on conflict (user_id, action, window_start) do update set count = r.count + 1
    returning r.count into used;
  return used <= p_max;
end;
$$;

-- Preferências efetivas (a linha salva ou os padrões).
create function public.push_prefs_de(uid uuid)
returns public.notification_prefs
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p from public.notification_prefs p where p.user_id = uid),
    row(uid, true, true, false, null, null, 'America/Sao_Paulo', '09:00'::time, now())::public.notification_prefs
  );
$$;

-- Se `quando` cai no silêncio de `prefs`, devolve o fim do silêncio (o próximo); senão `null`.
create function public.push_fim_do_silencio(prefs public.notification_prefs, quando timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  local_ts timestamp := quando at time zone prefs.fuso;
  agora time := local_ts::time;
  dentro boolean;
  fim timestamptz;
begin
  if prefs.silencio_inicio is null then
    return null;
  end if;
  if prefs.silencio_inicio < prefs.silencio_fim then
    dentro := agora >= prefs.silencio_inicio and agora < prefs.silencio_fim;
  else
    -- Atravessa a meia-noite (ex.: 22:00 → 07:00).
    dentro := agora >= prefs.silencio_inicio or agora < prefs.silencio_fim;
  end if;
  if not dentro then
    return null;
  end if;
  fim := (local_ts::date + prefs.silencio_fim) at time zone prefs.fuso;
  if fim <= quando then
    fim := ((local_ts::date + 1) + prefs.silencio_fim) at time zone prefs.fuso;
  end if;
  return fim;
end;
$$;

revoke execute on function public.push_rate_hit(text, interval, integer) from public, anon, authenticated;
revoke execute on function public.push_prefs_de(uuid) from public, anon, authenticated;
revoke execute on function public.push_fim_do_silencio(public.notification_prefs, timestamptz)
  from public, anon, authenticated;
