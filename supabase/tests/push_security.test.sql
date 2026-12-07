-- Testes dos lembretes push (pgTAP). Rodam no Supabase LOCAL (`supabase test db`), nunca em
-- produção. Contas: ana e caio (com dispositivo), bia (sem dispositivo), duda (para a cascata).
-- Cada “sessão” troca o papel para `authenticated` (ou `anon`/`service_role`) com o `sub` do JWT.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select no_plan();

create temp table ids (nome text primary key, id uuid not null);
grant select on ids to authenticated, anon, service_role;

create function pg_temp.u(n text) returns uuid language sql stable as $$
  select id from pg_temp.ids where nome = n;
$$;
create function pg_temp.sessao(n text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.conta(n text) returns uuid language plpgsql as $$
declare novo uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role) values (novo, n || '@t.local', 'authenticated', 'authenticated');
  insert into pg_temp.ids values (n, novo);
  return novo;
end $$;
-- Chaves no formato do navegador (base64url): p256dh = 65 bytes, auth = 16 bytes.
create function pg_temp.registrar(endpoint text, rotulo text default 'Chrome no Windows') returns jsonb language sql as $$
  select public.push_registrar_dispositivo(endpoint, 'B' || repeat('a', 86), repeat('b', 22), rotulo);
$$;
-- Item de lote: tarefa `n` daqui a `min` minutos.
create function pg_temp.item(n text, min integer, tipo text default 'tarefa') returns jsonb language sql as $$
  select jsonb_build_object(
    'id', case when tipo = 'tarefa' then 'tarefa:' || n || '@2026-12-07:15' else 'habito:' || n || ':2026-12-07' end,
    'tipo', tipo,
    'quando', now() + make_interval(mins => min),
    'titulo', 'Título ' || n,
    'detalhe', 'Começa às 14:00',
    'url', '/calendario?visao=dia&data=2026-12-07');
$$;
create function pg_temp.lote(geracao uuid, final boolean, variadic itens jsonb[]) returns jsonb language sql as $$
  select public.lembretes_sincronizar(jsonb_build_object(
    'geracao', geracao, 'final', final, 'itens', to_jsonb(itens)));
$$;
-- `qtd` tarefas a partir de `de`, numa só chamada.
create function pg_temp.lote_n(geracao uuid, final boolean, de integer, qtd integer) returns jsonb language sql as $$
  select public.lembretes_sincronizar(jsonb_build_object(
    'geracao', geracao, 'final', final,
    'itens', (select jsonb_agg(pg_temp.item('t' || g, 10 + g)) from generate_series(de, de + qtd - 1) g)));
$$;
create function pg_temp.pendentes() returns integer language sql as $$
  select count(r.id)::integer from public.reminders r where r.status = 'pendente';
$$;
grant execute on function pg_temp.u(text), pg_temp.sessao(text), pg_temp.registrar(text, text),
  pg_temp.item(text, integer, text), pg_temp.lote(uuid, boolean, jsonb[]),
  pg_temp.lote_n(uuid, boolean, integer, integer), pg_temp.pendentes()
  to authenticated, anon, service_role;

select pg_temp.conta('ana');
select pg_temp.conta('bia');
select pg_temp.conta('caio');
select pg_temp.conta('duda');

-- ── 1. Escrita direta rejeitada; leitura só das colunas liberadas ─────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select throws_ok(format($$ insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label)
  values (%L, 'https://push.example/x1234567890', 'B' || repeat('a', 86), repeat('b', 22), 'x') $$, pg_temp.u('ana')),
  '42501', null, 'sem insert direto de dispositivo');
select throws_ok(format($$ insert into public.reminders (user_id, id, kind, fire_at, detail, url)
  values (%L, 'tarefa:x@2026-12-07:0', 'tarefa', now(), 'x', '/tarefas') $$, pg_temp.u('ana')),
  '42501', null, 'sem insert direto de lembrete');
select throws_ok($$ update public.reminders set status = 'pendente' $$, '42501', null, 'sem update direto de lembrete');
select throws_ok($$ delete from public.reminders $$, '42501', null, 'sem delete direto de lembrete');
select throws_ok(format($$ insert into public.notification_prefs (user_id) values (%L) $$, pg_temp.u('ana')),
  '42501', null, 'sem insert direto de preferências');
select throws_ok($$ update public.notification_prefs set mostrar_titulo = true $$, '42501', null, 'sem update direto de preferências');
select throws_ok($$ select endpoint from public.push_subscriptions $$, '42501', null, 'o endereço de entrega não volta ao cliente');
select throws_ok($$ select auth from public.push_subscriptions $$, '42501', null, 'as chaves não voltam ao cliente');
select throws_ok($$ select title from public.reminders $$, '42501', null, 'o título guardado não volta ao cliente');
select throws_ok($$ select count(*) from public.push_rate_limits $$, '42501', null, 'contadores ilegíveis');
select throws_ok($$ select public.push_rate_hit('x', interval '1 minute', 1) $$, '42501', null, 'limite de taxa interno');
select throws_ok($$ select public.lembretes_coletar_vencidos(10) $$, '42501', null, 'o app não coleta vencidos');
select throws_ok($$ select public.lembretes_registrar_resultado('{}') $$, '42501', null, 'o app não registra entregas');
select throws_ok($$ select public.push_limpeza() $$, '42501', null, 'o app não roda a limpeza');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select pg_temp.registrar('https://push.example/sem-login-123') $$, '42501', 'push:sem_login', 'sem login não registra');
reset role;

set local role anon;
select throws_ok($$ select pg_temp.registrar('https://push.example/anon-12345678') $$, '42501', null, 'anônimo não registra');
select throws_ok($$ select public.lembretes_sincronizar('{}') $$, '42501', null, 'anônimo não sincroniza');
select throws_ok($$ select public.prefs_salvar('{}') $$, '42501', null, 'anônimo não salva preferências');
reset role;

-- ── 2. Dispositivos e isolamento ──────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.registrar('https://push.example/ana-chrome-1')->>'status', 'ok', 'registra o dispositivo');
select is(pg_temp.registrar('https://push.example/ana-chrome-1')->>'id',
  (select s.id::text from public.push_subscriptions s), 'registrar de novo é idempotente (mesmo id)');
select is(pg_temp.registrar('http://push.example/inseguro-123')->>'status', 'invalido', 'só https');
select is(public.push_registrar_dispositivo('https://push.example/curto-123456', 'curta', repeat('b', 22), 'x')->>'status',
  'invalido', 'chave fora do formato');
select is((select count(s.id)::integer from public.push_subscriptions s), 1, 'ana vê o próprio dispositivo');
select is((select s.label from public.push_subscriptions s), 'Chrome no Windows', 'com o rótulo');

select pg_temp.sessao('caio');
select is(pg_temp.registrar('https://push.example/caio-firefox-1', 'Firefox no Linux')->>'status', 'ok', 'caio registra');
select is((select count(s.id)::integer from public.push_subscriptions s), 1, 'caio vê só o dele');
select is(pg_temp.registrar('https://push.example/compartilhado-1')->>'status', 'ok', 'caio registra outro navegador');

select pg_temp.sessao('ana');
select is(pg_temp.registrar('https://push.example/compartilhado-1', 'Edge no Windows')->>'status', 'ok',
  'o mesmo navegador numa conta nova');
reset role;
select is((select u.nome from public.push_subscriptions s join pg_temp.ids u on u.id = s.user_id
  where s.endpoint = 'https://push.example/compartilhado-1'), 'ana', 'a assinatura passa para a conta nova');
set local role authenticated;
select pg_temp.sessao('ana');
select is(pg_temp.registrar('https://push.example/ana-tablet-1', 'Tablet')->>'status', 'ok', 'ana registra um terceiro');
select is(public.push_remover_dispositivo((select s.id from public.push_subscriptions s where s.label = 'Tablet')),
  'ok', 'remove um dispositivo');
select is((select count(s.id)::integer from public.push_subscriptions s), 2, 'sobram os outros dois');
select is(public.push_remover_dispositivo(gen_random_uuid()), 'ok', 'remover o que não existe é idempotente');

-- ── 3. Sincronizar: sem dispositivo, idempotência, horizonte, formato, teto ────────────────────
select pg_temp.sessao('bia');
select is(pg_temp.lote(gen_random_uuid(), true, pg_temp.item('b1', 60))->>'status', 'sem_dispositivo',
  'sem dispositivo nada é guardado');

select pg_temp.sessao('ana');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000001', true,
  pg_temp.item('a1', 60), pg_temp.item('h1', 120, 'habito')),
  '{"status":"ok","gravados":2,"ignorados":0,"removidos":0}'::jsonb, 'publica dois lembretes');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000001', true,
  pg_temp.item('a1', 60), pg_temp.item('h1', 120, 'habito'))->>'status', 'ok', 'publicar de novo');
select is(pg_temp.pendentes(), 2, 'idempotente: continuam dois');
select is((select array_agg(r.id order by r.id) from public.reminders r),
  array['habito:h1:2026-12-07', 'tarefa:a1@2026-12-07:15'], 'ids determinísticos');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000001', false,
  pg_temp.item('passado', -5), pg_temp.item('longe', 31 * 24 * 60))->>'ignorados', '2',
  'o que já passou e o que está além de 30 dias são ignorados');
select is(pg_temp.pendentes(), 2, 'e não são gravados');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', gen_random_uuid(), 'itens',
  jsonb_build_array(pg_temp.item('a2', 60) || '{"id":"tarefa:../../x"}')))->>'status', 'invalido', 'id fora do formato');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', gen_random_uuid(), 'itens',
  jsonb_build_array(pg_temp.item('a2', 60) || '{"quando":"amanhã"}')))->>'status', 'invalido', 'data ilegível');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', gen_random_uuid(), 'itens',
  jsonb_build_array(pg_temp.item('a2', 60) || '{"url":"https://evil.example"}')))->>'status', 'invalido', 'destino externo');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', gen_random_uuid(), 'itens',
  jsonb_build_array(pg_temp.item('a2', 60) || '{"tipo":"teste"}')))->>'status', 'invalido', 'o app não cria teste por aqui');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', gen_random_uuid(), 'itens',
  jsonb_build_array(pg_temp.item('a2', 60), pg_temp.item('a2', 60))))->>'status', 'invalido', 'ids repetidos no lote');
select is(public.lembretes_sincronizar(jsonb_build_object('geracao', 'x', 'itens', '[]'::jsonb))->>'status',
  'invalido', 'geração inválida');
select is(pg_temp.lote_n(gen_random_uuid(), false, 1, 101)->>'status', 'invalido', 'no máximo 100 por chamada');
select is(pg_temp.pendentes(), 2, 'lotes inválidos não gravam nada');

-- Teto de 300 por publicação.
select is(pg_temp.lote_n('00000000-0000-4000-8000-000000000002', false, 1, 100)->>'status', 'ok', 'lote 1/3');
select is(pg_temp.lote_n('00000000-0000-4000-8000-000000000002', false, 101, 100)->>'status', 'ok', 'lote 2/3');
select is(pg_temp.lote_n('00000000-0000-4000-8000-000000000002', false, 201, 100)->>'status', 'ok', 'lote 3/3');
select is(pg_temp.lote_n('00000000-0000-4000-8000-000000000002', false, 301, 1)->>'status', 'limite', 'o 301º passa do teto');
select is(pg_temp.lote_n('00000000-0000-4000-8000-000000000002', false, 201, 100)->>'status', 'ok',
  'reenviar o mesmo lote não conta em dobro');
select is(pg_temp.pendentes(), 302, 'a geração antiga fica até a publicação nova terminar');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000003', true, pg_temp.item('a1', 60))->>'removidos', '301',
  'a última chamada apaga os órfãos de outras gerações');
select is(pg_temp.pendentes(), 1, 'sobra só o publicado agora');

-- Título: só guardado com “Mostrar o título”; esconder apaga os guardados.
reset role;
select is((select r.title from public.reminders r where r.id = 'tarefa:a1@2026-12-07:15'), null,
  'sem “Mostrar o título” (padrão), o título não é guardado');
set local role authenticated;
select pg_temp.sessao('ana');
select is(public.prefs_salvar('{"mostrar_titulo": true}'), 'ok', 'liga “Mostrar o título”');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000003', true, pg_temp.item('a1', 60))->>'status', 'ok', 'republica');
reset role;
select is((select r.title from public.reminders r where r.id = 'tarefa:a1@2026-12-07:15'), 'Título a1', 'agora guarda o título');
set local role authenticated;
select pg_temp.sessao('ana');
select is(public.prefs_salvar('{"mostrar_titulo": false}'), 'ok', 'desliga');
reset role;
select is((select count(*)::integer from public.reminders r where r.title is not null), 0, 'os títulos guardados somem');

-- ── 4. Preferências ───────────────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.sessao('ana');
select is(public.prefs_salvar('{"fuso": "Lua/Base"}'), 'invalido', 'fuso desconhecido');
select is(public.prefs_salvar('{"silencio_inicio": "22:00"}'), 'invalido', 'silêncio precisa de início e fim');
select is(public.prefs_salvar('{"silencio_inicio": "22:00", "silencio_fim": "22:00"}'), 'invalido', 'início ≠ fim');
select is(public.prefs_salvar('{"hora_dia_inteiro": "25:00"}'), 'invalido', 'hora inválida');
select is(public.prefs_salvar('{"tarefas": "sim"}'), 'invalido', 'tipo errado');
select is(public.prefs_salvar('{"silencio_inicio": "22:00", "silencio_fim": "07:00", "fuso": "America/Sao_Paulo", "hora_dia_inteiro": "08:30"}'),
  'ok', 'salva silêncio, fuso e hora de dia inteiro');
select is((select p.silencio_inicio::text || '-' || p.silencio_fim::text || ' ' || p.hora_dia_inteiro::text from public.notification_prefs p),
  '22:00:00-07:00:00 08:30:00', 'lê as próprias preferências');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000004', true, pg_temp.item('a1', 60), pg_temp.item('h1', 90, 'habito'))->>'gravados',
  '2', 'tarefa e hábito publicados');
select is(public.prefs_salvar('{"habitos": false}'), 'ok', 'desliga a categoria hábitos');
select is((select array_agg(r.kind) from public.reminders r where r.status = 'pendente'), array['tarefa'],
  'os pendentes de hábito somem');
select is(pg_temp.lote('00000000-0000-4000-8000-000000000004', true, pg_temp.item('h1', 90, 'habito'))->>'ignorados',
  '1', 'e hábitos novos são ignorados');
select is(public.prefs_salvar('{"habitos": true, "silencio_inicio": null, "silencio_fim": null}'), 'ok', 'religa e tira o silêncio');
select pg_temp.sessao('bia');
select is((select count(*)::integer from public.notification_prefs), 0, 'bia não vê as preferências de ana');
select is((select count(r.id)::integer from public.reminders r), 0, 'nem os lembretes');
select is((select count(s.id)::integer from public.push_subscriptions s), 0, 'nem os dispositivos');
reset role;

-- ── 5. Silêncio: fim calculado no fuso da pessoa ──────────────────────────────────────────────
select is(public.push_fim_do_silencio(row(null, true, true, false, '22:00', '07:00', 'America/Sao_Paulo', '09:00', now())::notification_prefs,
  '2026-12-07 23:30-03'), '2026-12-08 07:00-03'::timestamptz, 'silêncio que atravessa a meia-noite (noite)');
select is(public.push_fim_do_silencio(row(null, true, true, false, '22:00', '07:00', 'America/Sao_Paulo', '09:00', now())::notification_prefs,
  '2026-12-08 03:00-03'), '2026-12-08 07:00-03'::timestamptz, 'silêncio que atravessa a meia-noite (madrugada)');
select is(public.push_fim_do_silencio(row(null, true, true, false, '22:00', '07:00', 'America/Sao_Paulo', '09:00', now())::notification_prefs,
  '2026-12-07 12:00-03'), null, 'fora do silêncio: não adia');
select is(public.push_fim_do_silencio(row(null, true, true, false, '01:00', '03:30', 'America/New_York', '09:00', now())::notification_prefs,
  '2026-03-08 01:30-05'), '2026-03-08 03:30-04'::timestamptz, 'início do horário de verão (a hora local salta)');

-- ── 6. Coletar vencidos (service_role) ────────────────────────────────────────────────────────
-- Cenário montado direto (o app nunca publica no passado).
delete from public.reminders;
insert into public.reminders (user_id, id, kind, fire_at, title, detail, url) values
  (pg_temp.u('ana'), 'tarefa:vence@2026-12-07:0', 'tarefa', now() - interval '1 minute', 'Lista 3', 'Começa às 14:00', '/tarefas'),
  (pg_temp.u('ana'), 'tarefa:atrasada@2026-12-07:0', 'tarefa', now() - interval '20 minutes', null, 'Começa às 13:40', '/tarefas'),
  (pg_temp.u('ana'), 'habito:futuro:2026-12-07', 'habito', now() + interval '1 hour', null, 'Ler às 15:00', '/habitos'),
  (pg_temp.u('bia'), 'tarefa:semdisp@2026-12-07:0', 'tarefa', now(), null, 'Começa agora', '/tarefas'),
  (pg_temp.u('caio'), 'habito:silencio:2026-12-07', 'habito', now() - interval '2 minutes', null, 'Água', '/habitos');
-- Caio está em silêncio agora (no fuso UTC, de 1 h atrás até 1 h à frente).
insert into public.notification_prefs (user_id, silencio_inicio, silencio_fim, fuso) values (
  pg_temp.u('caio'),
  ((now() at time zone 'UTC') - interval '1 hour')::time,
  ((now() at time zone 'UTC') + interval '1 hour')::time,
  'UTC')
on conflict (user_id) do update set
  silencio_inicio = excluded.silencio_inicio, silencio_fim = excluded.silencio_fim, fuso = excluded.fuso;

set local role service_role;
create temp table coleta as select public.lembretes_coletar_vencidos(100) as j;
select is(jsonb_array_length((select j from coleta)), 1, 'entrega só o que venceu, no prazo e fora do silêncio');
select is((select j->0->>'id' from coleta), 'tarefa:vence@2026-12-07:0', 'o lembrete certo');
select is((select j->0->>'titulo' from coleta), null, 'sem “Mostrar o título”, o título não sai');
select is((select jsonb_array_length(j->0->'dispositivos') from coleta), 2, 'para todos os dispositivos da pessoa');
select ok((select j->0->'dispositivos'->0 ? 'endpoint' and j->0->'dispositivos'->0 ? 'p256dh' from coleta), 'com endereço e chaves');
select is(public.lembretes_coletar_vencidos(100), '[]'::jsonb, 'rodar de novo não entrega de novo');
reset role;
select is((select r.status || '/' || coalesce(r.failure, '') from public.reminders r where r.id = 'tarefa:vence@2026-12-07:0'),
  'enviado/', 'marcado como enviado');
select is((select r.status || '/' || r.failure from public.reminders r where r.id = 'tarefa:atrasada@2026-12-07:0'),
  'falhou/atrasado', 'mais de 15 min de atraso: falhou');
select is((select r.status || '/' || r.failure from public.reminders r where r.id = 'tarefa:semdisp@2026-12-07:0'),
  'falhou/sem_dispositivo', 'sem dispositivo: falhou');
select is((select r.status from public.reminders r where r.id = 'habito:futuro:2026-12-07'), 'pendente', 'o futuro espera');
select is((select r.status from public.reminders r where r.id = 'habito:silencio:2026-12-07'), 'pendente',
  'no silêncio: continua pendente');
select ok((select r.fire_at > now() and r.fire_at <= now() + interval '1 hour' from public.reminders r where r.id = 'habito:silencio:2026-12-07'),
  'para o fim do silêncio');
select ok(pg_get_functiondef('public.lembretes_coletar_vencidos(integer)'::regprocedure) ~* 'for update skip locked',
  'coleta com for update skip locked (execuções simultâneas não pegam o mesmo lembrete)');
select is(public.lembretes_coletar_vencidos(0), '[]'::jsonb, 'limite mínimo de 1 (nada vencido sobrando)');

-- Resultado: expirado apaga a assinatura; falha total marca o lembrete.
set local role service_role;
select lives_ok(format($$ select public.lembretes_registrar_resultado(jsonb_build_object(
  'entregues', jsonb_build_array(%L),
  'expirados', jsonb_build_array(%L),
  'falhas', jsonb_build_array(jsonb_build_object('usuario', %L, 'id', 'tarefa:vence@2026-12-07:0')))) $$,
  (select s.id from public.push_subscriptions s where s.endpoint = 'https://push.example/compartilhado-1'),
  (select s.id from public.push_subscriptions s where s.endpoint = 'https://push.example/ana-chrome-1'),
  pg_temp.u('ana')), 'registra o resultado das entregas');
reset role;
select is((select count(*)::integer from public.push_subscriptions s where s.endpoint = 'https://push.example/ana-chrome-1'),
  0, '404/410: a assinatura expirada é apagada');
select ok((select s.last_success_at is not null from public.push_subscriptions s where s.endpoint = 'https://push.example/compartilhado-1'),
  'a entregue ganha last_success_at');
select is((select r.status || '/' || r.failure from public.reminders r where r.id = 'tarefa:vence@2026-12-07:0'),
  'falhou/entrega', 'nenhum dispositivo recebeu: falhou');

-- Teste de notificação: só para o dispositivo escolhido.
create temp table disp_ana as
  select s.id from public.push_subscriptions s where s.user_id = pg_temp.u('ana') limit 1;
grant select on disp_ana to authenticated;
set local role authenticated;
select pg_temp.sessao('ana');
select is(public.push_agendar_teste((select d.id from disp_ana d)), 'ok', 'agenda o teste');
select pg_temp.sessao('bia');
select is(public.push_agendar_teste((select d.id from disp_ana d)), 'nao_encontrado',
  'não agenda teste no dispositivo de outra pessoa');
reset role;
set local role service_role;
select is((select jsonb_array_length(e->'dispositivos') || ' ' || (e->>'titulo') from jsonb_array_elements(public.lembretes_coletar_vencidos(10)) e),
  '1 Notificação de teste', 'o teste sai só para aquele dispositivo, com título');
reset role;

-- ── 7. Limpar tudo, remover o último dispositivo, limpeza e cascata ───────────────────────────
set local role authenticated;
select pg_temp.sessao('caio');
select is(public.lembretes_limpar_todos(), 'ok', 'caio limpa os lembretes');
select is((select count(r.id)::integer from public.reminders r), 0, 'nenhum lembrete de caio');
select is(pg_temp.lote(gen_random_uuid(), true, pg_temp.item('c1', 60))->>'status', 'ok', 'publica de novo');
select is(public.push_remover_dispositivo((select s.id from public.push_subscriptions s limit 1)), 'ok', 'remove o último dispositivo');
select is((select count(r.id)::integer from public.reminders r), 0, 'sem dispositivo, os lembretes somem');
reset role;

insert into public.reminders (user_id, id, kind, fire_at, detail, url, status, failure, updated_at) values
  (pg_temp.u('ana'), 'tarefa:velho@2026-11-01:0', 'tarefa', now() - interval '9 days', 'x', '/tarefas', 'falhou', 'atrasado', now() - interval '8 days'),
  (pg_temp.u('ana'), 'tarefa:esquecido@2026-12-01:0', 'tarefa', now() - interval '2 days', 'x', '/tarefas', 'pendente', null, now() - interval '2 days');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label, last_seen_at) values
  (pg_temp.u('duda'), 'https://push.example/duda-antigo-1', 'B' || repeat('a', 86), repeat('b', 22), 'Antigo', now() - interval '91 days');
insert into public.push_rate_limits (user_id, action, window_start, count) values
  (pg_temp.u('ana'), 'velho', now() - interval '3 days', 1);
set local role service_role;
select ok((public.push_limpeza()->>'lembretes')::integer >= 2, 'a limpeza roda');
reset role;
select is((select count(*)::integer from public.reminders r where r.id in ('tarefa:velho@2026-11-01:0', 'tarefa:esquecido@2026-12-01:0')),
  0, 'apaga falhas antigas e pendentes esquecidos');
select is((select count(*)::integer from public.push_subscriptions s where s.label = 'Antigo'), 0, 'apaga dispositivos sem uso há 90 dias');
select is((select count(*)::integer from public.push_rate_limits r where r.action = 'velho'), 0, 'apaga contadores antigos');

-- Excluir a conta leva tudo em cascata.
insert into public.notification_prefs (user_id) values (pg_temp.u('duda'));
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, label) values
  (pg_temp.u('duda'), 'https://push.example/duda-novo-12', 'B' || repeat('a', 86), repeat('b', 22), 'Novo');
insert into public.reminders (user_id, id, kind, fire_at, detail, url) values
  (pg_temp.u('duda'), 'tarefa:d1@2026-12-07:0', 'tarefa', now() + interval '1 hour', 'x', '/tarefas');
delete from auth.users where id = pg_temp.u('duda');
select is((select count(*)::integer from public.push_subscriptions s where s.user_id = pg_temp.u('duda')), 0, 'conta excluída: sem dispositivos');
select is((select count(*)::integer from public.notification_prefs p where p.user_id = pg_temp.u('duda')), 0, 'conta excluída: sem preferências');
select is((select count(*)::integer from public.reminders r where r.user_id = pg_temp.u('duda')), 0, 'conta excluída: sem lembretes');

select * from finish();
rollback;
