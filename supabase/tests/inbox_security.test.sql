-- Testes de segurança das notificações e dos convites (pgTAP). Rodam no Supabase LOCAL
-- (`supabase test db`), nunca em produção. Pessoas (criadas direto como superusuário):
--   ana, bia, caio, duda, edu, fabi: adultas; ana é amiga de bia, duda, edu e fabi;
--   caio: adulto, NÃO é amigo de ninguém;  malu: 16 anos;  zeca: conta sem perfil social.
-- Cada “sessão” troca o papel para `authenticated` (ou `anon`) com o `sub` do JWT.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create temp table ids (nome text primary key, id uuid not null);
grant select on ids to authenticated, anon;

create function pg_temp.u(n text) returns uuid language sql stable as $$
  select id from pg_temp.ids where nome = n;
$$;
grant execute on function pg_temp.u(text) to authenticated, anon;

create function pg_temp.sessao(n text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.sessao(text) to authenticated, anon;

create function pg_temp.conta(n text) returns uuid language plpgsql as $$
declare novo uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values (novo, n || '@t.local', 'authenticated', 'authenticated');
  insert into pg_temp.ids values (n, novo);
  return novo;
end $$;

create function pg_temp.pessoa(n text, maior boolean) returns uuid language plpgsql as $$
declare novo uuid := pg_temp.conta(n);
begin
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

select pg_temp.pessoa('ana', true);
select pg_temp.pessoa('bia', true);
select pg_temp.pessoa('caio', true);
select pg_temp.pessoa('duda', true);
select pg_temp.pessoa('edu', true);
select pg_temp.pessoa('fabi', true);
select pg_temp.pessoa('malu', false);
select pg_temp.conta('zeca');
select pg_temp.amizade('ana', 'bia');
select pg_temp.amizade('ana', 'duda');
select pg_temp.amizade('ana', 'edu');
select pg_temp.amizade('ana', 'fabi');

-- Um instantâneo válido daqui a `dias` dias.
create function pg_temp.snap(titulo text default 'Estudar juntos', dias integer default 3) returns jsonb language sql as $$
  select jsonb_build_object('titulo', titulo, 'data', to_char(current_date + dias, 'YYYY-MM-DD'),
    'hora', '14:00', 'duracao_min', 60, 'tipo', 'tarefa', 'descricao', 'Biblioteca');
$$;
create function pg_temp.convidar(para text, s jsonb default null) returns jsonb language sql as $$
  select public.convite_enviar(pg_temp.u(para), coalesce(s, pg_temp.snap()), 'America/Sao_Paulo');
$$;
create function pg_temp.enviado_para(n text, titulo text default null) returns jsonb language sql as $$
  select i from jsonb_array_elements(public.convites_listar()->'enviados') as i
  where i->'para'->>'username' = n and (titulo is null or i->'instantaneo'->>'titulo' = titulo)
  order by i->>'criado_em' desc limit 1;
$$;
create function pg_temp.recebidos() returns integer language sql as $$
  select jsonb_array_length(public.convites_listar()->'recebidos');
$$;
create function pg_temp.nao_lidas() returns integer language sql as $$
  select (public.notificacoes_contar_nao_lidas()->>'total')::integer;
$$;
create function pg_temp.tipos() returns text language sql as $$
  select coalesce(string_agg(i->>'tipo', ',' order by (i->>'id')::bigint), '')
  from jsonb_array_elements(public.notificacoes_listar()->'itens') as i;
$$;
grant execute on function pg_temp.snap(text, integer), pg_temp.convidar(text, jsonb),
  pg_temp.enviado_para(text, text), pg_temp.recebidos(), pg_temp.nao_lidas(), pg_temp.tipos()
  to authenticated, anon;

-- ── 1. Escrita direta rejeitada; leitura só do que é seu ──────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select throws_ok($$ select count(*) from public.event_invites $$, '42501', null, 'sem leitura direta de event_invites');
select throws_ok($$ select count(*) from public.inbox_prefs $$, '42501', null, 'sem leitura direta de inbox_prefs');
select throws_ok(format($$ insert into public.notifications (user_id, tipo) values (%L, 'amizade_aceita') $$, pg_temp.u('ana')),
  '42501', null, 'sem insert direto de notificação');
select throws_ok($$ update public.notifications set lida_em = now() $$, '42501', null, 'sem update direto de notificação');
select throws_ok($$ delete from public.notifications $$, '42501', null, 'sem delete direto de notificação');
select throws_ok(format($$ insert into public.event_invites (de_user, para_user, instantaneo, expira_em) values (%L, %L, '{}', now() + interval '1 day') $$,
  pg_temp.u('ana'), pg_temp.u('bia')), '42501', null, 'sem insert direto de convite');
select throws_ok($$ select public.inbox_limpeza() $$, '42501', null, 'limpeza só pelo servidor');
select throws_ok(format($$ select public.inbox_amigos_alcancaveis(%L, %L) $$, pg_temp.u('ana'), pg_temp.u('bia')),
  '42501', null, 'auxiliar interna não é chamável');
reset role;

set local role anon;
select throws_ok($$ select public.notificacoes_contar_nao_lidas() $$, '42501', null, 'anônimo não conta');
select throws_ok(format($$ select public.convite_enviar(%L, '{}'::jsonb, null) $$, pg_temp.u('bia')), '42501', null, 'anônimo não convida');
select throws_ok($$ select count(*) from public.notifications $$, '42501', null, 'anônimo não lê notificações');
reset role;

-- ── 2. Gatilhos das amizades ──────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('caio');
select is(public.social_enviar_solicitacao(pg_temp.u('bia')), 'ok', 'caio pede bia');
select pg_temp.sessao('bia');
select is(pg_temp.tipos(), 'amizade_pedido', 'pedido novo gera amizade_pedido para quem recebe');
select is((public.notificacoes_listar()->'itens'->0->'pessoa'->>'username'), 'caio', 'o @ vem do perfil atual');
select is((public.notificacoes_listar()->'itens'->0->'pedido'->>'pendente')::boolean, true, 'o pedido está pendente');
select is(pg_temp.nao_lidas(), 1, 'distintivo: 1 não lida');
select pg_temp.sessao('caio');
select is(pg_temp.tipos(), '', 'quem pediu não recebe nada');
select pg_temp.sessao('bia');
select is(public.social_responder_solicitacao(
  (select (i->>'id')::bigint from jsonb_array_elements(public.social_listar_solicitacoes()->'recebidas') i), true), 'ok', 'bia aceita');
select is(pg_temp.tipos(), '', 'aceito: o aviso do pedido some (o pedido foi apagado)');
select pg_temp.sessao('caio');
select is(pg_temp.tipos(), 'amizade_aceita', 'quem pediu recebe amizade_aceita');
select is(public.notificacoes_prefs_salvar(false, null), 'ok', 'caio desliga os avisos de amizade');
select is((public.notificacoes_prefs_ler()->>'amizades')::boolean, false, 'preferência salva');
select is(public.social_enviar_solicitacao(pg_temp.u('duda')), 'ok', 'caio pede duda');
select pg_temp.sessao('duda');
select is(public.social_responder_solicitacao(
  (select (i->>'id')::bigint from jsonb_array_elements(public.social_listar_solicitacoes()->'recebidas') i), true), 'ok', 'duda aceita');
select pg_temp.sessao('caio');
select is(pg_temp.tipos(), 'amizade_aceita', 'com o aviso desligado, nada novo para caio');
select is(public.social_desfazer_amizade(pg_temp.u('duda')), 'ok', 'limpa: caio e duda deixam de ser amigos');
select is(public.social_desfazer_amizade(pg_temp.u('bia')), 'ok', 'limpa: caio e bia deixam de ser amigos');
reset role;

-- ── 3. Só amigos convidam; todo o resto é “não encontrado” ────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.convidar('caio')->>'status', 'nao_encontrado', 'não amigo: nao_encontrado');
select is(pg_temp.convidar('malu')->>'status', 'nao_encontrado', 'outra faixa de idade: nao_encontrado');
select is(pg_temp.convidar('zeca')->>'status', 'nao_encontrado', 'sem perfil: nao_encontrado');
select is(public.convite_enviar(gen_random_uuid(), pg_temp.snap(), null)->>'status', 'nao_encontrado', 'inexistente: nao_encontrado');
select is(pg_temp.convidar('ana')->>'status', 'invalido', 'a si mesma: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap(repeat('x', 81)))->>'status', 'invalido', 'título > 80: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap() || '{"tipo":"prova"}')->>'status', 'invalido', 'Prova não: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap() || jsonb_build_object('descricao', repeat('y', 501)))->>'status', 'invalido', 'descrição > 500: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap() || '{"extra":1}')->>'status', 'invalido', 'chave desconhecida: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap() || '{"data":"2026-02-30"}')->>'status', 'invalido', 'data impossível: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap(dias => -1))->>'status', 'invalido', 'evento que já passou: invalido');
select is(pg_temp.convidar('bia', pg_temp.snap() - 'hora')->>'status', 'invalido', 'duração sem hora: invalido');
select is(pg_temp.convidar('bia', (pg_temp.snap() - 'hora') - 'duracao_min')->>'status', 'ok', 'sem hora e sem duração: ok');
reset role;
-- duda bloqueia ana; edu é suspenso: os dois viram “não encontrado”, igual ao não amigo.
insert into public.blocks (blocker, blocked) values (pg_temp.u('duda'), pg_temp.u('ana'));
update public.profiles set suspended_at = now() where user_id = pg_temp.u('edu');
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.convidar('duda')->>'status', 'nao_encontrado', 'bloqueio: nao_encontrado');
select is(pg_temp.convidar('edu')->>'status', 'nao_encontrado', 'suspenso: nao_encontrado');
select pg_temp.sessao('edu');
select is(pg_temp.convidar('ana')->>'status', 'suspenso', 'quem está suspenso não convida');
reset role;
update public.profiles set suspended_at = null where user_id = pg_temp.u('edu');
delete from public.blocks where blocker = pg_temp.u('duda');

-- ── 4. Isolamento: cada um vê só os seus ──────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.convidar('bia', pg_temp.snap('Revisão'))->>'status', 'ok', 'ana convida bia');
select is(pg_temp.enviado_para('bia', 'Revisão')->>'estado', 'pendente', 'ana vê pendente');
select is(pg_temp.enviado_para('bia', 'Revisão')->'instantaneo'->>'descricao', 'Biblioteca', 'com o instantâneo');
select pg_temp.sessao('bia');
select is(pg_temp.recebidos(), 2, 'bia vê os 2 convites recebidos');
select ok(position('convite_evento' in pg_temp.tipos()) > 0, 'bia tem o aviso convite_evento');
select is((select count(*)::int from public.notifications), (select jsonb_array_length(public.notificacoes_listar()->'itens')),
  'pela RLS, bia lê só as próprias notificações');
select pg_temp.sessao('caio');
select is(pg_temp.recebidos(), 0, 'caio não vê convites de outros');
select is((public.convites_listar()->'enviados')::text, '[]', 'nem os enviados de outros');
select is((select count(*)::int from public.notifications where user_id <> pg_temp.u('caio')), 0, 'caio não lê notificações de outros');
reset role;
create temp table nb as select id from public.notifications where user_id = pg_temp.u('bia');
grant select on nb to authenticated;
set local role authenticated;
select pg_temp.sessao('caio');
select is((select count(*)::int from public.notifications n join pg_temp.nb using (id)), 0, 'caio não lê as de bia nem pelo id');
select is(public.notificacoes_apagar((select min(id) from pg_temp.nb)), 'ok', 'apagar a de outra pessoa responde ok…');
reset role;
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('bia')), (select count(*)::int from pg_temp.nb), '…mas não apaga nada dela');

-- ── 5. Recusa não revelada; aceitar só pelo destinatário e uma vez; cancelar só pelo remetente ─
create temp table c as
  select id, instantaneo->>'titulo' as titulo from public.event_invites where de_user = pg_temp.u('ana') and para_user = pg_temp.u('bia');
grant select on c to authenticated;
set local role authenticated;
select pg_temp.sessao('caio');
select is(public.convite_responder((select id from c where titulo = 'Revisão'), true)->>'status', 'nao_encontrado', 'terceiro não aceita');
select pg_temp.sessao('ana');
select is(public.convite_responder((select id from c where titulo = 'Revisão'), true)->>'status', 'nao_encontrado', 'remetente não aceita o próprio');
select pg_temp.sessao('bia');
select is(public.convite_cancelar((select id from c where titulo = 'Revisão')), 'nao_encontrado', 'destinatário não cancela');
select is(public.convite_responder((select id from c where titulo = 'Revisão'), false)->>'status', 'ok', 'bia recusa');
select is(public.convite_responder((select id from c where titulo = 'Revisão'), true)->>'status', 'nao_encontrado', 'recusado não pode ser aceito depois');
select is(pg_temp.recebidos(), 1, 'o recusado some para bia');
select pg_temp.sessao('ana');
select is(pg_temp.enviado_para('bia', 'Revisão')->>'estado', 'pendente', 'ana continua vendo pendente (recusa não revelada)');
select is(pg_temp.tipos(), '', 'e ana não recebe aviso nenhum');
select is(public.convite_cancelar((select id from c where titulo = 'Revisão')), 'ok', 'ana pode cancelar o que parece pendente');
select pg_temp.sessao('bia');
select is(public.convite_responder((select id from c where titulo <> 'Revisão'), true)->>'status', 'ok', 'bia aceita o outro');
select is(public.convite_responder((select id from c where titulo <> 'Revisão'), true)->>'status', 'nao_encontrado', 'aceitar só uma vez');
select is(jsonb_array_length(public.convites_aceitos_pendentes_de_materializar()->'itens'), 1, 'aceite a materializar');
select is(public.convites_confirmar_materializados(array[(select id from c where titulo <> 'Revisão')]), 'ok', 'aparelho confirma');
select is(jsonb_array_length(public.convites_aceitos_pendentes_de_materializar()->'itens'), 0, 'confirmado: some da recuperação');
select pg_temp.sessao('ana');
select ok(position('convite_aceito' in pg_temp.tipos()) > 0, 'ana recebe convite_aceito');
select is(jsonb_array_length(public.convites_aceitos_pendentes_de_materializar()->'itens'), 0, 'remetente não materializa nada');
select is(public.convite_cancelar((select id from c where titulo <> 'Revisão')), 'nao_encontrado', 'aceito não pode ser cancelado');
select is(public.notificacoes_marcar_lidas(null), 'ok', 'marcar todas como lidas');
select is(pg_temp.nao_lidas(), 0, 'distintivo zera');
select is(public.notificacoes_apagar((select (i->>'id')::bigint from jsonb_array_elements(public.notificacoes_listar()->'itens') i limit 1)), 'ok', 'apagar uma');
select is(pg_temp.tipos(), '', 'apagada');
reset role;

-- ── 6. Limites e expiração ────────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select is((select count(*)::int from generate_series(1, 9) g where pg_temp.convidar('fabi', pg_temp.snap('F' || g))->>'status' = 'ok'),
  9, 'mais 9 para fabi (10 pendentes)');
reset role;
select is((select count(*)::int from public.event_invites where de_user = pg_temp.u('ana') and para_user = pg_temp.u('fabi')), 9, 'gravados');
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.convidar('fabi')->>'status', 'ok', 'o 10º para a mesma pessoa');
select is(pg_temp.convidar('fabi')->>'status', 'limite_pessoa', 'o 11º para a mesma pessoa: limite_pessoa');
reset role;
-- Pendentes antigos de ana para edu (inseridos direto) levam ao limite de 20 pendentes.
insert into public.event_invites (de_user, para_user, instantaneo, expira_em)
  select pg_temp.u('ana'), pg_temp.u('edu'), pg_temp.snap('E' || g), now() + interval '2 days' from generate_series(1, 10) g;
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.convidar('bia')->>'status', 'limite_pendentes', '20 pendentes enviados: limite_pendentes');
reset role;
-- Vence os de fabi (data passou): o limite libera e o estado vira “expirado” sem motivo.
update public.event_invites set criado_em = now() - interval '5 days', expira_em = now() - interval '1 minute'
  where de_user = pg_temp.u('ana') and para_user = pg_temp.u('fabi');
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.enviado_para('fabi')->>'estado', 'expirado', 'vencido aparece expirado');
select pg_temp.sessao('fabi');
select is(pg_temp.recebidos(), 0, 'vencido some para quem recebeu');
select is(public.convite_responder(null::uuid, true)->>'status', 'nao_encontrado', 'id nulo: nao_encontrado');
select pg_temp.sessao('ana');
select is(pg_temp.convidar('bia')->>'status', 'ok', 'depois de vencer, cabe de novo');
-- O limite diário (20) conta todos os envios aceitos pelo servidor hoje.
select is((select count(*)::int from generate_series(1, 5) g where pg_temp.convidar('duda', pg_temp.snap('D' || g))->>'status' = 'ok'),
  1, 'só mais 1 envio cabe no dia');
select is(pg_temp.convidar('duda')->>'status', 'limite_diario', '21º envio do dia: limite_diario');
reset role;
select is((public.inbox_limpeza()->>'expirados')::int, 10, 'limpeza marca os vencidos como expirados');
select ok(not exists (select 1 from public.event_invites where estado = 'pendente' and expira_em <= now()), 'nenhum pendente vencido');

-- ── 7. Exclusão de conta: pendentes apagados, resolvidos anônimos ─────────────────────────────
select ok(exists (select 1 from public.event_invites where de_user = pg_temp.u('ana') and para_user = pg_temp.u('bia') and estado = 'aceito'), 'há um aceito ana→bia');
select ok(exists (select 1 from public.event_invites where de_user = pg_temp.u('ana') and para_user = pg_temp.u('duda') and estado = 'pendente'), 'há pendentes ana→duda');
delete from auth.users where id = pg_temp.u('ana');
select is((select count(*)::int from public.event_invites where estado = 'pendente' and (de_user is null or para_user is null)), 0,
  'conta excluída: pendentes apagados');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('duda') and payload->>'de' = pg_temp.u('ana')::text), 0,
  'sem notificações órfãs dos pendentes');
select ok(exists (select 1 from public.event_invites where de_user is null and para_user = pg_temp.u('bia') and estado = 'aceito'),
  'o aceito fica, anônimo');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('ana')), 0, 'as notificações dela caem em cascata');
set local role authenticated;
select pg_temp.sessao('bia');
select is(pg_temp.tipos(), '', 'avisos de quem saiu não aparecem');
reset role;
select ok((public.inbox_limpeza()->>'notificacoes')::int >= 0, 'limpeza apaga avisos de contas excluídas');
select is((select count(*)::int from public.notifications where payload->>'de' = pg_temp.u('ana')::text), 0, 'nenhum aviso órfão');

select * from finish();
rollback;
