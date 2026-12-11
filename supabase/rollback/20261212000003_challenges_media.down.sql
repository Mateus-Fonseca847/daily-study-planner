-- Reverte 20261212000003_challenges_media.sql (a primeira dos desafios a reverter).
-- Esvazie o bucket antes pelo painel (Storage → challenge-media) ou pela API: o Storage não
-- deixa apagar objetos por SQL (o bucket só sai vazio). O bucket `avatars` e as políticas dele não são tocados.
drop policy if exists "challenge-media: participantes leem" on storage.objects;
drop policy if exists "challenge-media: autor envia" on storage.objects;
drop policy if exists "challenge-media: autor troca" on storage.objects;
drop policy if exists "challenge-media: autor apaga" on storage.objects;
drop function if exists public.desafio_pode_apagar_midia(text);
drop function if exists public.desafio_pode_enviar_midia(text);
drop function if exists public.desafio_pode_ver_midia(text);
drop function if exists public.desafio_midia_partes(text);
select set_config('storage.allow_delete_query', 'true', false);
delete from storage.buckets
  where id = 'challenge-media'
    and not exists (select 1 from storage.objects o where o.bucket_id = 'challenge-media');
