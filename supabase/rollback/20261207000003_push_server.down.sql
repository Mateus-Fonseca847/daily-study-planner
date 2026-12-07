-- Reverte 20261207000003_push_server.sql (a primeira dos lembretes a reverter).
-- Antes, no SQL Editor, desligue os jobs do cron (docs/push-setup.md, passo 10):
--   select cron.unschedule('daily-send-due-reminders');
--   select cron.unschedule('daily-push-cleanup');
drop function if exists public.push_limpeza();
drop function if exists public.lembretes_registrar_resultado(jsonb);
drop function if exists public.lembretes_coletar_vencidos(integer);
