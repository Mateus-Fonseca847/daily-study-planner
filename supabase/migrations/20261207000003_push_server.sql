-- =============================================================================================
-- Lembretes push (Prompt 19) — 3/3: funções do servidor (Edge Function e cron).
--
-- Chamadas SÓ pela `service_role` (a Edge Function `send-due-reminders`) ou pelo cron (dono do
-- banco). Nenhum EXECUTE para `anon` nem `authenticated`.
-- Reversão: supabase/rollback/20261207000003_push_server.down.sql (a primeira a reverter).
-- =============================================================================================

-- Pega até `limite` lembretes vencidos (1 a 500; padrão 100) e devolve o que entregar.
-- `for update skip locked`: duas execuções simultâneas nunca pegam o mesmo lembrete.
-- Para cada um (em ordem de hora):
--   * mais de 15 min de atraso (cron parado, por exemplo) → 'falhou' ('atrasado'), não entrega;
--   * hora no silêncio da pessoa → adiado para o fim do silêncio (continua pendente);
--   * sem dispositivo → 'falhou' ('sem_dispositivo');
--   * senão → 'enviado' (no máximo uma entrega) e entra na resposta.
-- Resposta: [{usuario, id, tipo, titulo (null se a pessoa não mostra títulos), detalhe, url,
--             dispositivos: [{id, endpoint, p256dh, auth}]}].
create function public.lembretes_coletar_vencidos(limite integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(limite, 100), 1), 500);
  r public.reminders%rowtype;
  prefs public.notification_prefs;
  adiar timestamptz;
  dispositivos jsonb;
  saida jsonb := '[]'::jsonb;
begin
  for r in
    select * from public.reminders x
    where x.status = 'pendente' and x.fire_at <= now()
    order by x.fire_at
    limit lim
    for update skip locked
  loop
    if r.fire_at < now() - interval '15 minutes' then
      update public.reminders set status = 'falhou', failure = 'atrasado', updated_at = now()
        where user_id = r.user_id and id = r.id;
      continue;
    end if;

    prefs := public.push_prefs_de(r.user_id);
    if r.kind <> 'teste' then
      adiar := public.push_fim_do_silencio(prefs, now());
      if adiar is not null then
        update public.reminders set fire_at = adiar, updated_at = now()
          where user_id = r.user_id and id = r.id;
        continue;
      end if;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
      ) order by s.created_at), '[]'::jsonb)
      into dispositivos
    from public.push_subscriptions s
    where s.user_id = r.user_id and (r.subscription_id is null or s.id = r.subscription_id);
    if jsonb_array_length(dispositivos) = 0 then
      update public.reminders set status = 'falhou', failure = 'sem_dispositivo', updated_at = now()
        where user_id = r.user_id and id = r.id;
      continue;
    end if;

    update public.reminders set status = 'enviado', sent_at = now(), updated_at = now()
      where user_id = r.user_id and id = r.id;
    saida := saida || jsonb_build_array(jsonb_build_object(
      'usuario', r.user_id,
      'id', r.id,
      'tipo', r.kind,
      'titulo', case when r.kind = 'teste' or prefs.mostrar_titulo then r.title end,
      'detalhe', r.detail,
      'url', r.url,
      'dispositivos', dispositivos
    ));
  end loop;
  return saida;
end;
$$;

-- Resultado das entregas, informado pela Edge Function:
-- {entregues: [dispositivo], expirados: [dispositivo], falhas: [{usuario, id}]}
-- entregues → last_success_at; expirados (404/410 do serviço de push) → assinatura apagada;
-- falhas (nenhum dispositivo recebeu) → lembrete 'falhou' ('entrega').
create function public.lembretes_registrar_resultado(resultado jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.push_subscriptions s set last_success_at = now()
    where s.id in (
      select (v #>> '{}')::uuid from jsonb_array_elements(coalesce(resultado->'entregues', '[]')) v
    );
  delete from public.push_subscriptions s
    where s.id in (
      select (v #>> '{}')::uuid from jsonb_array_elements(coalesce(resultado->'expirados', '[]')) v
    );
  update public.reminders r set status = 'falhou', failure = 'entrega', updated_at = now()
    from jsonb_array_elements(coalesce(resultado->'falhas', '[]')) f
    where r.user_id = (f->>'usuario')::uuid and r.id = f->>'id' and r.status = 'enviado';
end;
$$;

-- Limpeza (cron diário): entregues e falhas com mais de 7 dias, pendentes esquecidos há mais
-- de 1 dia, dispositivos sem uso há 90 dias (e os lembretes de quem ficou sem nenhum) e
-- contadores de taxa antigos. Devolve quantas linhas saíram de cada tabela.
create function public.push_limpeza()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lembretes integer;
  orfaos integer;
  dispositivos integer;
  contadores integer;
begin
  delete from public.push_subscriptions where last_seen_at < now() - interval '90 days';
  get diagnostics dispositivos = row_count;
  delete from public.reminders r
    where (r.status <> 'pendente' and r.updated_at < now() - interval '7 days')
       or (r.status = 'pendente' and r.fire_at < now() - interval '1 day');
  get diagnostics lembretes = row_count;
  delete from public.reminders r
    where not exists (select 1 from public.push_subscriptions s where s.user_id = r.user_id);
  get diagnostics orfaos = row_count;
  delete from public.push_rate_limits where window_start < now() - interval '2 days';
  get diagnostics contadores = row_count;
  return jsonb_build_object(
    'lembretes', lembretes + orfaos, 'dispositivos', dispositivos, 'contadores', contadores
  );
end;
$$;

revoke execute on function public.lembretes_coletar_vencidos(integer) from public, anon, authenticated;
revoke execute on function public.lembretes_registrar_resultado(jsonb) from public, anon, authenticated;
revoke execute on function public.push_limpeza() from public, anon, authenticated;
grant execute on function public.lembretes_coletar_vencidos(integer) to service_role;
grant execute on function public.lembretes_registrar_resultado(jsonb) to service_role;
grant execute on function public.push_limpeza() to service_role;

-- ── Cron (EXEMPLO; não roda nesta migração) ───────────────────────────────────────────────────
-- O dono do projeto liga pg_cron e pg_net, guarda o segredo no Vault e cria os dois jobs pelo
-- SQL Editor (docs/push-setup.md, passos 4, 5 e 7). O segredo nunca fica no Git: é lido do Vault.
--
-- select vault.create_secret('<segredo-longo-aleatorio>', 'push_cron_secret');
--
-- select cron.schedule('daily-send-due-reminders', '* * * * *', $cron$
--   select net.http_post(
--     url := 'https://<ref-do-projeto>.supabase.co/functions/v1/send-due-reminders',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', (
--         select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'
--       )
--     ),
--     body := '{}'::jsonb,
--     timeout_milliseconds := 25000
--   );
-- $cron$);
--
-- select cron.schedule('daily-push-cleanup', '17 6 * * *', $cron$ select public.push_limpeza(); $cron$);
