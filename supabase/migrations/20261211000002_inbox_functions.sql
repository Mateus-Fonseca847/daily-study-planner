-- =============================================================================================
-- Notificações e convites (Prompt 20) — 2/3: funções do app (a única porta de leitura e escrita).
--
-- Todas: SECURITY DEFINER, `set search_path = ''`, recusam quem não está logado
-- (`social:sem_login`, 42501), só agem em nome de auth.uid(), têm limite de taxa
-- (`social_rate_hit`, do Prompt 15, com ações próprias) e devolvem um CÓDIGO em vez de lançar erro.
--
-- Sem vazamento: não é amigo, bloqueio em qualquer sentido, outra faixa de idade, perfil
-- desativado, suspenso ou inexistente → sempre 'nao_encontrado'. A recusa de um convite nunca é
-- revelada: quem convidou vê 'pendente' até expirar e depois 'expirado' (o mesmo de quem não
-- respondeu). O servidor nunca escreve na agenda de ninguém: aceitar devolve o instantâneo e o
-- aparelho do convidado cria o evento local.
-- EXECUTE só para `authenticated`.
-- Reversão: supabase/rollback/20261211000002_inbox_functions.down.sql.
-- =============================================================================================

-- Limites (iguais em packages/shared/src/invites.ts).
--   20 convites enviados por dia · 20 pendentes enviados ao mesmo tempo ·
--   10 pendentes para a mesma pessoa · validade de 30 dias (ou até o início do evento).

-- Interna: pessoa (id, @, nome) se `uid` ainda a alcança — como amiga, ou só alcançável quando
-- `amiga` é falso (pedido de amizade) —; senão null.
create function public.inbox_pessoa(uid uuid, outro uuid, amiga boolean default true)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when (amiga and public.inbox_amigos_alcancaveis(uid, outro))
                or (not amiga and public.social_podem_conectar(uid, outro)) then (
    select jsonb_build_object('id', p.user_id, 'username', p.username, 'nome', p.display_name)
    from public.profiles p where p.user_id = outro
  ) end;
$$;
revoke execute on function public.inbox_pessoa(uuid, uuid, boolean) from public, anon, authenticated;

-- ── Convites ──────────────────────────────────────────────────────────────────────────────────

-- Convida um amigo. `fuso` (IANA) diz quando “a data do evento passa” (padrão America/Sao_Paulo).
-- Devolve {status, id, expira_em}; status: 'ok', 'invalido' (instantâneo fora das regras ou
-- evento já começado), 'nao_encontrado', 'limite_pendentes' (20), 'limite_pessoa' (10 para a
-- mesma pessoa), 'limite_diario' (20 por dia) ou a situação do próprio perfil.
create function public.convite_enviar(para uuid, instantaneo jsonb, fuso text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  tz text := coalesce(nullif(btrim(fuso), ''), 'America/Sao_Paulo');
  inicio timestamptz;
  expira timestamptz;
  novo uuid;
  snap jsonb;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio);
  end if;
  if para is null or para = uid or char_length(tz) > 64
     or not coalesce(public.convite_instantaneo_valido(instantaneo), false)
     or pg_column_size(instantaneo) > 2048 then
    return jsonb_build_object('status', 'invalido');
  end if;
  begin
    inicio := ((instantaneo ->> 'data')::date
               + coalesce((instantaneo ->> 'hora')::time, time '23:59')) at time zone tz;
  exception when others then
    return jsonb_build_object('status', 'invalido');
  end;
  if inicio <= now() then
    return jsonb_build_object('status', 'invalido');
  end if;
  -- Pendentes como QUEM ENVIOU os vê (inclui recusados ainda não expirados: o limite não revela
  -- a recusa).
  if (select count(*) from public.event_invites i
      where i.de_user = uid and i.estado in ('pendente', 'recusado') and i.expira_em > now()) >= 20 then
    return jsonb_build_object('status', 'limite_pendentes');
  end if;
  if (select count(*) from public.event_invites i
      where i.de_user = uid and i.para_user = para
        and i.estado in ('pendente', 'recusado') and i.expira_em > now()) >= 10 then
    return jsonb_build_object('status', 'limite_pessoa');
  end if;
  if not public.social_rate_hit('convite:dia', interval '1 day', 20) then
    return jsonb_build_object('status', 'limite_diario');
  end if;
  if not public.inbox_amigos_alcancaveis(uid, para) then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;

  expira := least(now() + interval '30 days', inicio);
  -- Guarda só as chaves conhecidas, com o título e a descrição sem espaços nas pontas.
  snap := jsonb_strip_nulls(jsonb_build_object(
    'titulo', btrim(instantaneo ->> 'titulo'),
    'data', instantaneo ->> 'data',
    'hora', instantaneo -> 'hora',
    'duracao_min', instantaneo -> 'duracao_min',
    'tipo', instantaneo ->> 'tipo',
    'descricao', nullif(btrim(coalesce(instantaneo ->> 'descricao', '')), ''),
    'de_serie', case when (instantaneo ->> 'de_serie')::boolean then true end
  ));
  insert into public.event_invites (de_user, para_user, instantaneo, expira_em)
    values (uid, para, snap, expira)
    returning id into novo;
  insert into public.notifications (user_id, tipo, payload)
    values (para, 'convite_evento', jsonb_build_object('de', uid, 'convite', novo));
  return jsonb_build_object('status', 'ok', 'id', novo, 'expira_em', expira);
end;
$$;

-- Cancela um convite ENVIADO enquanto ele parece pendente para quem enviou (inclui o recusado
-- não revelado). O aviso some da caixa de entrada do convidado. 'ok', 'nao_encontrado' ou 'limite'.
create function public.convite_cancelar(convite uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  inv public.event_invites%rowtype;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('convite_cancelar:h', interval '1 hour', 120) then
    return 'limite';
  end if;
  select * into inv from public.event_invites i
    where i.id = convite and i.de_user = uid
    for update;
  if not found or public.convite_estado_visivel(inv, uid) <> 'pendente' then
    return 'nao_encontrado';
  end if;
  update public.event_invites
    set estado = 'cancelado', respondido_em = coalesce(respondido_em, now())
    where id = inv.id;
  delete from public.notifications
    where tipo = 'convite_evento' and payload ->> 'convite' = inv.id::text;
  return 'ok';
end;
$$;

-- Aceita ou recusa um convite RECEBIDO (uma vez só). Devolve {status, ...}:
--   aceitar → {status: 'ok', convite: {id, de: {id, username, nome}, instantaneo}}
--   recusar → {status: 'ok'} (o aviso some; quem convidou não é avisado)
-- 'nao_encontrado' (não existe, não é para você, já respondido, cancelado, expirado ou a pessoa
-- não é mais alcançável), 'limite' ou a situação do próprio perfil.
create function public.convite_responder(convite uuid, aceitar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  inv public.event_invites%rowtype;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('convite_responder:h', interval '1 hour', 120) then
    return jsonb_build_object('status', 'limite');
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio);
  end if;
  select * into inv from public.event_invites i
    where i.id = convite and i.para_user = uid and i.estado = 'pendente' and i.expira_em > now()
    for update;
  if not found or not public.inbox_amigos_alcancaveis(uid, inv.de_user) then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;

  if coalesce(aceitar, false) then
    update public.event_invites set estado = 'aceito', respondido_em = now() where id = inv.id;
    update public.notifications set lida_em = coalesce(lida_em, now())
      where user_id = uid and tipo = 'convite_evento' and payload ->> 'convite' = inv.id::text;
    if public.inbox_quer(inv.de_user, 'convites') then
      insert into public.notifications (user_id, tipo, payload)
        values (inv.de_user, 'convite_aceito', jsonb_build_object('de', uid, 'convite', inv.id));
    end if;
    return jsonb_build_object('status', 'ok', 'convite', jsonb_build_object(
      'id', inv.id,
      'de', public.inbox_pessoa(uid, inv.de_user),
      'instantaneo', inv.instantaneo
    ));
  end if;

  update public.event_invites set estado = 'recusado', respondido_em = now() where id = inv.id;
  delete from public.notifications
    where user_id = uid and tipo = 'convite_evento' and payload ->> 'convite' = inv.id::text;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- Convites dos últimos 90 dias. {status, enviados, recebidos}.
-- enviados: [{id, para: pessoa|null, instantaneo, estado (visível), criado_em, expira_em}]
--   (sem os cancelados; `para` é null se a pessoa não é mais alcançável)
-- recebidos: [{id, de: pessoa, instantaneo, estado ('pendente'|'aceito'), criado_em, expira_em}]
--   (só de quem ainda é alcançável; recusados, cancelados e expirados não aparecem)
create function public.convites_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  enviados jsonb;
  recebidos jsonb;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('convites_listar:h', interval '1 hour', 240) then
    return jsonb_build_object('status', 'limite', 'enviados', '[]'::jsonb, 'recebidos', '[]'::jsonb);
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio, 'enviados', '[]'::jsonb, 'recebidos', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'para', public.inbox_pessoa(uid, i.para_user), 'instantaneo', i.instantaneo,
      'estado', public.convite_estado_visivel(i, uid), 'criado_em', i.criado_em,
      'expira_em', i.expira_em
    ) order by i.criado_em desc), '[]'::jsonb)
    into enviados
  from public.event_invites i
  where i.de_user = uid and i.estado <> 'cancelado' and i.criado_em > now() - interval '90 days';

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'de', public.inbox_pessoa(uid, i.de_user), 'instantaneo', i.instantaneo,
      'estado', i.estado, 'criado_em', i.criado_em, 'expira_em', i.expira_em
    ) order by i.criado_em desc), '[]'::jsonb)
    into recebidos
  from public.event_invites i
  where i.para_user = uid and i.criado_em > now() - interval '90 days'
    and ((i.estado = 'pendente' and i.expira_em > now()) or i.estado = 'aceito')
    and public.inbox_amigos_alcancaveis(uid, i.de_user);

  return jsonb_build_object('status', 'ok', 'enviados', enviados, 'recebidos', recebidos);
end;
$$;

-- Aceites que o aparelho ainda não confirmou ter virado evento local (recuperação ao reabrir).
-- {status, itens: [{id, de: pessoa|null, instantaneo}]}.
create function public.convites_aceitos_pendentes_de_materializar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  itens jsonb;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('convites_materializar:h', interval '1 hour', 240) then
    return jsonb_build_object('status', 'limite', 'itens', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'de', public.inbox_pessoa(uid, i.de_user), 'instantaneo', i.instantaneo
    ) order by i.respondido_em), '[]'::jsonb)
    into itens
  from public.event_invites i
  where i.para_user = uid and i.estado = 'aceito' and i.materializado_em is null;
  return jsonb_build_object('status', 'ok', 'itens', itens);
end;
$$;

-- O aparelho confirma que os eventos destes convites ACEITOS já existem na agenda local
-- (até 50 por chamada; ids de outros ou repetidos são ignorados). 'ok', 'invalido' ou 'limite'.
create function public.convites_confirmar_materializados(convites uuid[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if convites is null or cardinality(convites) > 50 then
    return 'invalido';
  end if;
  if not public.social_rate_hit('convites_confirmar:h', interval '1 hour', 240) then
    return 'limite';
  end if;
  update public.event_invites set materializado_em = now()
    where id = any (convites) and para_user = uid and estado = 'aceito' and materializado_em is null;
  return 'ok';
end;
$$;

-- ── Caixa de entrada ──────────────────────────────────────────────────────────────────────────

-- Uma notificação como o app a mostra, ou null se a outra pessoa não é mais alcançável (some da
-- lista e da contagem). Interna.
create function public.inbox_item(uid uuid, n public.notifications)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  pessoa jsonb := public.inbox_pessoa(uid, (n.payload ->> 'de')::uuid, n.tipo <> 'amizade_pedido');
  inv public.event_invites%rowtype;
  extra jsonb := '{}'::jsonb;
begin
  if pessoa is null then
    return null;
  end if;
  if n.tipo = 'amizade_pedido' then
    extra := jsonb_build_object('pedido', jsonb_build_object(
      'id', (n.payload ->> 'pedido')::bigint,
      'pendente', exists (
        select 1 from public.friend_requests q
        where q.id = (n.payload ->> 'pedido')::bigint and q.to_user = uid and q.status = 'pendente'
      )
    ));
  elsif n.tipo in ('convite_evento', 'convite_aceito') then
    select * into inv from public.event_invites i where i.id = (n.payload ->> 'convite')::uuid;
    if not found then
      return null;
    end if;
    extra := jsonb_build_object('convite', jsonb_build_object(
      'id', inv.id, 'estado', public.convite_estado_visivel(inv, uid),
      'instantaneo', inv.instantaneo
    ));
  end if;
  return jsonb_build_object(
    'id', n.id, 'tipo', n.tipo, 'criada_em', n.criada_em, 'lida', n.lida_em is not null,
    'pessoa', pessoa
  ) || extra;
end;
$$;
revoke execute on function public.inbox_item(uuid, public.notifications) from public, anon, authenticated;

-- Lista paginada (mais novas primeiro). `antes`: id da última da página anterior (null = início);
-- `limite`: 1 a 50 (padrão 30). {status, itens, mais}.
create function public.notificacoes_listar(antes bigint default null, limite integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  lim integer := least(greatest(coalesce(limite, 30), 1), 50);
  itens jsonb;
  ultimo bigint;
  mais boolean;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('notif_listar:h', interval '1 hour', 300) then
    return jsonb_build_object('status', 'limite', 'itens', '[]'::jsonb, 'mais', false);
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio, 'itens', '[]'::jsonb, 'mais', false);
  end if;
  with pagina as (
    select n.id, public.inbox_item(uid, n) as item
    from public.notifications n
    where n.user_id = uid and (antes is null or n.id < antes)
      and n.criada_em > now() - interval '90 days'
    order by n.id desc
    limit lim * 2
  ), visiveis as (
    select p.id, p.item from pagina p where p.item is not null order by p.id desc limit lim
  )
  select
    coalesce((select jsonb_agg(v.item order by v.id desc) from visiveis v), '[]'::jsonb),
    -- Página cheia: continua depois da última mostrada; senão, depois da última LIDA do banco
    -- (as invisíveis puladas não voltam).
    case when (select count(*) from visiveis) = lim then (select min(v.id) from visiveis v)
         else (select min(p.id) from pagina p) end
    into itens, ultimo;
  mais := ultimo is not null and exists (
    select 1 from public.notifications n
    where n.user_id = uid and n.id < ultimo and n.criada_em > now() - interval '90 days'
  );
  return jsonb_build_object('status', 'ok', 'itens', itens, 'mais', mais, 'cursor', ultimo);
end;
$$;

-- Marca como lidas: `ids` = as escolhidas (até 100) ou null = todas. 'ok', 'invalido' ou 'limite'.
create function public.notificacoes_marcar_lidas(ids bigint[] default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if ids is not null and cardinality(ids) > 100 then
    return 'invalido';
  end if;
  if not public.social_rate_hit('notif_escrever:h', interval '1 hour', 300) then
    return 'limite';
  end if;
  update public.notifications set lida_em = now()
    where user_id = uid and lida_em is null and (ids is null or id = any (ids));
  return 'ok';
end;
$$;

-- Apaga uma notificação da própria caixa ('ok' mesmo se já não existia). 'ok' ou 'limite'.
create function public.notificacoes_apagar(notificacao bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('notif_escrever:h', interval '1 hour', 300) then
    return 'limite';
  end if;
  delete from public.notifications where id = notificacao and user_id = uid;
  return 'ok';
end;
$$;

-- Só o número de não lidas visíveis (para o distintivo). {status, total}. 240 por hora.
create function public.notificacoes_contar_nao_lidas()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  total integer;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('notif_contar:h', interval '1 hour', 240) then
    return jsonb_build_object('status', 'limite', 'total', 0);
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio, 'total', 0);
  end if;
  select count(*)::integer into total
  from public.notifications n
  where n.user_id = uid and n.lida_em is null and n.criada_em > now() - interval '90 days'
    and public.inbox_item(uid, n) is not null;
  return jsonb_build_object('status', 'ok', 'total', total);
end;
$$;

-- Preferências da caixa de entrada. {status, amizades, convites}.
create function public.notificacoes_prefs_ler()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'amizades', public.inbox_quer(uid, 'amizades'),
    'convites', public.inbox_quer(uid, 'convites')
  );
end;
$$;

-- Salva as preferências (null mantém o valor atual). 'ok' ou 'limite'.
create function public.notificacoes_prefs_salvar(
  quer_amizades boolean default null,
  quer_convites boolean default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('notif_prefs:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  insert into public.inbox_prefs as p (user_id, amizades, convites)
    values (uid, coalesce(quer_amizades, true), coalesce(quer_convites, true))
    on conflict (user_id) do update set
      amizades = coalesce(quer_amizades, p.amizades),
      convites = coalesce(quer_convites, p.convites),
      updated_at = now();
  return 'ok';
end;
$$;

-- Só quem está logado executa.
revoke execute on function public.convite_enviar(uuid, jsonb, text) from public, anon;
revoke execute on function public.convite_cancelar(uuid) from public, anon;
revoke execute on function public.convite_responder(uuid, boolean) from public, anon;
revoke execute on function public.convites_listar() from public, anon;
revoke execute on function public.convites_aceitos_pendentes_de_materializar() from public, anon;
revoke execute on function public.convites_confirmar_materializados(uuid[]) from public, anon;
revoke execute on function public.notificacoes_listar(bigint, integer) from public, anon;
revoke execute on function public.notificacoes_marcar_lidas(bigint[]) from public, anon;
revoke execute on function public.notificacoes_apagar(bigint) from public, anon;
revoke execute on function public.notificacoes_contar_nao_lidas() from public, anon;
revoke execute on function public.notificacoes_prefs_ler() from public, anon;
revoke execute on function public.notificacoes_prefs_salvar(boolean, boolean) from public, anon;

grant execute on function public.convite_enviar(uuid, jsonb, text) to authenticated;
grant execute on function public.convite_cancelar(uuid) to authenticated;
grant execute on function public.convite_responder(uuid, boolean) to authenticated;
grant execute on function public.convites_listar() to authenticated;
grant execute on function public.convites_aceitos_pendentes_de_materializar() to authenticated;
grant execute on function public.convites_confirmar_materializados(uuid[]) to authenticated;
grant execute on function public.notificacoes_listar(bigint, integer) to authenticated;
grant execute on function public.notificacoes_marcar_lidas(bigint[]) to authenticated;
grant execute on function public.notificacoes_apagar(bigint) to authenticated;
grant execute on function public.notificacoes_contar_nao_lidas() to authenticated;
grant execute on function public.notificacoes_prefs_ler() to authenticated;
grant execute on function public.notificacoes_prefs_salvar(boolean, boolean) to authenticated;
