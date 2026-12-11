-- Reverte 20261211000003_inbox_server.sql (a primeira das notificações a reverter).
-- Antes, se o job foi criado: select cron.unschedule('daily-inbox-cleanup');
drop function if exists public.inbox_limpeza();
