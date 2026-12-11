-- =============================================================================================
-- Desafios em grupo (Prompt 22) — 2/3: funções do app (a única porta de leitura e escrita).
--
-- Todas: SECURITY DEFINER, `set search_path = ''`, recusam quem não está logado
-- (`social:sem_login`, 42501), só agem em nome de auth.uid(), têm limite de taxa
-- (`social_rate_hit`, ações próprias) e devolvem um CÓDIGO em vez de lançar erro.
--
-- Sem vazamento: não é amigo de quem criou, outra faixa de idade, bloqueio com qualquer
-- participante, perfil desativado, suspenso ou inexistente → sempre 'nao_encontrado'. Desafio de
-- que a pessoa não participa → 'nao_encontrado' (não revela que existe).
-- Pontuação: calculada aqui a partir dos registros; o cliente nunca envia pontos.
-- EXECUTE só para `authenticated`.
-- Reversão: supabase/rollback/20261212000002_challenges_functions.down.sql.
-- =============================================================================================

-- Limites (iguais em packages/shared/src/challenges.ts):
--   2 a 20 participantes · 7 a 90 dias · 5 desafios ativos por pessoa · 3 criados por semana ·
--   registro de dia passado até 2 dias depois · 1 foto por pessoa por dia em cada desafio ·
--   5 denúncias por dia (a mesma cota do Prompt 16).

-- Interna: pessoa (id, @, nome, foto) se `uid` a alcança (perfis usáveis, mesma faixa, sem
-- bloqueio); senão null. `uid` = ela mesma devolve o próprio perfil.
create function public.desafio_pessoa(uid uuid, outro uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when outro = uid or public.social_podem_conectar(uid, outro) then (
    select jsonb_build_object('id', p.user_id, 'username', p.username, 'nome', p.display_name,
      'tem_foto', p.avatar_path is not null, 'versao_foto', p.avatar_version,
      'amigo', outro <> uid and exists (
        select 1 from public.friendships f
        where f.user_a = least(uid, outro) and f.user_b = greatest(uid, outro)))
    from public.profiles p where p.user_id = outro
  ) end;
$$;

-- Interna: ranking de um desafio (só participantes ativos). Ordem: dias concluídos (desc),
-- maior sequência no desafio (desc), quem chegou antes à marca (último registro que conta, asc),
-- id. Dias contam de `inicio` até `fim` (registros fora do período não existem).
create function public.desafio_ranking_interno(desafio uuid)
returns table (user_id uuid, dias integer, sequencia integer, ultimo timestamptz, posicao integer)
language sql
stable
set search_path = ''
as $$
  with membros as (
    select m.user_id from public.challenge_members m
    where m.challenge_id = desafio and m.estado = 'ativo'
  ),
  ilhas as (
    select k.user_id, k.dia,
      k.dia - (row_number() over (partition by k.user_id order by k.dia))::integer as grupo
    from public.challenge_checkins k
    where k.challenge_id = desafio
  ),
  seqs as (
    select i.user_id, max(n)::integer as sequencia
    from (select user_id, grupo, count(*) as n from ilhas group by user_id, grupo) as i
    group by i.user_id
  ),
  totais as (
    select k.user_id, count(*)::integer as dias, max(k.criado_em) as ultimo
    from public.challenge_checkins k
    where k.challenge_id = desafio
    group by k.user_id
  )
  select m.user_id,
    coalesce(t.dias, 0),
    coalesce(s.sequencia, 0),
    t.ultimo,
    (row_number() over (
      order by coalesce(t.dias, 0) desc, coalesce(s.sequencia, 0) desc, t.ultimo asc nulls last, m.user_id
    ))::integer
  from membros m
  left join totais t on t.user_id = m.user_id
  left join seqs s on s.user_id = m.user_id;
$$;

-- Interna: resumo de um desafio para `uid`.
create function public.desafio_resumo(c public.challenges, uid uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'habito', c.habito,
    'inicio', c.inicio, 'fim', c.fim, 'capa', c.capa,
    'encerrado', c.encerrado_em is not null,
    'sou_criador', c.criador = uid,
    'criador', public.desafio_pessoa(uid, c.criador),
    'meu_habito', (select m.habito from public.challenge_members m
                   where m.challenge_id = c.id and m.user_id = uid),
    'participantes', (select count(*)::integer from public.challenge_members m
                      where m.challenge_id = c.id and m.estado = 'ativo')
  );
$$;

-- Interna: convida `pessoa` (feita pelo criador `uid`). 'ok', 'nao_encontrado' ou 'cheio'.
create function public.desafio_convidar_interno(desafio uuid, uid uuid, pessoa uuid)
returns text
language plpgsql
set search_path = ''
as $$
begin
  if pessoa is null or pessoa = uid or not public.desafio_amigos(uid, pessoa)
     or public.desafio_bloqueio_com_membros(desafio, pessoa) then
    return 'nao_encontrado';
  end if;
  if exists (select 1 from public.challenge_members m
             where m.challenge_id = desafio and m.user_id = pessoa) then
    return 'ok'; -- já convidado ou dentro: idempotente
  end if;
  if (select count(*) from public.challenge_members m where m.challenge_id = desafio) >= 20 then
    return 'cheio';
  end if;
  insert into public.challenge_members (challenge_id, user_id) values (desafio, pessoa);
  return 'ok';
end;
$$;

-- ── Criar, convidar, responder, sair, remover, encerrar ───────────────────────────────────────

-- Cria um desafio e convida os amigos. {status, id, convidados, nao_encontrados}. status: 'ok',
-- 'invalido', 'limite_ativos' (5), 'limite_semana' (3 criados em 7 dias), 'limite' ou a
-- situação do próprio perfil. `inicio` entre hoje e 60 dias à frente.
create function public.desafio_criar(
  nome text,
  descricao text,
  habito text,
  inicio date,
  fim date,
  amigos uuid[] default '{}',
  fuso text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
  hoje date := public.desafio_hoje(fuso);
  novo uuid;
  amigo uuid;
  ok_n integer := 0;
  nf_n integer := 0;
  r text;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio);
  end if;
  if nome is null or char_length(btrim(nome)) not between 1 and 40
     or char_length(coalesce(descricao, '')) > 280
     or habito is null or char_length(btrim(habito)) not between 1 and 60
     or inicio is null or fim is null or fim - inicio + 1 not between 7 and 90
     or inicio < hoje or inicio > hoje + 60
     or coalesce(array_length(amigos, 1), 0) > 19 then
    return jsonb_build_object('status', 'invalido');
  end if;
  if not public.social_rate_hit('desafio_criar:h', interval '1 hour', 20) then
    return jsonb_build_object('status', 'limite');
  end if;
  if public.desafio_ativos_de(uid) >= 5 then
    return jsonb_build_object('status', 'limite_ativos');
  end if;
  if (select count(*) from public.challenges c
      where c.criador = uid and c.criado_em > now() - interval '7 days') >= 3 then
    return jsonb_build_object('status', 'limite_semana');
  end if;

  insert into public.challenges (criador, nome, descricao, habito, inicio, fim)
    values (uid, btrim(nome), nullif(btrim(coalesce(descricao, '')), ''), btrim(habito), inicio, fim)
    returning id into novo;
  insert into public.challenge_members (challenge_id, user_id, estado, habito, entrou_em)
    values (novo, uid, 'ativo', btrim(habito), now());
  foreach amigo in array coalesce(amigos, '{}') loop
    r := public.desafio_convidar_interno(novo, uid, amigo);
    if r = 'ok' then ok_n := ok_n + 1; else nf_n := nf_n + 1; end if;
  end loop;
  return jsonb_build_object('status', 'ok', 'id', novo, 'convidados', ok_n, 'nao_encontrados', nf_n);
end;
$$;

-- Marca (ou desmarca) que o desafio tem capa (`{id}/capa.webp`, enviada antes pelo criador).
-- 'ok', 'nao_encontrado', 'sem_arquivo' ou 'limite'.
create function public.desafio_definir_capa(desafio uuid, tem boolean)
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
  if not public.social_rate_hit('desafio_capa:h', interval '1 hour', 30) then
    return 'limite';
  end if;
  if not exists (select 1 from public.challenges c
                 where c.id = desafio and c.criador = uid and c.encerrado_em is null) then
    return 'nao_encontrado';
  end if;
  if coalesce(tem, false) then
    if not exists (select 1 from storage.objects o
                   where o.bucket_id = 'challenge-media' and o.name = desafio::text || '/capa.webp') then
      return 'sem_arquivo';
    end if;
  else
    perform public.desafio_apagar_objeto(desafio::text || '/capa.webp');
  end if;
  update public.challenges set capa = coalesce(tem, false) where id = desafio;
  return 'ok';
end;
$$;

-- Convida mais um amigo (só quem criou, desafio não encerrado). 'ok', 'nao_encontrado',
-- 'cheio' (20) ou 'limite'.
create function public.desafio_convidar(desafio uuid, pessoa uuid)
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
  if not public.social_rate_hit('desafio_convidar:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  if public.social_estado_proprio(uid) <> 'ok'
     or not exists (select 1 from public.challenges c
                    where c.id = desafio and c.criador = uid and c.encerrado_em is null) then
    return 'nao_encontrado';
  end if;
  return public.desafio_convidar_interno(desafio, uid, pessoa);
end;
$$;

-- Aceita (com o rótulo do hábito vinculado) ou recusa um convite. 'ok', 'nao_encontrado',
-- 'invalido' (rótulo), 'limite_ativos' (5) ou 'limite'. Recusar apaga o convite sem avisar.
create function public.desafio_responder(desafio uuid, aceitar boolean, habito text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c public.challenges%rowtype;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('desafio_responder:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  select * into c from public.challenges x where x.id = desafio;
  if not found or not exists (
    select 1 from public.challenge_members m
    where m.challenge_id = desafio and m.user_id = uid and m.estado = 'convidado'
  ) then
    return 'nao_encontrado';
  end if;
  if not coalesce(aceitar, false) then
    delete from public.challenge_members where challenge_id = desafio and user_id = uid;
    return 'ok';
  end if;
  if c.encerrado_em is not null or c.fim < public.desafio_hoje(null)
     or not public.desafio_amigos(uid, c.criador)
     or public.desafio_bloqueio_com_membros(desafio, uid) then
    return 'nao_encontrado';
  end if;
  if habito is null or char_length(btrim(habito)) not between 1 and 60 then
    return 'invalido';
  end if;
  if public.desafio_ativos_de(uid) >= 5 then
    return 'limite_ativos';
  end if;
  update public.challenge_members
    set estado = 'ativo', habito = btrim(desafio_responder.habito), entrou_em = now()
    where challenge_id = desafio and user_id = uid;
  return 'ok';
end;
$$;

-- Sai de um desafio (quem criou não sai: encerra). Perde a posição; registros e fotos apagados.
-- 'ok', 'nao_encontrado' ou 'limite'.
create function public.desafio_sair(desafio uuid)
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
  if not public.social_rate_hit('desafio_sair:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  delete from public.challenge_members m
    where m.challenge_id = desafio and m.user_id = uid and m.estado = 'ativo'
      and not exists (select 1 from public.challenges c where c.id = desafio and c.criador = uid);
  if not found then
    return 'nao_encontrado';
  end if;
  return 'ok';
end;
$$;

-- Quem criou remove um participante (ou cancela um convite). 'ok', 'nao_encontrado' ou 'limite'.
create function public.desafio_remover(desafio uuid, pessoa uuid)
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
  if not public.social_rate_hit('desafio_remover:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  if pessoa is null or pessoa = uid
     or not exists (select 1 from public.challenges c where c.id = desafio and c.criador = uid) then
    return 'nao_encontrado';
  end if;
  delete from public.challenge_members where challenge_id = desafio and user_id = pessoa;
  if not found then
    return 'nao_encontrado';
  end if;
  return 'ok';
end;
$$;

-- Quem criou encerra o desafio (o ranking fica congelado; convites pendentes somem).
-- 'ok', 'nao_encontrado' ou 'limite'.
create function public.desafio_encerrar(desafio uuid)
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
  if not public.social_rate_hit('desafio_encerrar:h', interval '1 hour', 30) then
    return 'limite';
  end if;
  update public.challenges set encerrado_em = now()
    where id = desafio and criador = uid and encerrado_em is null;
  if not found then
    return 'nao_encontrado';
  end if;
  delete from public.challenge_members where challenge_id = desafio and estado = 'convidado';
  return 'ok';
end;
$$;

-- ── Registros (check-ins) e posts ─────────────────────────────────────────────────────────────

-- Publica (`feito`) ou remove o registro do dia. Idempotente. Janela: dentro do período, até
-- hoje e no máximo 2 dias para trás (no fuso da pessoa). 'ok', 'nao_encontrado',
-- 'fora_da_janela' ou 'limite'.
create function public.desafio_checkin(desafio uuid, dia date, feito boolean, fuso text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c public.challenges%rowtype;
  hoje date := public.desafio_hoje(fuso);
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('desafio_checkin:h', interval '1 hour', 300) then
    return 'limite';
  end if;
  select * into c from public.challenges x where x.id = desafio;
  if not found or not public.desafio_ativo(desafio, uid) then
    return 'nao_encontrado';
  end if;
  if c.encerrado_em is not null or dia is null or dia < c.inicio or dia > c.fim
     or dia > hoje or dia < hoje - 2 then
    return 'fora_da_janela';
  end if;
  if coalesce(feito, false) then
    insert into public.challenge_checkins (challenge_id, user_id, dia)
      values (desafio, uid, dia)
      on conflict do nothing;
  else
    delete from public.challenge_checkins
      where challenge_id = desafio and user_id = uid and challenge_checkins.dia = desafio_checkin.dia;
  end if;
  return 'ok';
end;
$$;

-- Publica o post de um registro seu: legenda (até 200) e/ou foto já enviada em
-- `{desafio}/{uid}/{dia}.webp`. Um por registro; 1 foto por dia em cada desafio (mesmo apagando).
-- {status, id}; status: 'ok', 'nao_encontrado', 'sem_registro', 'ja_publicado', 'sem_arquivo',
-- 'fora_da_janela', 'invalido' ou 'limite'.
create function public.desafio_post_publicar(
  desafio uuid,
  dia date,
  legenda text default null,
  com_foto boolean default false,
  fuso text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hoje date := public.desafio_hoje(fuso);
  texto text := nullif(btrim(coalesce(legenda, '')), '');
  caminho text := desafio::text || '/' || uid::text || '/' || to_char(dia, 'YYYY-MM-DD') || '.webp';
  novo bigint;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if public.social_estado_proprio(uid) <> 'ok' or not public.desafio_ativo(desafio, uid) then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;
  if char_length(coalesce(texto, '')) > 200 or (texto is null and not coalesce(com_foto, false)) then
    return jsonb_build_object('status', 'invalido');
  end if;
  if dia is null or dia > hoje or dia < hoje - 2 then
    return jsonb_build_object('status', 'fora_da_janela');
  end if;
  if not exists (select 1 from public.challenge_checkins k
                 where k.challenge_id = desafio and k.user_id = uid and k.dia = desafio_post_publicar.dia) then
    return jsonb_build_object('status', 'sem_registro');
  end if;
  if exists (select 1 from public.challenge_posts p
             where p.challenge_id = desafio and p.user_id = uid and p.dia = desafio_post_publicar.dia) then
    return jsonb_build_object('status', 'ja_publicado');
  end if;
  if coalesce(com_foto, false) and not exists (
    select 1 from storage.objects o where o.bucket_id = 'challenge-media' and o.name = caminho
  ) then
    return jsonb_build_object('status', 'sem_arquivo');
  end if;
  if not public.social_rate_hit('desafio_post:h', interval '1 hour', 30) then
    return jsonb_build_object('status', 'limite');
  end if;
  if coalesce(com_foto, false)
     and not public.social_rate_hit('desafio_foto:' || desafio::text || ':' || dia::text, interval '1 day', 1) then
    return jsonb_build_object('status', 'limite');
  end if;
  insert into public.challenge_posts (challenge_id, user_id, dia, foto, legenda)
    values (desafio, uid, dia, case when coalesce(com_foto, false) then caminho end, texto)
    returning id into novo;
  return jsonb_build_object('status', 'ok', 'id', novo);
end;
$$;

-- O autor apaga o próprio post (a foto some; o registro fica). 'ok', 'nao_encontrado' ou 'limite'.
create function public.desafio_post_apagar(post bigint)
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
  if not public.social_rate_hit('desafio_post_apagar:h', interval '1 hour', 60) then
    return 'limite';
  end if;
  delete from public.challenge_posts where id = post and user_id = uid;
  if not found then
    return 'nao_encontrado';
  end if;
  return 'ok';
end;
$$;

-- Denuncia um post de outra pessoa do mesmo desafio. Entra na MESMA fila do dono (`reports`, do
-- Prompt 16), com os motivos de lá e a referência do post no detalhe; a mesma cota de 5 por dia.
-- 'ok', 'invalido', 'nao_encontrado' ou 'limite'.
create function public.desafio_post_denunciar(post bigint, motivo text, detalhe text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p public.challenge_posts%rowtype;
  texto text := nullif(btrim(coalesce(detalhe, '')), '');
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if motivo is null
     or motivo not in ('perfil_improprio', 'foto_impropria', 'assedio', 'perfil_falso', 'outro')
     or char_length(coalesce(texto, '')) > 400 then
    return 'invalido';
  end if;
  select * into p from public.challenge_posts x where x.id = post;
  if not found or p.user_id = uid or not public.desafio_ativo(p.challenge_id, uid) then
    return 'nao_encontrado';
  end if;
  if not public.social_rate_hit('denunciar:dia', interval '1 day', 5) then
    return 'limite';
  end if;
  insert into public.reports
    (reporter_id, reported_id, reported_username, reported_display_name, reason, detail)
    select uid, p.user_id, pr.username, pr.display_name, motivo,
      left('Desafio ' || p.challenge_id::text || ', post #' || p.id::text
        || case when p.foto is not null then ' (foto ' || p.foto || ')' else '' end
        || coalesce(': ' || texto, ''), 500)
    from (select 1) as x
    left join public.profiles pr on pr.user_id = p.user_id;
  return 'ok';
end;
$$;

-- ── Leitura ───────────────────────────────────────────────────────────────────────────────────

-- Meus desafios (ativos e encerrados, com o top 3) e os convites recebidos.
-- {status, desafios: [resumo + top3: [{posicao, dias, pessoa}]], convites: [resumo]}.
create function public.desafios_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  proprio text;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('desafios_listar:min', interval '1 minute', 60) then
    return jsonb_build_object('status', 'limite');
  end if;
  proprio := public.social_estado_proprio(uid);
  if proprio <> 'ok' then
    return jsonb_build_object('status', proprio);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'desafios', coalesce((
      select jsonb_agg(public.desafio_resumo(c, uid) || jsonb_build_object('top3', coalesce((
        select jsonb_agg(jsonb_build_object('posicao', r.posicao, 'dias', r.dias,
                 'pessoa', public.desafio_pessoa(uid, r.user_id)) order by r.posicao)
        from public.desafio_ranking_interno(c.id) r where r.posicao <= 3
      ), '[]'::jsonb)) order by (c.encerrado_em is not null), c.fim, c.criado_em)
      from public.challenges c
      join public.challenge_members m on m.challenge_id = c.id
      where m.user_id = uid and m.estado = 'ativo'
    ), '[]'::jsonb),
    'convites', coalesce((
      select jsonb_agg(public.desafio_resumo(c, uid) order by m.convidado_em desc)
      from public.challenges c
      join public.challenge_members m on m.challenge_id = c.id
      where m.user_id = uid and m.estado = 'convidado' and c.encerrado_em is null
        and public.desafio_amigos(uid, c.criador)
        and not public.desafio_bloqueio_com_membros(c.id, uid)
    ), '[]'::jsonb)
  );
end;
$$;

-- Ranking de um desafio (com o resumo e os convites pendentes, que só quem criou vê).
-- {status, desafio, itens: [{posicao, dias, sequencia, eu, pessoa}], convidados: [pessoa]}.
create function public.desafio_ranking(desafio uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c public.challenges%rowtype;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('desafio_ler:min', interval '1 minute', 120) then
    return jsonb_build_object('status', 'limite');
  end if;
  select * into c from public.challenges x where x.id = desafio;
  if not found or not public.desafio_ativo(desafio, uid) then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'desafio', public.desafio_resumo(c, uid),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object('posicao', r.posicao, 'dias', r.dias,
        'sequencia', r.sequencia, 'eu', r.user_id = uid,
        'pessoa', public.desafio_pessoa(uid, r.user_id)) order by r.posicao)
      from public.desafio_ranking_interno(desafio) r
    ), '[]'::jsonb),
    'convidados', case when c.criador = uid then coalesce((
      select jsonb_agg(public.desafio_pessoa(uid, m.user_id))
      from public.challenge_members m
      where m.challenge_id = desafio and m.estado = 'convidado'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- Registros com post, do mais novo ao mais antigo, `limite` por página (1–50) antes do id
-- `antes`. Posts de quem tem bloqueio com quem lê não aparecem.
-- {status, itens: [{id, dia, legenda, foto, criado_em, meu, pessoa}], mais}.
create function public.desafio_feed(desafio uuid, antes bigint default null, limite integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n integer := least(greatest(coalesce(limite, 20), 1), 50);
  itens jsonb;
begin
  if uid is null then
    raise exception 'social:sem_login' using errcode = '42501';
  end if;
  if not public.social_rate_hit('desafio_ler:min', interval '1 minute', 120) then
    return jsonb_build_object('status', 'limite');
  end if;
  if not public.desafio_ativo(desafio, uid) then
    return jsonb_build_object('status', 'nao_encontrado');
  end if;
  select coalesce(jsonb_agg(x.item order by x.id desc), '[]'::jsonb) into itens
  from (
    select p.id, jsonb_build_object('id', p.id, 'dia', p.dia, 'legenda', p.legenda, 'foto', p.foto,
      'criado_em', p.criado_em, 'meu', p.user_id = uid,
      'pessoa', public.desafio_pessoa(uid, p.user_id)) as item
    from public.challenge_posts p
    where p.challenge_id = desafio
      and (antes is null or p.id < antes)
      and public.desafio_ativo(desafio, p.user_id)
      and not exists (
        select 1 from public.blocks k
        where (k.blocker = uid and k.blocked = p.user_id) or (k.blocker = p.user_id and k.blocked = uid)
      )
    order by p.id desc
    limit n + 1
  ) as x;
  return jsonb_build_object(
    'status', 'ok',
    'itens', case when jsonb_array_length(itens) > n then itens - n else itens end,
    'mais', jsonb_array_length(itens) > n
  );
end;
$$;

-- Internas: sem EXECUTE para o cliente.
revoke execute on function public.desafio_pessoa(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.desafio_ranking_interno(uuid) from public, anon, authenticated;
revoke execute on function public.desafio_resumo(public.challenges, uuid) from public, anon, authenticated;
revoke execute on function public.desafio_convidar_interno(uuid, uuid, uuid) from public, anon, authenticated;

-- Do app: só quem está logado.
revoke execute on function public.desafio_criar(text, text, text, date, date, uuid[], text) from public, anon;
revoke execute on function public.desafio_definir_capa(uuid, boolean) from public, anon;
revoke execute on function public.desafio_convidar(uuid, uuid) from public, anon;
revoke execute on function public.desafio_responder(uuid, boolean, text) from public, anon;
revoke execute on function public.desafio_sair(uuid) from public, anon;
revoke execute on function public.desafio_remover(uuid, uuid) from public, anon;
revoke execute on function public.desafio_encerrar(uuid) from public, anon;
revoke execute on function public.desafio_checkin(uuid, date, boolean, text) from public, anon;
revoke execute on function public.desafio_post_publicar(uuid, date, text, boolean, text) from public, anon;
revoke execute on function public.desafio_post_apagar(bigint) from public, anon;
revoke execute on function public.desafio_post_denunciar(bigint, text, text) from public, anon;
revoke execute on function public.desafios_listar() from public, anon;
revoke execute on function public.desafio_ranking(uuid) from public, anon;
revoke execute on function public.desafio_feed(uuid, bigint, integer) from public, anon;

grant execute on function public.desafio_criar(text, text, text, date, date, uuid[], text) to authenticated;
grant execute on function public.desafio_definir_capa(uuid, boolean) to authenticated;
grant execute on function public.desafio_convidar(uuid, uuid) to authenticated;
grant execute on function public.desafio_responder(uuid, boolean, text) to authenticated;
grant execute on function public.desafio_sair(uuid) to authenticated;
grant execute on function public.desafio_remover(uuid, uuid) to authenticated;
grant execute on function public.desafio_encerrar(uuid) to authenticated;
grant execute on function public.desafio_checkin(uuid, date, boolean, text) to authenticated;
grant execute on function public.desafio_post_publicar(uuid, date, text, boolean, text) to authenticated;
grant execute on function public.desafio_post_apagar(bigint) to authenticated;
grant execute on function public.desafio_post_denunciar(bigint, text, text) to authenticated;
grant execute on function public.desafios_listar() to authenticated;
grant execute on function public.desafio_ranking(uuid) to authenticated;
grant execute on function public.desafio_feed(uuid, bigint, integer) to authenticated;
