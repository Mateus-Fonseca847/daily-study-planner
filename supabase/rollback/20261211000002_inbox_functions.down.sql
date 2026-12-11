-- Reverte 20261211000002_inbox_functions.sql (depois da 3). Só as funções das notificações e
-- dos convites; nada do perfil social, das amizades ou dos lembretes push.
drop function if exists public.notificacoes_prefs_salvar(boolean, boolean);
drop function if exists public.notificacoes_prefs_ler();
drop function if exists public.notificacoes_contar_nao_lidas();
drop function if exists public.notificacoes_apagar(bigint);
drop function if exists public.notificacoes_marcar_lidas(bigint[]);
drop function if exists public.notificacoes_listar(bigint, integer);
drop function if exists public.inbox_item(uuid, public.notifications);
drop function if exists public.convites_confirmar_materializados(uuid[]);
drop function if exists public.convites_aceitos_pendentes_de_materializar();
drop function if exists public.convites_listar();
drop function if exists public.convite_responder(uuid, boolean);
drop function if exists public.convite_cancelar(uuid);
drop function if exists public.convite_enviar(uuid, jsonb, text);
drop function if exists public.inbox_pessoa(uuid, uuid, boolean);
