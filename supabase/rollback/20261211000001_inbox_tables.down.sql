-- Reverte 20261211000001_inbox_tables.sql (a última das notificações, depois da 3 e da 2).
-- Tira os gatilhos novos de friend_requests e friendships (as tabelas e as funções social_* do
-- Prompt 16 ficam como estavam) e apaga as tabelas das notificações e dos convites.
-- Ordem: gatilhos, a função que usa o tipo da tabela, as tabelas e, por fim, as auxiliares
-- (o CHECK de event_invites depende de convite_instantaneo_valido).
drop trigger if exists friend_requests_inbox on public.friend_requests;
drop trigger if exists friend_requests_inbox_gone on public.friend_requests;
drop trigger if exists friendships_inbox on public.friendships;
drop function if exists public.convite_estado_visivel(public.event_invites, uuid);
drop table if exists public.notifications;
drop table if exists public.event_invites;
drop table if exists public.inbox_prefs;
drop function if exists public.convite_on_party_gone();
drop function if exists public.inbox_on_friendship();
drop function if exists public.inbox_on_friend_request_gone();
drop function if exists public.inbox_on_friend_request();
drop function if exists public.inbox_quer(uuid, text);
drop function if exists public.inbox_amigos_alcancaveis(uuid, uuid);
drop function if exists public.convite_instantaneo_valido(jsonb);
