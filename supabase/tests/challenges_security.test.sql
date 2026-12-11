-- Testes de segurança dos desafios em grupo (pgTAP). Rodam no Supabase LOCAL (`supabase test db`),
-- nunca em produção. Pessoas (criadas direto como superusuário):
--   ana: adulta, amiga de bia, caio, duda, edu e fabi;  gil: adulto, amigo de ninguém;
--   malu: 16 anos, “amiga” de ana (linha inserida à força para provar a regra da faixa);
--   duda bloqueou edu.
-- Cada “sessão” troca o papel para `authenticated` com o `sub` do JWT.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create temp table ids (nome text primary key, id uuid not null);
grant select on ids to authenticated, anon;
create temp table guarda (chave text primary key, valor text);
grant all on guarda to authenticated, anon;

create function pg_temp.u(n text) returns uuid language sql stable as $$
  select id from pg_temp.ids where nome = n;
$$;
create function pg_temp.g(k text) returns text language sql stable as $$
  select valor from pg_temp.guarda where chave = k;
$$;
create function pg_temp.d(k text) returns uuid language sql stable as $$
  select valor::uuid from pg_temp.guarda where chave = k;
$$;
create function pg_temp.guardar(k text, v text) returns text language sql as $$
  insert into pg_temp.guarda values (k, v) on conflict (chave) do update set valor = excluded.valor
  returning valor;
$$;
grant execute on function pg_temp.u(text), pg_temp.g(text), pg_temp.d(text), pg_temp.guardar(text, text)
  to authenticated, anon;

create function pg_temp.sessao(n text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.sessao(text) to authenticated, anon;

create function pg_temp.pessoa(n text, maior boolean) returns uuid language plpgsql as $$
declare novo uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values (novo, n || '@t.local', 'authenticated', 'authenticated');
  insert into pg_temp.ids values (n, novo);
  insert into public.profile_private (user_id, birth_month)
    values (novo, date_trunc('month', current_date - case when maior then interval '30 years' else interval '16 years' end)::date);
  insert into public.profiles (user_id, username, display_name, discoverable)
    values (novo, n, initcap(n), maior);
  return novo;
end $$;

create function pg_temp.amizade(a text, b text) returns void language sql as $$
  insert into public.friendships (user_a, user_b)
    values (least(pg_temp.u(a), pg_temp.u(b)), greatest(pg_temp.u(a), pg_temp.u(b)));
$$;

select pg_temp.pessoa(n, n <> 'malu') from unnest(array['ana', 'bia', 'caio', 'duda', 'edu', 'fabi', 'gil', 'malu']) as n;
select pg_temp.amizade('ana', n) from unnest(array['bia', 'caio', 'duda', 'edu', 'fabi', 'malu']) as n;
insert into public.blocks (blocker, blocked) values (pg_temp.u('duda'), pg_temp.u('edu'));

-- Cria um desafio pela função, como `quem`, convidando `amigos`. Guarda o id em `chave`.
create function pg_temp.criar(chave text, amigos text[], nome text default 'Correr', inicio date default current_date,
  dias integer default 30) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := public.desafio_criar(nome, 'Bora', 'Correr 5 km', inicio, inicio + dias - 1,
    coalesce((select array_agg(pg_temp.u(a)) from unnest(amigos) as a), '{}'), 'America/Sao_Paulo');
  if r->>'status' = 'ok' then perform pg_temp.guardar(chave, r->>'id'); end if;
  return r;
end $$;
create function pg_temp.aceitar(chave text) returns text language sql as $$
  select public.desafio_responder(pg_temp.d(chave), true, 'Corrida');
$$;
create function pg_temp.checkin(chave text, dia date, feito boolean default true) returns text language sql as $$
  select public.desafio_checkin(pg_temp.d(chave), dia, feito, 'America/Sao_Paulo');
$$;
create function pg_temp.ranking(chave text) returns text language sql as $$
  select coalesce(string_agg((i->'pessoa'->>'username') || ':' || (i->>'dias') || '/' || (i->>'sequencia'),
    ',' order by (i->>'posicao')::int), '')
  from jsonb_array_elements(public.desafio_ranking(pg_temp.d(chave))->'itens') as i;
$$;
create function pg_temp.midias() returns integer language sql as $$
  select count(*)::integer from storage.objects where bucket_id = 'challenge-media';
$$;
grant execute on function pg_temp.criar(text, text[], text, date, integer), pg_temp.aceitar(text),
  pg_temp.checkin(text, date, boolean), pg_temp.ranking(text), pg_temp.midias() to authenticated, anon;

-- ── 1. Nada direto nas tabelas; anon não executa ──────────────────────────────────────────────
set local role anon;
select throws_ok($$ select public.desafios_listar() $$, '42501', null, 'anon não lista desafios');
reset role;
set local role authenticated;
select pg_temp.sessao('ana');
select throws_ok($$ insert into public.challenges (criador, nome, habito, inicio, fim) values (pg_temp.u('ana'), 'x', 'y', current_date, current_date + 10) $$,
  '42501', null, 'sem INSERT direto em challenges');
select throws_ok($$ select * from public.challenge_checkins $$, '42501', null, 'sem SELECT direto em challenge_checkins');
select throws_ok($$ select public.desafio_ranking_interno(gen_random_uuid()) $$, '42501', null, 'auxiliar interna sem EXECUTE');

-- ── 2. Criar: validação, só amigos da mesma faixa, bloqueio entre participantes ───────────────
select is(public.desafio_criar('', null, 'x', current_date, current_date + 10)->>'status', 'invalido', 'nome vazio: invalido');
select is(public.desafio_criar('Curto', null, 'x', current_date, current_date + 5)->>'status', 'invalido', '6 dias: invalido');
select is(public.desafio_criar('Longo', null, 'x', current_date, current_date + 90)->>'status', 'invalido', '91 dias: invalido');
select is(public.desafio_criar('Passado', null, 'x', current_date - 3, current_date + 10)->>'status', 'invalido', 'começa no passado: invalido');
select is(public.desafio_criar(repeat('a', 41), null, 'x', current_date, current_date + 10)->>'status', 'invalido', 'nome com 41: invalido');

select is(pg_temp.criar('A', array['bia', 'caio', 'gil', 'malu', 'duda', 'edu'])->>'convidados', '3',
  'convida bia, caio e duda');
-- gil (não é amigo), malu (outra faixa) e edu (bloqueado por duda, já convidada) → não encontrados
select is(public.desafio_ranking(pg_temp.d('A'))->'convidados' @> jsonb_build_array(jsonb_build_object('username', 'edu')), false,
  'edu não entra: bloqueio com duda');
select is((select count(*)::int from jsonb_array_elements(public.desafio_ranking(pg_temp.d('A'))->'convidados')), 3,
  'pendentes: bia, caio, duda');
select is(public.desafio_convidar(pg_temp.d('A'), pg_temp.u('gil')), 'nao_encontrado', 'não amigo: nao_encontrado');
select is(public.desafio_convidar(pg_temp.d('A'), pg_temp.u('malu')), 'nao_encontrado', 'outra faixa: nao_encontrado');
select is(public.desafio_convidar(pg_temp.d('A'), pg_temp.u('edu')), 'nao_encontrado', 'bloqueio com participante: nao_encontrado');
select is(public.desafio_convidar(pg_temp.d('A'), pg_temp.u('fabi')), 'ok', 'amiga sem bloqueio: ok');

-- ── 3. Convite: só o convidado vê; aceitar e recusar ──────────────────────────────────────────
select pg_temp.sessao('gil');
select is(public.desafio_ranking(pg_temp.d('A'))->>'status', 'nao_encontrado', 'estranho não lê o ranking');
select is(public.desafio_feed(pg_temp.d('A'))->>'status', 'nao_encontrado', 'estranho não lê o feed');
select is(public.desafio_responder(pg_temp.d('A'), true, 'X'), 'nao_encontrado', 'estranho não aceita');
select is(jsonb_array_length(public.desafios_listar()->'convites'), 0, 'estranho não tem convite');
select pg_temp.sessao('bia');
select is(public.desafio_ranking(pg_temp.d('A'))->>'status', 'nao_encontrado', 'convidada ainda não lê o ranking');
select is(jsonb_array_length(public.desafios_listar()->'convites'), 1, 'bia vê o convite');
select is(public.desafio_responder(pg_temp.d('A'), true, ''), 'invalido', 'aceitar sem hábito: invalido');
select is(pg_temp.aceitar('A'), 'ok', 'bia aceita');
select is(public.desafio_ranking(pg_temp.d('A'))->>'status', 'ok', 'bia lê o ranking');
select is(public.desafio_ranking(pg_temp.d('A'))->'convidados', '[]'::jsonb, 'só quem criou vê os pendentes');
select pg_temp.sessao('caio');
select is(public.desafio_responder(pg_temp.d('A'), false), 'ok', 'caio recusa');
select is(jsonb_array_length(public.desafios_listar()->'convites'), 0, 'o convite some');
select pg_temp.sessao('duda');
select is(pg_temp.aceitar('A'), 'ok', 'duda aceita');
select pg_temp.sessao('fabi');
select is(pg_temp.aceitar('A'), 'ok', 'fabi aceita');

-- ── 4. Isolamento entre desafios ──────────────────────────────────────────────────────────────
select pg_temp.sessao('ana');
select is(pg_temp.criar('B', array['caio'], 'Ler')->>'status', 'ok', 'ana cria B só com caio');
select pg_temp.sessao('bia');
select is(public.desafio_ranking(pg_temp.d('B'))->>'status', 'nao_encontrado', 'bia não lê B');
select is(public.desafio_checkin(pg_temp.d('B'), current_date, true), 'nao_encontrado', 'bia não registra em B');
select is((select count(*)::int from jsonb_array_elements(public.desafios_listar()->'desafios')), 1, 'bia lista só A');

-- ── 5. Registros: idempotentes, janela de 2 dias, desmarcar ───────────────────────────────────
reset role;
-- Um desafio que começou há 10 dias (só o superusuário consegue datá-lo assim).
insert into public.challenges (id, criador, nome, habito, inicio, fim)
  values ('00000000-0000-0000-0000-0000000000c1', pg_temp.u('ana'), 'Antigo', 'Ler', current_date - 10, current_date + 10);
insert into public.challenge_members (challenge_id, user_id, estado, habito, entrou_em)
  select '00000000-0000-0000-0000-0000000000c1', pg_temp.u(n), 'ativo', 'Ler', now()
  from unnest(array['ana', 'bia', 'duda', 'fabi']) as n;
select pg_temp.guardar('C', '00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select pg_temp.sessao('bia');
select is(pg_temp.checkin('C', current_date), 'ok', 'registro de hoje');
select is(pg_temp.checkin('C', current_date), 'ok', 'de novo: idempotente');
select is(pg_temp.checkin('C', current_date - 2), 'ok', '2 dias atrás: ok');
select is(pg_temp.checkin('C', current_date - 3), 'fora_da_janela', '3 dias atrás: fora_da_janela');
select is(pg_temp.checkin('C', current_date + 1), 'fora_da_janela', 'amanhã: fora_da_janela');
select ok(pg_temp.ranking('C') like 'bia:2/1,%', 'ranking conta 2 registros de bia (1º, sequência 1)');
select is(pg_temp.checkin('C', current_date - 2, false), 'ok', 'desmarcar remove');
select is(pg_temp.checkin('C', current_date - 2, false), 'ok', 'desmarcar de novo: idempotente');
select pg_temp.sessao('ana');
select is(pg_temp.checkin('A', current_date - 1), 'fora_da_janela', 'antes do início: fora_da_janela');

-- ── 6. Pontuação e desempate (calculados no servidor) ─────────────────────────────────────────
reset role;
delete from public.challenge_checkins where challenge_id = pg_temp.d('C');
-- ana: 3 dias (seq 3), registrou por último · duda: 3 dias (seq 3), antes · bia: 3 dias (seq 2) ·
-- fabi: 1 dia.
insert into public.challenge_checkins (challenge_id, user_id, dia, criado_em) values
  (pg_temp.d('C'), pg_temp.u('ana'), current_date - 6, now() - interval '1 hour'),
  (pg_temp.d('C'), pg_temp.u('ana'), current_date - 5, now() - interval '1 hour'),
  (pg_temp.d('C'), pg_temp.u('ana'), current_date - 4, now() - interval '10 minutes'),
  (pg_temp.d('C'), pg_temp.u('duda'), current_date - 9, now() - interval '3 hours'),
  (pg_temp.d('C'), pg_temp.u('duda'), current_date - 8, now() - interval '3 hours'),
  (pg_temp.d('C'), pg_temp.u('duda'), current_date - 7, now() - interval '2 hours'),
  (pg_temp.d('C'), pg_temp.u('bia'), current_date - 9, now() - interval '5 hours'),
  (pg_temp.d('C'), pg_temp.u('bia'), current_date - 8, now() - interval '5 hours'),
  (pg_temp.d('C'), pg_temp.u('bia'), current_date - 2, now() - interval '5 hours'),
  (pg_temp.d('C'), pg_temp.u('fabi'), current_date - 1, now());
set local role authenticated;
select pg_temp.sessao('fabi');
select is(pg_temp.ranking('C'), 'duda:3/3,ana:3/3,bia:3/2,fabi:1/1',
  'ordem: dias, depois sequência, depois quem chegou antes');
select is((select (i->>'eu')::boolean from jsonb_array_elements(public.desafio_ranking(pg_temp.d('C'))->'itens') as i
  where i->'pessoa'->>'username' = 'fabi'), true, 'a própria linha vem marcada');
select is((public.desafios_listar()->'desafios'->0->'top3'->0->'pessoa'->>'username'), 'duda', 'top 3 na lista');

-- ── 7. Posts e fotos: só participantes leem ───────────────────────────────────────────────────
select pg_temp.sessao('fabi');
select is(public.desafio_post_publicar(pg_temp.d('C'), current_date, 'oi', false, 'America/Sao_Paulo')->>'status', 'sem_registro',
  'post sem registro do dia: sem_registro');
select throws_ok(format($$ insert into storage.objects (bucket_id, name, owner) values ('challenge-media', '%s/%s/%s.webp', '%s') $$,
  pg_temp.d('C'), pg_temp.u('fabi'), to_char(current_date, 'YYYY-MM-DD'), pg_temp.u('fabi')),
  '42501', null, 'foto sem registro do dia: recusada');
select is(pg_temp.checkin('C', current_date), 'ok', 'fabi registra hoje');
select throws_ok(format($$ insert into storage.objects (bucket_id, name, owner) values ('challenge-media', '%s/%s/%s.webp', '%s') $$,
  pg_temp.d('C'), pg_temp.u('bia'), to_char(current_date, 'YYYY-MM-DD'), pg_temp.u('fabi')),
  '42501', null, 'foto no caminho de outra pessoa: recusada');
insert into storage.objects (bucket_id, name, owner)
  values ('challenge-media', pg_temp.d('C') || '/' || pg_temp.u('fabi') || '/' || to_char(current_date, 'YYYY-MM-DD') || '.webp', pg_temp.u('fabi'));
select pg_temp.guardar('post', public.desafio_post_publicar(pg_temp.d('C'), current_date, 'Feito!', true, 'America/Sao_Paulo')->>'id');
select ok(pg_temp.g('post') is not null, 'post com foto publicado');
select is(public.desafio_post_publicar(pg_temp.d('C'), current_date, 'De novo', false, 'America/Sao_Paulo')->>'status', 'ja_publicado',
  'um post por registro');
select pg_temp.sessao('bia');
select is(pg_temp.midias(), 1, 'participante vê a foto');
select is(jsonb_array_length(public.desafio_feed(pg_temp.d('C'))->'itens'), 1, 'participante vê o post');
select pg_temp.sessao('caio');
select is(pg_temp.midias(), 0, 'quem é de outro desafio não vê a foto');
select is(public.desafio_feed(pg_temp.d('C'))->>'status', 'nao_encontrado', 'nem o feed');
select pg_temp.sessao('gil');
select is(pg_temp.midias(), 0, 'estranho não vê a foto');

-- Bloqueio: o feed e a foto de quem bloqueou somem para a outra pessoa.
reset role;
insert into public.blocks (blocker, blocked) values (pg_temp.u('fabi'), pg_temp.u('duda'));
set local role authenticated;
select pg_temp.sessao('duda');
select is(pg_temp.midias(), 0, 'bloqueio: a foto some');
select is(jsonb_array_length(public.desafio_feed(pg_temp.d('C'))->'itens'), 0, 'bloqueio: o post some do feed');
reset role;
delete from public.blocks where blocker = pg_temp.u('fabi');
set local role authenticated;

-- Denúncia: entra na fila do dono (reports), 5 por dia, não a própria.
select pg_temp.sessao('fabi');
select is(public.desafio_post_denunciar(pg_temp.g('post')::bigint, 'outro'), 'nao_encontrado', 'não denuncia o próprio post');
select pg_temp.sessao('bia');
select is(public.desafio_post_denunciar(pg_temp.g('post')::bigint, 'xingamento'), 'invalido', 'motivo fora da lista: invalido');
select is(public.desafio_post_denunciar(pg_temp.g('post')::bigint, 'foto_impropria', 'Foto estranha'), 'ok', 'denúncia aceita');
select pg_temp.sessao('caio');
select is(public.desafio_post_denunciar(pg_temp.g('post')::bigint, 'outro'), 'nao_encontrado', 'de fora não denuncia');
reset role;
select ok(exists (select 1 from public.reports r where r.reporter_id = pg_temp.u('bia') and r.reported_id = pg_temp.u('fabi')
  and r.reason = 'foto_impropria' and r.detail like 'Desafio %post #%Foto estranha'), 'na mesma fila de denúncias');
set local role authenticated;
select pg_temp.sessao('bia');
select is((select count(*)::int from generate_series(1, 6) g
  where public.desafio_post_denunciar(pg_temp.g('post')::bigint, 'outro') = 'ok'), 4, 'só 5 denúncias por dia');

-- Apagar: o autor apaga o seu e a foto some; 1 foto por dia mesmo apagando.
select is(public.desafio_post_apagar(pg_temp.g('post')::bigint), 'nao_encontrado', 'outra pessoa não apaga');
select pg_temp.sessao('fabi');
select is(public.desafio_post_apagar(pg_temp.g('post')::bigint), 'ok', 'a autora apaga');
reset role;
select is(pg_temp.midias(), 0, 'a foto sai do bucket');
set local role authenticated;
select pg_temp.sessao('fabi');
insert into storage.objects (bucket_id, name, owner)
  values ('challenge-media', pg_temp.d('C') || '/' || pg_temp.u('fabi') || '/' || to_char(current_date, 'YYYY-MM-DD') || '.webp', pg_temp.u('fabi'));
select is(public.desafio_post_publicar(pg_temp.d('C'), current_date, null, true, 'America/Sao_Paulo')->>'status', 'limite',
  'segunda foto no mesmo dia: limite');
select is(public.desafio_post_publicar(pg_temp.d('C'), current_date, 'Só texto', false, 'America/Sao_Paulo')->>'status', 'ok',
  'legenda sem foto ainda cabe');
-- Desmarcar o hábito apaga o registro e o post.
select is(pg_temp.checkin('C', current_date, false), 'ok', 'desmarca');
select is(jsonb_array_length(public.desafio_feed(pg_temp.d('C'))->'itens'), 0, 'o post do dia some');

-- ── 8. Sair, remover, encerrar ────────────────────────────────────────────────────────────────
select pg_temp.sessao('ana');
select is(public.desafio_sair(pg_temp.d('C')), 'nao_encontrado', 'quem criou não sai (encerra)');
select pg_temp.sessao('bia');
select is(public.desafio_remover(pg_temp.d('C'), pg_temp.u('duda')), 'nao_encontrado', 'só quem criou remove');
select is(public.desafio_sair(pg_temp.d('C')), 'ok', 'bia sai');
select is(public.desafio_ranking(pg_temp.d('C'))->>'status', 'nao_encontrado', 'e não lê mais');
reset role;
select is((select count(*)::int from public.challenge_checkins where user_id = pg_temp.u('bia') and challenge_id = pg_temp.d('C')), 0,
  'os registros de bia saem com ela');
set local role authenticated;
select pg_temp.sessao('ana');
select is(public.desafio_remover(pg_temp.d('C'), pg_temp.u('duda')), 'ok', 'ana remove duda');
select is(pg_temp.ranking('C'), 'ana:3/3,fabi:1/1', 'duda perde a posição');
select is(public.desafio_encerrar(pg_temp.d('C')), 'ok', 'ana encerra');
select pg_temp.sessao('fabi');
select is(pg_temp.checkin('C', current_date), 'fora_da_janela', 'encerrado: sem registros');

-- ── 9. Limites: 20 participantes, 5 ativos, 3 por semana ──────────────────────────────────────
reset role;
select pg_temp.pessoa('par' || g, true) from generate_series(1, 20) g;
select pg_temp.amizade('ana', 'par' || g) from generate_series(1, 20) g;
update public.challenges set criado_em = now() - interval '8 days' where criador = pg_temp.u('ana');
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.criar('D', (select array_agg('par' || g) from generate_series(1, 20) g))->>'status', 'invalido',
  'mais de 19 convidados na criação: invalido');
select is(pg_temp.criar('D', (select array_agg('par' || g) from generate_series(1, 19) g))->>'convidados', '19',
  'cria com 19 convidados (20 com quem criou)');
select is(public.desafio_convidar(pg_temp.d('D'), pg_temp.u('par20')), 'cheio', 'o 21º não cabe: cheio');
-- ativos de ana: A, B, D (C foi encerrado)
select is(pg_temp.criar('E', array[]::text[])->>'status', 'ok', '4º ativo');
select is(pg_temp.criar('F', array[]::text[])->>'status', 'ok', '5º ativo');
select is(pg_temp.criar('G', array[]::text[])->>'status', 'limite_ativos', '6º ativo: limite_ativos');
select is(public.desafio_encerrar(pg_temp.d('E')), 'ok', 'encerra E (4 ativos)');
select is(pg_temp.criar('G', array[]::text[])->>'status', 'limite_semana', '4º criado na semana: limite_semana');

-- ── 10. Exclusão de conta: registros e fotos em cascata ───────────────────────────────────────
select pg_temp.sessao('bia');
select is(pg_temp.checkin('A', current_date), 'ok', 'bia registra em A');
insert into storage.objects (bucket_id, name, owner)
  values ('challenge-media', pg_temp.d('A') || '/' || pg_temp.u('bia') || '/' || to_char(current_date, 'YYYY-MM-DD') || '.webp', pg_temp.u('bia'));
select is(public.desafio_post_publicar(pg_temp.d('A'), current_date, null, true, 'America/Sao_Paulo')->>'status', 'ok', 'com foto');
reset role;
delete from auth.users where id = pg_temp.u('bia');
select is((select count(*)::int from public.challenge_checkins where user_id = pg_temp.u('bia')), 0, 'registros apagados');
select is((select count(*)::int from public.challenge_posts where user_id = pg_temp.u('bia')), 0, 'posts apagados');
select is((select count(*)::int from storage.objects where bucket_id = 'challenge-media' and name like '%' || pg_temp.u('bia') || '%'), 0,
  'fotos apagadas');
-- Excluir a conta de quem criou apaga os desafios dela.
delete from auth.users where id = pg_temp.u('ana');
select is((select count(*)::int from public.challenges where criador = pg_temp.u('ana')), 0, 'desafios de quem criou apagados');
select is((select count(*)::int from public.challenge_members where challenge_id = pg_temp.d('A')), 0, 'participações em cascata');

select * from finish();
rollback;
