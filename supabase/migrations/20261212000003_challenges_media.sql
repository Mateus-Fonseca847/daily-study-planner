-- =============================================================================================
-- Desafios em grupo (Prompt 22) — 3/3: bucket privado `challenge-media`.
--
-- Bucket NOVO (o `avatars` e as políticas dele não mudam). Privado (só com token), até 400 KB,
-- só image/webp (o app recodifica toda foto em WebP de até 1080 px, sem EXIF). Caminhos:
--   {desafio}/capa.webp                 capa; só quem criou envia, troca e apaga
--   {desafio}/{autor}/{aaaa-mm-dd}.webp foto do registro; só o autor, com o registro do dia
-- Leitura: só participantes ATIVOS do desafio, e a foto de um registro só enquanto o post existe
-- e não há bloqueio entre quem lê e o autor (o autor e quem criou leem o que enviaram). O app pede links assinados curtos (120 s).
-- Reversão: supabase/rollback/20261212000003_challenges_media.down.sql (rode primeiro).
-- =============================================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('challenge-media', 'challenge-media', false, 409600, array['image/webp'])
on conflict (id) do nothing;

-- Partes de um caminho válido: {desafio, autor (null na capa), dia (null na capa)}; null se o
-- caminho não segue o formato.
create function public.desafio_midia_partes(objeto text, out desafio uuid, out autor uuid, out dia date)
language plpgsql
immutable
set search_path = ''
as $$
declare
  uuid_re text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  if objeto ~ ('^' || uuid_re || '/capa\.webp$') then
    desafio := split_part(objeto, '/', 1)::uuid;
  elsif objeto ~ ('^' || uuid_re || '/' || uuid_re || '/[0-9]{4}-[0-9]{2}-[0-9]{2}\.webp$') then
    desafio := split_part(objeto, '/', 1)::uuid;
    autor := split_part(objeto, '/', 2)::uuid;
    dia := left(split_part(objeto, '/', 3), 10)::date;
  end if;
exception when others then
  desafio := null; autor := null; dia := null;
end;
$$;

-- Pode a pessoa logada LER este objeto? Só responde sobre auth.uid().
create function public.desafio_pode_ver_midia(objeto text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  x record;
begin
  if uid is null or objeto is null then
    return false;
  end if;
  x := public.desafio_midia_partes(objeto);
  if x.desafio is null or not public.desafio_ativo(x.desafio, uid) then
    return false;
  end if;
  if x.autor is null then
    return exists (select 1 from public.challenges c
                   where c.id = x.desafio and (c.capa or c.criador = uid));
  end if;
  if x.autor = uid then
    return true; -- o autor lê a própria foto (o envio do Storage relê o objeto antes do post)
  end if;
  return exists (
    select 1 from public.challenge_posts p
    where p.challenge_id = x.desafio and p.user_id = x.autor and p.foto = objeto
  ) and not exists (
    select 1 from public.blocks k
    where (k.blocker = uid and k.blocked = x.autor) or (k.blocker = x.autor and k.blocked = uid)
  );
end;
$$;

-- Pode a pessoa logada ENVIAR (ou trocar) este objeto?
create function public.desafio_pode_enviar_midia(objeto text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  x record;
begin
  if uid is null or objeto is null or not public.social_perfil_utilizavel(uid) then
    return false;
  end if;
  x := public.desafio_midia_partes(objeto);
  if x.desafio is null then
    return false;
  end if;
  if x.autor is null then
    return exists (select 1 from public.challenges c
                   where c.id = x.desafio and c.criador = uid and c.encerrado_em is null);
  end if;
  return x.autor = uid and exists (
    select 1 from public.challenge_checkins k
    where k.challenge_id = x.desafio and k.user_id = uid and k.dia = x.dia
  ) and public.desafio_ativo(x.desafio, uid);
end;
$$;

-- Pode a pessoa logada APAGAR este objeto? (a própria foto, ou a capa de um desafio seu)
create function public.desafio_pode_apagar_midia(objeto text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  x record;
begin
  if uid is null or objeto is null then
    return false;
  end if;
  x := public.desafio_midia_partes(objeto);
  if x.desafio is null then
    return false;
  end if;
  if x.autor is null then
    return exists (select 1 from public.challenges c where c.id = x.desafio and c.criador = uid);
  end if;
  return x.autor = uid;
end;
$$;

revoke execute on function public.desafio_midia_partes(text) from public, anon, authenticated;
revoke execute on function public.desafio_pode_ver_midia(text) from public, anon;
revoke execute on function public.desafio_pode_enviar_midia(text) from public, anon;
revoke execute on function public.desafio_pode_apagar_midia(text) from public, anon;
grant execute on function public.desafio_pode_ver_midia(text) to authenticated;
grant execute on function public.desafio_pode_enviar_midia(text) to authenticated;
grant execute on function public.desafio_pode_apagar_midia(text) to authenticated;

create policy "challenge-media: participantes leem" on storage.objects
  for select to authenticated
  using (bucket_id = 'challenge-media' and public.desafio_pode_ver_midia(name));

create policy "challenge-media: autor envia" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'challenge-media' and public.desafio_pode_enviar_midia(name));

create policy "challenge-media: autor troca" on storage.objects
  for update to authenticated
  using (bucket_id = 'challenge-media' and public.desafio_pode_enviar_midia(name))
  with check (bucket_id = 'challenge-media' and public.desafio_pode_enviar_midia(name));

create policy "challenge-media: autor apaga" on storage.objects
  for delete to authenticated
  using (bucket_id = 'challenge-media' and public.desafio_pode_apagar_midia(name));
