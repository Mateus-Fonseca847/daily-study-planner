-- =============================================================================================
-- Notificações e convites (Prompt 20) — 1/3: tabelas, RLS, auxiliares e gatilhos.
--
-- Só ACRESCENTA: três tabelas novas e gatilhos NOVOS em `friend_requests` e `friendships` (os
-- gatilhos só inserem ou apagam linhas de `notifications`; não mudam a linha original nem as
-- funções `social_*`). Não altera `user_data`, `delete_my_account()`, políticas, buckets nem os
-- objetos dos lembretes push (Prompt 19).
-- Pré-requisito: as migrações dos Prompts 15 e 16 (perfis, amizades, `social_rate_hit`).
-- Reversão: supabase/rollback/20261211000001_inbox_tables.down.sql (depois das 3 e 2).
--
-- Dados de outras pessoas: as notificações guardam só IDS (quem, qual pedido, qual convite); o @ e
-- o nome são lidos na hora, do perfil atual, e só se as duas pessoas ainda se alcançam. O
-- instantâneo do convite é o que quem convidou escreveu (título, data, hora, duração, tipo,
-- descrição) e só as duas partes o leem, pelas funções da migração 2.
-- =============================================================================================

-- ── Validação do instantâneo de um convite ────────────────────────────────────────────────────
-- {titulo: 1–80, data: 'aaaa-mm-dd', hora?: 'HH:MM'|null, duracao_min?: 5–1440|null (só com
--  hora), tipo: 'tarefa'|'especial' (Prova não), descricao?: ≤ 500|null, de_serie?: boolean}
-- Nenhuma outra chave. Também usada no CHECK da tabela.
create function public.convite_instantaneo_valido(j jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  d date;
begin
  if j is null or jsonb_typeof(j) <> 'object' then
    return false;
  end if;
  if exists (
    select 1 from jsonb_object_keys(j) as k
    where k not in ('titulo', 'data', 'hora', 'duracao_min', 'tipo', 'descricao', 'de_serie')
  ) then
    return false;
  end if;
  if jsonb_typeof(j -> 'titulo') is distinct from 'string'
     or char_length(btrim(j ->> 'titulo')) not between 1 and 80 then
    return false;
  end if;
  if jsonb_typeof(j -> 'data') is distinct from 'string'
     or (j ->> 'data') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return false;
  end if;
  begin
    d := (j ->> 'data')::date;
  exception when others then
    return false;
  end;
  if to_char(d, 'YYYY-MM-DD') <> j ->> 'data' then
    return false;
  end if;
  if coalesce(jsonb_typeof(j -> 'hora'), 'null') not in ('null', 'string')
     or (jsonb_typeof(j -> 'hora') = 'string' and (j ->> 'hora') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
    return false;
  end if;
  if coalesce(jsonb_typeof(j -> 'duracao_min'), 'null') not in ('null', 'number') then
    return false;
  end if;
  if jsonb_typeof(j -> 'duracao_min') = 'number' then
    if (j ->> 'duracao_min') !~ '^[0-9]{1,4}$'
       or (j ->> 'duracao_min')::integer not between 5 and 1440
       or jsonb_typeof(j -> 'hora') is distinct from 'string' then
      return false;
    end if;
  end if;
  if (j ->> 'tipo') is null or (j ->> 'tipo') not in ('tarefa', 'especial')
     or jsonb_typeof(j -> 'tipo') <> 'string' then
    return false;
  end if;
  if coalesce(jsonb_typeof(j -> 'descricao'), 'null') not in ('null', 'string')
     or char_length(coalesce(j ->> 'descricao', '')) > 500 then
    return false;
  end if;
  if coalesce(jsonb_typeof(j -> 'de_serie'), 'boolean') <> 'boolean' then
    return false;
  end if;
  return true;
end;
$$;

-- ── Convites para eventos em conjunto ─────────────────────────────────────────────────────────
-- Estados gravados: 'pendente', 'aceito', 'recusado', 'cancelado', 'expirado'. Quem convidou
-- nunca vê 'recusado': as funções mostram 'pendente' até `expira_em` e depois 'expirado'.
-- Excluir a conta: as FKs viram nulas (anonimiza os resolvidos) e o gatilho abaixo apaga os
-- pendentes. `materializado_em`: o aparelho do convidado confirmou que criou o evento local.
create table public.event_invites (
  id uuid primary key default gen_random_uuid(),
  de_user uuid references auth.users (id) on delete set null,
  para_user uuid references auth.users (id) on delete set null,
  instantaneo jsonb not null
    constraint event_invites_instantaneo check (
      pg_column_size(instantaneo) <= 2048 and public.convite_instantaneo_valido(instantaneo)
    ),
  estado text not null default 'pendente'
    constraint event_invites_estado check (
      estado in ('pendente', 'aceito', 'recusado', 'cancelado', 'expirado')
    ),
  criado_em timestamptz not null default now(),
  respondido_em timestamptz,
  expira_em timestamptz not null,
  materializado_em timestamptz,
  constraint event_invites_not_self check (de_user is null or para_user is null or de_user <> para_user),
  constraint event_invites_respondido check ((estado = 'pendente') = (respondido_em is null)),
  constraint event_invites_expira check (expira_em > criado_em and expira_em <= criado_em + interval '30 days')
);
create index event_invites_de on public.event_invites (de_user, estado, expira_em);
create index event_invites_para on public.event_invites (para_user, estado, expira_em);

-- ── Caixa de entrada ──────────────────────────────────────────────────────────────────────────
-- payload (só ids, no máximo 512 bytes):
--   amizade_pedido {de, pedido} · amizade_aceita {de} · convite_evento {de, convite} ·
--   convite_aceito {de, convite}   (`de` = quem causou a notificação)
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null constraint notifications_tipo check (
    tipo in ('amizade_pedido', 'amizade_aceita', 'convite_evento', 'convite_aceito')
  ),
  payload jsonb not null default '{}'::jsonb constraint notifications_payload check (
    jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 512
  ),
  criada_em timestamptz not null default now(),
  lida_em timestamptz
);
create index notifications_user on public.notifications (user_id, id desc);
create index notifications_unread on public.notifications (user_id) where lida_em is null;
create index notifications_criada on public.notifications (criada_em);
create index notifications_convite on public.notifications ((payload ->> 'convite'))
  where payload ? 'convite';
create index notifications_pedido on public.notifications ((payload ->> 'pedido'))
  where payload ? 'pedido';

-- Quais avisos a pessoa quer na caixa de entrada (e, numa etapa seguinte, por push).
-- `amizades`: pedidos e aceites de amizade. `convites`: “@fulano aceitou”. O convite recebido
-- em si sempre aparece (é a única forma de respondê-lo).
create table public.inbox_prefs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  amizades boolean not null default true,
  convites boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ── RLS ───────────────────────────────────────────────────────────────────────────────────────
-- notifications: a dona LÊ as próprias linhas (escrever, marcar e apagar = funções).
-- event_invites e inbox_prefs: nenhum privilégio de tabela; tudo pelas funções (elas mostram ao
-- remetente 'pendente' no lugar de 'recusado', o que uma política não consegue fazer). As
-- políticas abaixo valem como segunda trava caso um GRANT seja dado por engano.
alter table public.notifications enable row level security;
alter table public.event_invites enable row level security;
alter table public.inbox_prefs enable row level security;

create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy event_invites_select_parties on public.event_invites
  for select to authenticated using (
    para_user = (select auth.uid()) or (de_user = (select auth.uid()) and estado <> 'recusado')
  );
create policy inbox_prefs_select_own on public.inbox_prefs
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.notifications, public.event_invites, public.inbox_prefs
  from public, anon, authenticated;
grant select on public.notifications to authenticated;

-- ── Auxiliares internas (sem EXECUTE para o cliente) ──────────────────────────────────────────

-- As duas pessoas são amigas e se alcançam (perfis ativos, não suspensos, mesma faixa, sem
-- bloqueio). Toda resposta “não encontrado” dos convites nasce daqui.
create function public.inbox_amigos_alcancaveis(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.social_podem_conectar(a, b)
    and exists (
      select 1 from public.friendships f
      where f.user_a = least(a, b) and f.user_b = greatest(a, b)
    );
$$;

-- Estado de um convite como `uid` o vê. Remetente: recusado = pendente (até expirar).
create function public.convite_estado_visivel(inv public.event_invites, uid uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when inv.estado in ('pendente', 'recusado') and inv.expira_em <= now() then 'expirado'
    when inv.estado = 'recusado' and inv.de_user = uid then 'pendente'
    else inv.estado
  end;
$$;

-- A pessoa quer este tipo de aviso? (sem linha salva = sim)
create function public.inbox_quer(uid uuid, categoria text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case categoria when 'amizades' then p.amizades when 'convites' then p.convites end
       from public.inbox_prefs p where p.user_id = uid),
    true
  );
$$;

-- ── Gatilhos (aditivos) ───────────────────────────────────────────────────────────────────────

-- Pedido de amizade NOVO → aviso para quem recebe. Um “reenvio” na carência de uma recusa não
-- insere linha (é um UPDATE nas funções do Prompt 16), então a recusa continua sem efeito visível.
create function public.inbox_on_friend_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'pendente' and public.inbox_quer(new.to_user, 'amizades') then
    insert into public.notifications (user_id, tipo, payload)
      values (new.to_user, 'amizade_pedido',
              jsonb_build_object('de', new.from_user, 'pedido', new.id));
  end if;
  return null;
end;
$$;

create trigger friend_requests_inbox
  after insert on public.friend_requests
  for each row execute function public.inbox_on_friend_request();

-- Pedido apagado (aceito, cancelado, bloqueio, perfil excluído) → o aviso dele some.
create function public.inbox_on_friend_request_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications
    where user_id = old.to_user and tipo = 'amizade_pedido' and payload ->> 'pedido' = old.id::text;
  return null;
end;
$$;

create trigger friend_requests_inbox_gone
  after delete on public.friend_requests
  for each row execute function public.inbox_on_friend_request_gone();

-- Amizade criada → aviso para quem tinha PEDIDO (o pedido ainda existe neste momento: as funções
-- do Prompt 16 inserem a amizade antes de apagar o pedido). Sem pedido, ninguém é avisado.
create function public.inbox_on_friendship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.friend_requests%rowtype;
begin
  select * into req from public.friend_requests q
    where q.status = 'pendente'
      and ((q.from_user = new.user_a and q.to_user = new.user_b)
        or (q.from_user = new.user_b and q.to_user = new.user_a))
    order by q.created_at
    limit 1;
  if found and public.inbox_quer(req.from_user, 'amizades') then
    insert into public.notifications (user_id, tipo, payload)
      values (req.from_user, 'amizade_aceita', jsonb_build_object('de', req.to_user));
  end if;
  return null;
end;
$$;

create trigger friendships_inbox
  after insert on public.friendships
  for each row execute function public.inbox_on_friendship();

-- Conta excluída: a FK anula a parte que saiu. Pendente sem uma das partes não serve a ninguém:
-- é apagado (com o aviso dele). Resolvido fica anônimo para a outra parte.
create function public.convite_on_party_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado = 'pendente' and (new.de_user is null or new.para_user is null) then
    delete from public.notifications where payload ->> 'convite' = new.id::text;
    delete from public.event_invites where id = new.id;
  end if;
  return null;
end;
$$;

create trigger event_invites_party_gone
  after update of de_user, para_user on public.event_invites
  for each row execute function public.convite_on_party_gone();

-- O Supabase dá EXECUTE padrão em funções novas: tudo revogado.
revoke execute on function public.convite_instantaneo_valido(jsonb) from public, anon, authenticated;
revoke execute on function public.inbox_amigos_alcancaveis(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.convite_estado_visivel(public.event_invites, uuid)
  from public, anon, authenticated;
revoke execute on function public.inbox_quer(uuid, text) from public, anon, authenticated;
revoke execute on function public.inbox_on_friend_request() from public, anon, authenticated;
revoke execute on function public.inbox_on_friend_request_gone() from public, anon, authenticated;
revoke execute on function public.inbox_on_friendship() from public, anon, authenticated;
revoke execute on function public.convite_on_party_gone() from public, anon, authenticated;
