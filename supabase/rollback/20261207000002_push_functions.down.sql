-- Reverte 20261207000002_push_functions.sql (depois da 3).
drop function if exists public.prefs_salvar(jsonb);
drop function if exists public.push_agendar_teste(uuid);
drop function if exists public.lembretes_limpar_todos();
drop function if exists public.lembretes_sincronizar(jsonb);
drop function if exists public.push_lote_validos(jsonb, public.notification_prefs);
drop function if exists public.push_lote_itens(jsonb, boolean);
drop function if exists public.push_remover_dispositivo(uuid);
drop function if exists public.push_registrar_dispositivo(text, text, text, text);
