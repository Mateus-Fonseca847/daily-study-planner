-- Reverte 20261207000001_push_tables.sql (a última dos lembretes, depois da 3 e da 2). Apaga SÓ
-- o que é dos lembretes push: dispositivos, preferências de notificação, lembretes e contadores.
-- `user_data`, `delete_my_account()` e o perfil social não são tocados.
drop function if exists public.push_fim_do_silencio(public.notification_prefs, timestamptz);
drop function if exists public.push_prefs_de(uuid);
drop function if exists public.push_rate_hit(text, interval, integer);
drop table if exists public.reminders;
drop table if exists public.push_rate_limits;
drop table if exists public.notification_prefs;
drop table if exists public.push_subscriptions;
