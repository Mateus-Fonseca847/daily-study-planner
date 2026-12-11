-- =============================================================================================
-- Lembretes push (Prompt 19) — 2/3: funções do app (a única porta de escrita).
--
-- Todas: SECURITY DEFINER, `set search_path = ''`, recusam quem não está logado
-- (`push:sem_login`, 42501), só agem em nome de auth.uid(), têm limite de taxa e devolvem um
-- CÓDIGO em vez de lançar erro. EXECUTE só para `authenticated`.
-- Reversão: supabase/rollback/20261207000002_push_functions.down.sql.
-- =============================================================================================

-- Tetos dos lembretes: 300 pendentes por publicação (geração) e 600 no total (as gerações
-- antigas ficam até a última chamada da publicação nova apagá-las), 100 itens por chamada e
-- horizonte de 30 dias.

-- ── Dispositivos ──────────────────────────────────────────────────────────────────────────────

-- Registra (ou renova) a assinatura Web Push deste navegador. Devolve {status, id}; status:
-- 'ok', 'invalido', 'limite' (taxa) ou 'limite_dispositivos' (10 por conta).
create function public.push_registrar_dispositivo(
  p_endpoint text, p_p256dh text, p_auth text, p_rotulo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  existente public.push_subscriptions%rowtype;
  novo uuid;
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('dispositivo:min', interval '1 minute', 10)
     or not public.push_rate_hit('dispositivo:dia', interval '1 day', 100) then
    return jsonb_build_object('status', 'limite');
  end if;
  if p_endpoint is null or p_p256dh is null or p_auth is null or p_rotulo is null
     or char_length(p_endpoint) not between 20 and 1000
     or p_endpoint !~ '^https://[^[:space:]]+$'
     or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}={0,2}$'
     or p_auth !~ '^[A-Za-z0-9_-]{16,30}={0,2}$'
     or char_length(btrim(p_rotulo)) not between 1 and 60 then
    return jsonb_build_object('status', 'invalido');
  end if;

  select * into existente from public.push_subscriptions s where s.endpoint = p_endpoint for update;
  if found and existente.user_id = uid then
    update public.push_subscriptions
      set p256dh = p_p256dh, auth = p_auth, label = btrim(p_rotulo), last_seen_at = now()
      where id = existente.id;
    return jsonb_build_object('status', 'ok', 'id', existente.id);
  end if;
  if found then
    -- O navegador mudou de conta: a assinatura antiga deixa de ser da outra pessoa.
    delete from public.push_subscriptions where id = existente.id;
  end if;
  if (select count(*) from public.push_subscriptions s where s.user_id = uid) >= 10 then
    return jsonb_build_object('status', 'limite_dispositivos');
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label)
    values (uid, p_endpoint, p_p256dh, p_auth, btrim(p_rotulo))
    returning id into novo;
  insert into public.notification_prefs (user_id) values (uid) on conflict (user_id) do nothing;
  return jsonb_build_object('status', 'ok', 'id', novo);
end;
$$;

-- Remove um dispositivo da própria conta ('ok' mesmo se já não existia: idempotente). Sem
-- nenhum dispositivo, os lembretes publicados não servem mais: são apagados.
create function public.push_remover_dispositivo(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('remover:min', interval '1 minute', 20) then
    return 'limite';
  end if;
  delete from public.push_subscriptions where id = p_id and user_id = uid;
  if not exists (select 1 from public.push_subscriptions s where s.user_id = uid) then
    delete from public.reminders where user_id = uid;
  end if;
  return 'ok';
end;
$$;

-- ── Lembretes ─────────────────────────────────────────────────────────────────────────────────

-- Internas: os itens de um lote como linhas (o título só fica se a pessoa quiser mostrá-lo) e
-- só os que serão gravados (dentro do horizonte e de categoria ligada).
create function public.push_lote_itens(itens jsonb, mostrar_titulo boolean)
returns table (id text, kind text, fire_at timestamptz, title text, detail text, url text)
language sql
stable
set search_path = ''
as $$
  select i->>'id', i->>'tipo', (i->>'quando')::timestamptz,
    case when mostrar_titulo then nullif(btrim(i->>'titulo'), '') end,
    btrim(i->>'detalhe'), i->>'url'
  from jsonb_array_elements(itens) as i;
$$;

create function public.push_lote_validos(itens jsonb, prefs public.notification_prefs)
returns table (id text, kind text, fire_at timestamptz, title text, detail text, url text)
language sql
stable
set search_path = ''
as $$
  select l.* from public.push_lote_itens(itens, prefs.mostrar_titulo) l
  where l.fire_at > now() and l.fire_at <= now() + interval '30 days'
    and ((l.kind = 'tarefa' and prefs.tarefas) or (l.kind = 'habito' and prefs.habitos));
$$;

revoke execute on function public.push_lote_itens(jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.push_lote_validos(jsonb, public.notification_prefs)
  from public, anon, authenticated;

-- Publica os próximos disparos calculados pelo app. Idempotente (ids determinísticos).
-- lote = {
--   geracao: uuid,          -- a mesma em todas as chamadas de uma publicação completa
--   final: boolean,         -- última chamada: apaga os pendentes de outras gerações
--   itens: [{id, tipo: 'tarefa'|'habito', quando: timestamptz, titulo?, detalhe, url}]  (≤ 100)
-- }
-- Ignora (sem erro) o que já passou, o que está além de 30 dias e as categorias desligadas.
-- Um lembrete já enviado só volta a ficar pendente se a hora mudou (tarefa remarcada).
-- Devolve {status, gravados, ignorados, removidos}; status: 'ok', 'invalido', 'limite' ou
-- 'sem_dispositivo' (nada é guardado sem um dispositivo para receber).
create function public.lembretes_sincronizar(lote jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  prefs public.notification_prefs;
  geracao uuid;
  ultimo boolean;
  itens jsonb;
  validos integer;
  total integer;
  gravados integer := 0;
  removidos integer := 0;
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('sincronizar:min', interval '1 minute', 60)
     or not public.push_rate_hit('sincronizar:dia', interval '1 day', 3000) then
    return jsonb_build_object('status', 'limite');
  end if;
  if not exists (select 1 from public.push_subscriptions s where s.user_id = uid) then
    return jsonb_build_object('status', 'sem_dispositivo');
  end if;
  if coalesce(jsonb_typeof(lote), '') <> 'object'
     or coalesce(jsonb_typeof(lote->'itens'), '') <> 'array'
     or jsonb_array_length(lote->'itens') > 100
     or coalesce(jsonb_typeof(lote->'final'), 'boolean') <> 'boolean'
     or coalesce(lote->>'geracao', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('status', 'invalido');
  end if;
  geracao := (lote->>'geracao')::uuid;
  ultimo := coalesce((lote->>'final')::boolean, false);
  itens := lote->'itens';
  prefs := public.push_prefs_de(uid);

  begin
    -- Formato ruim (data ilegível, tipo errado, id repetido) → 'invalido', nada desta chamada.
    if exists (
      select 1 from public.push_lote_itens(itens, prefs.mostrar_titulo) l
      where l.id is null or l.kind is null or l.kind not in ('tarefa', 'habito')
        or l.fire_at is null or l.detail is null or l.url is null
    ) or (select count(distinct l.id) from public.push_lote_itens(itens, false) l)
         <> jsonb_array_length(itens) then
      return jsonb_build_object('status', 'invalido');
    end if;
    -- Fora do horizonte (já passou ou além de 30 dias) ou de categoria desligada: ignorados.
    validos := (select count(*) from public.push_lote_validos(itens, prefs) l);

    -- Tetos: 300 pendentes por publicação e 600 no total.
    total := (
      select count(*) from public.reminders r
      where r.user_id = uid and r.status = 'pendente' and r.generation = geracao
        and r.id not in (select l.id from public.push_lote_validos(itens, prefs) l)
    );
    if total + validos > 300 then
      return jsonb_build_object('status', 'limite');
    end if;
    total := (
      select count(*) from public.reminders r
      where r.user_id = uid and r.status = 'pendente'
        and r.id not in (select l.id from public.push_lote_validos(itens, prefs) l)
    );
    if total + validos > 600 then
      return jsonb_build_object('status', 'limite');
    end if;

    insert into public.reminders as r (user_id, id, kind, fire_at, title, detail, url, generation)
      select uid, l.id, l.kind, l.fire_at, l.title, l.detail, l.url, geracao
      from public.push_lote_validos(itens, prefs) l
      on conflict (user_id, id) do update set
        kind = excluded.kind,
        title = excluded.title,
        detail = excluded.detail,
        url = excluded.url,
        generation = excluded.generation,
        status = case when r.fire_at <> excluded.fire_at then 'pendente' else r.status end,
        failure = case when r.fire_at <> excluded.fire_at then null else r.failure end,
        sent_at = case when r.fire_at <> excluded.fire_at then null else r.sent_at end,
        fire_at = excluded.fire_at,
        updated_at = now();
    get diagnostics gravados = row_count;
  exception
    when check_violation or not_null_violation or invalid_datetime_format
      or datetime_field_overflow or invalid_text_representation
      or string_data_right_truncation or invalid_parameter_value then
      return jsonb_build_object('status', 'invalido');
  end;

  if ultimo then
    delete from public.reminders r
      where r.user_id = uid and r.status = 'pendente' and r.kind <> 'teste'
        and r.generation is distinct from geracao;
    get diagnostics removidos = row_count;
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'gravados', gravados,
    'ignorados', jsonb_array_length(itens) - validos,
    'removidos', removidos
  );
end;
$$;

-- Apaga todos os lembretes da conta (desativar as notificações, sair da conta).
create function public.lembretes_limpar_todos()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('limpar:min', interval '1 minute', 20) then
    return 'limite';
  end if;
  delete from public.reminders where user_id = uid;
  return 'ok';
end;
$$;

-- Agenda uma notificação de teste para um dispositivo da própria conta (chega em até 1 minuto,
-- na próxima rodada do cron). 'ok', 'nao_encontrado' ou 'limite' (3 por minuto, 20 por dia).
create function public.push_agendar_teste(p_dispositivo uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('teste:min', interval '1 minute', 3)
     or not public.push_rate_hit('teste:dia', interval '1 day', 20) then
    return 'limite';
  end if;
  if not exists (
    select 1 from public.push_subscriptions s where s.id = p_dispositivo and s.user_id = uid
  ) then
    return 'nao_encontrado';
  end if;
  insert into public.reminders (user_id, id, kind, fire_at, title, detail, url, subscription_id)
    values (
      uid,
      'teste:' || p_dispositivo::text || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint::text,
      'teste', now(), 'Notificação de teste',
      'Tudo certo: os lembretes chegam neste dispositivo.',
      '/preferencias?secao=notificacoes', p_dispositivo
    )
    on conflict (user_id, id) do nothing;
  return 'ok';
end;
$$;

-- ── Preferências ──────────────────────────────────────────────────────────────────────────────

-- Salva as preferências (campos ausentes mantêm o valor atual). p = {tarefas, habitos,
-- mostrar_titulo, silencio_inicio 'HH:MM'|null, silencio_fim 'HH:MM'|null, fuso, hora_dia_inteiro}.
-- Desligar uma categoria apaga os pendentes dela; esconder o título apaga os títulos guardados.
-- 'ok', 'invalido' ou 'limite'.
create function public.prefs_salvar(p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  atual public.notification_prefs;
  hora constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if uid is null then
    raise exception 'push:sem_login' using errcode = '42501';
  end if;
  if not public.push_rate_hit('prefs:min', interval '1 minute', 30)
     or not public.push_rate_hit('prefs:dia', interval '1 day', 500) then
    return 'limite';
  end if;
  if coalesce(jsonb_typeof(p), '') <> 'object' then
    return 'invalido';
  end if;
  atual := public.push_prefs_de(uid);

  if (p ? 'tarefas' and jsonb_typeof(p->'tarefas') <> 'boolean')
     or (p ? 'habitos' and jsonb_typeof(p->'habitos') <> 'boolean')
     or (p ? 'mostrar_titulo' and jsonb_typeof(p->'mostrar_titulo') <> 'boolean')
     or (p ? 'silencio_inicio' and jsonb_typeof(p->'silencio_inicio') <> 'null'
         and coalesce(p->>'silencio_inicio', '') !~ hora)
     or (p ? 'silencio_fim' and jsonb_typeof(p->'silencio_fim') <> 'null'
         and coalesce(p->>'silencio_fim', '') !~ hora)
     or (p ? 'hora_dia_inteiro' and coalesce(p->>'hora_dia_inteiro', '') !~ hora)
     or (p ? 'fuso' and not exists (
           select 1 from pg_catalog.pg_timezone_names z where z.name = p->>'fuso'
         )) then
    return 'invalido';
  end if;

  if p ? 'tarefas' then atual.tarefas := (p->>'tarefas')::boolean; end if;
  if p ? 'habitos' then atual.habitos := (p->>'habitos')::boolean; end if;
  if p ? 'mostrar_titulo' then atual.mostrar_titulo := (p->>'mostrar_titulo')::boolean; end if;
  if p ? 'silencio_inicio' then atual.silencio_inicio := (p->>'silencio_inicio')::time; end if;
  if p ? 'silencio_fim' then atual.silencio_fim := (p->>'silencio_fim')::time; end if;
  if p ? 'fuso' then atual.fuso := p->>'fuso'; end if;
  if p ? 'hora_dia_inteiro' then atual.hora_dia_inteiro := (p->>'hora_dia_inteiro')::time; end if;
  if (atual.silencio_inicio is null) <> (atual.silencio_fim is null)
     or atual.silencio_inicio = atual.silencio_fim then
    return 'invalido';
  end if;

  insert into public.notification_prefs as n (
    user_id, tarefas, habitos, mostrar_titulo, silencio_inicio, silencio_fim, fuso,
    hora_dia_inteiro, updated_at
  ) values (
    uid, atual.tarefas, atual.habitos, atual.mostrar_titulo, atual.silencio_inicio,
    atual.silencio_fim, atual.fuso, atual.hora_dia_inteiro, now()
  )
  on conflict (user_id) do update set
    tarefas = excluded.tarefas, habitos = excluded.habitos,
    mostrar_titulo = excluded.mostrar_titulo, silencio_inicio = excluded.silencio_inicio,
    silencio_fim = excluded.silencio_fim, fuso = excluded.fuso,
    hora_dia_inteiro = excluded.hora_dia_inteiro, updated_at = now();

  if not atual.tarefas then
    delete from public.reminders where user_id = uid and kind = 'tarefa' and status = 'pendente';
  end if;
  if not atual.habitos then
    delete from public.reminders where user_id = uid and kind = 'habito' and status = 'pendente';
  end if;
  if not atual.mostrar_titulo then
    update public.reminders set title = null
      where user_id = uid and kind <> 'teste' and title is not null;
  end if;
  return 'ok';
end;
$$;

revoke execute on function public.push_registrar_dispositivo(text, text, text, text) from public, anon;
revoke execute on function public.push_remover_dispositivo(uuid) from public, anon;
revoke execute on function public.lembretes_sincronizar(jsonb) from public, anon;
revoke execute on function public.lembretes_limpar_todos() from public, anon;
revoke execute on function public.push_agendar_teste(uuid) from public, anon;
revoke execute on function public.prefs_salvar(jsonb) from public, anon;
grant execute on function public.push_registrar_dispositivo(text, text, text, text) to authenticated;
grant execute on function public.push_remover_dispositivo(uuid) to authenticated;
grant execute on function public.lembretes_sincronizar(jsonb) to authenticated;
grant execute on function public.lembretes_limpar_todos() to authenticated;
grant execute on function public.push_agendar_teste(uuid) to authenticated;
grant execute on function public.prefs_salvar(jsonb) to authenticated;
