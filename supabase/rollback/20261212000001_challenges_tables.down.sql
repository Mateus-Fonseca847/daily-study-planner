-- Reverte 20261212000001_challenges_tables.sql (a última dos desafios, depois da 3 e da 2).
-- Tira o gatilho novo de `profiles` (a tabela e as funções social_* ficam como estavam) e apaga
-- as tabelas dos desafios (registros e posts em cascata) e as auxiliares.
drop trigger if exists profiles_challenges_cleanup on public.profiles;
drop table if exists public.challenge_posts;
drop table if exists public.challenge_checkins;
drop table if exists public.challenge_members;
drop table if exists public.challenges;
drop function if exists public.desafio_on_profile_gone();
drop function if exists public.desafio_on_challenge_gone();
drop function if exists public.desafio_on_checkin_gone();
drop function if exists public.desafio_on_post_gone();
drop function if exists public.desafio_apagar_objeto(text);
drop function if exists public.desafio_ativos_de(uuid);
drop function if exists public.desafio_hoje(text);
drop function if exists public.desafio_bloqueio_com_membros(uuid, uuid);
drop function if exists public.desafio_amigos(uuid, uuid);
drop function if exists public.desafio_ativo(uuid, uuid);
