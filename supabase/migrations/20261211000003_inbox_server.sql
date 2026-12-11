-- =============================================================================================
-- Notificações e convites (Prompt 20) — 3/3: limpeza do servidor (cron).
--
-- Chamada SÓ pelo cron (dono do banco) ou pela `service_role`. Nenhum EXECUTE para `anon` nem
-- `authenticated`. Push destas notificações: fica para uma etapa seguinte (a tabela `reminders`
-- do Prompt 19 só aceita os tipos 'tarefa', 'habito' e 'teste'; enfileirar avisos exigiria mudar
-- esse CHECK, e objetos existentes não são alterados nesta etapa).
-- Reversão: supabase/rollback/20261211000003_inbox_server.down.sql (a primeira a reverter).
-- =============================================================================================

-- Diária:
--   * convites pendentes vencidos → 'expirado' (recusados continuam 'recusado': quem convidou já
--     os vê como 'expirado' pela mesma regra de data);
--   * notificações com mais de 90 dias, ou de pessoas que excluíram a conta → apagadas;
--   * convites com mais de 90 dias depois de vencidos ou respondidos → apagados.
-- Devolve quantas linhas mudaram em cada passo.
create function public.inbox_limpeza()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  expirados integer;
  avisos integer;
  orfaos integer;
  convites integer;
begin
  update public.event_invites set estado = 'expirado', respondido_em = now()
    where estado = 'pendente' and expira_em <= now();
  get diagnostics expirados = row_count;
  delete from public.notifications where criada_em < now() - interval '90 days';
  get diagnostics avisos = row_count;
  delete from public.notifications n
    where not exists (
      select 1 from auth.users u where u.id::text = n.payload ->> 'de'
    );
  get diagnostics orfaos = row_count;
  delete from public.event_invites
    where greatest(expira_em, coalesce(respondido_em, expira_em)) < now() - interval '90 days';
  get diagnostics convites = row_count;
  return jsonb_build_object(
    'expirados', expirados, 'notificacoes', avisos + orfaos, 'convites', convites
  );
end;
$$;

revoke execute on function public.inbox_limpeza() from public, anon, authenticated;
grant execute on function public.inbox_limpeza() to service_role;

-- ── Cron (EXEMPLO; não roda nesta migração) ───────────────────────────────────────────────────
-- Com pg_cron ligado (docs/push-setup.md, passo 4), o dono cria o job pelo SQL Editor:
--
-- select cron.schedule('daily-inbox-cleanup', '23 6 * * *', $cron$ select public.inbox_limpeza(); $cron$);
