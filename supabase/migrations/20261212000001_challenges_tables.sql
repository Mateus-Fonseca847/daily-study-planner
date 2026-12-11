-- =============================================================================================
-- Desafios em grupo (Prompt 22) — 1/3: tabelas, RLS, auxiliares e gatilhos.
--
-- Só ACRESCENTA: quatro tabelas novas, um gatilho NOVO em `profiles` (excluir o perfil social
-- tira a pessoa dos desafios) e gatilhos nas tabelas novas. Não altera tabelas, funções,
-- políticas nem buckets existentes (perfis, amizades, denúncias, notificações, push).
-- Pré-requisito: as migrações dos Prompts 15 e 16 (perfis, amizades, `social_rate_hit`).
-- Reversão: supabase/rollback/20261212000001_challenges_tables.down.sql (depois das 3 e 2).
--
-- Modelo: um desafio tem um período (7 a 90 dias) e de 2 a 20 participantes, todos amigos de
-- quem criou e da mesma faixa de idade. Cada participante vincula um hábito SEU (guardado só
-- como rótulo de texto: o hábito em si continua no aparelho). Os registros (check-ins) são um por
-- dia por pessoa; a pontuação é calculada daqui, nunca enviada pelo cliente. Cada registro pode
-- ter um post (foto opcional + legenda), visível só aos participantes.
-- =============================================================================================

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  -- Excluir a conta de quem criou apaga o desafio inteiro (ninguém mais o administraria).
  criador uuid not null references auth.users (id) on delete cascade,
  nome text not null constraint challenges_nome check (char_length(btrim(nome)) between 1 and 40),
  descricao text constraint challenges_descricao check (descricao is null or char_length(descricao) <= 280),
  habito text not null constraint challenges_habito check (char_length(btrim(habito)) between 1 and 60),
  inicio date not null,
  fim date not null,
  capa boolean not null default false,
  criado_em timestamptz not null default now(),
  encerrado_em timestamptz,
  constraint challenges_periodo check (fim - inicio + 1 between 7 and 90)
);
create index challenges_criador on public.challenges (criador, criado_em);

-- estado: 'convidado' (convite pendente) ou 'ativo'. Recusar, sair ou ser removido APAGA a linha
-- (e, em cascata, os registros e os posts da pessoa). `habito` = rótulo do hábito vinculado.
create table public.challenge_members (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  estado text not null default 'convidado'
    constraint challenge_members_estado check (estado in ('convidado', 'ativo')),
  habito text constraint challenge_members_habito check (
    habito is null or char_length(btrim(habito)) between 1 and 60
  ),
  convidado_em timestamptz not null default now(),
  entrou_em timestamptz,
  primary key (challenge_id, user_id),
  constraint challenge_members_ativo check ((estado = 'ativo') = (entrou_em is not null and habito is not null))
);
create index challenge_members_user on public.challenge_members (user_id, estado);

-- Um registro por dia por pessoa. `criado_em` desempata o ranking (quem chegou antes à marca).
create table public.challenge_checkins (
  challenge_id uuid not null,
  user_id uuid not null,
  dia date not null,
  criado_em timestamptz not null default now(),
  primary key (challenge_id, user_id, dia),
  foreign key (challenge_id, user_id)
    references public.challenge_members (challenge_id, user_id) on delete cascade
);

-- Post de um registro: foto opcional (caminho no bucket `challenge-media`) e legenda. No máximo
-- um por registro; apagar o registro (desmarcar o hábito) apaga o post e a foto.
create table public.challenge_posts (
  id bigint generated always as identity primary key,
  challenge_id uuid not null,
  user_id uuid not null,
  dia date not null,
  foto text constraint challenge_posts_foto check (foto is null or char_length(foto) <= 200),
  legenda text constraint challenge_posts_legenda check (legenda is null or char_length(legenda) <= 200),
  criado_em timestamptz not null default now(),
  unique (challenge_id, user_id, dia),
  foreign key (challenge_id, user_id, dia)
    references public.challenge_checkins (challenge_id, user_id, dia) on delete cascade,
  constraint challenge_posts_conteudo check (foto is not null or legenda is not null)
);
create index challenge_posts_feed on public.challenge_posts (challenge_id, id desc);

-- ── RLS ───────────────────────────────────────────────────────────────────────────────────────
-- Nenhum privilégio de tabela para o cliente: tudo pelas funções da migração 2 (elas escondem
-- convites, bloqueios e pessoas que não se alcançam). As políticas abaixo são a segunda trava,
-- caso um GRANT seja dado por engano: só participantes ativos leem o próprio desafio.
alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;
alter table public.challenge_checkins enable row level security;
alter table public.challenge_posts enable row level security;

-- Interna: `uid` é participante ATIVO do desafio.
create function public.desafio_ativo(desafio uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.challenge_members m
    where m.challenge_id = desafio and m.user_id = uid and m.estado = 'ativo'
  );
$$;

create policy challenges_select_members on public.challenges
  for select to authenticated using (public.desafio_ativo(id, (select auth.uid())));
create policy challenge_members_select_members on public.challenge_members
  for select to authenticated using (public.desafio_ativo(challenge_id, (select auth.uid())));
create policy challenge_checkins_select_members on public.challenge_checkins
  for select to authenticated using (public.desafio_ativo(challenge_id, (select auth.uid())));
create policy challenge_posts_select_members on public.challenge_posts
  for select to authenticated using (public.desafio_ativo(challenge_id, (select auth.uid())));

revoke all on public.challenges, public.challenge_members, public.challenge_checkins,
  public.challenge_posts from public, anon, authenticated;

-- ── Auxiliares internas (sem EXECUTE para o cliente, salvo a das políticas do Storage) ─────────

-- Amigos que se alcançam (perfis ativos, não suspensos, mesma faixa, sem bloqueio).
create function public.desafio_amigos(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.social_podem_conectar(a, b)
    and exists (
      select 1 from public.friendships f
      where f.user_a = least(a, b) and f.user_b = greatest(a, b)
    );
$$;

-- Há bloqueio (em qualquer sentido) entre `pessoa` e alguém já dentro do desafio (ativo ou
-- convidado)?
create function public.desafio_bloqueio_com_membros(desafio uuid, pessoa uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.challenge_members m
    join public.blocks k
      on (k.blocker = m.user_id and k.blocked = pessoa) or (k.blocker = pessoa and k.blocked = m.user_id)
    where m.challenge_id = desafio and m.user_id <> pessoa
  );
$$;

-- “Hoje” no fuso da pessoa (IANA; inválido ou vazio = America/Sao_Paulo).
create function public.desafio_hoje(fuso text)
returns date
language plpgsql
stable
set search_path = ''
as $$
begin
  if fuso is null or btrim(fuso) = '' or char_length(fuso) > 64 then
    return (now() at time zone 'America/Sao_Paulo')::date;
  end if;
  return (now() at time zone fuso)::date;
exception when others then
  return (now() at time zone 'America/Sao_Paulo')::date;
end;
$$;

-- Desafios ativos de uma pessoa (participação ativa, não encerrado, ainda no período).
create function public.desafio_ativos_de(uid uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.challenge_members m
  join public.challenges c on c.id = m.challenge_id
  where m.user_id = uid and m.estado = 'ativo'
    and c.encerrado_em is null and c.fim >= (now() at time zone 'America/Sao_Paulo')::date - 1;
$$;

-- Apaga um objeto do bucket `challenge-media` (fotos e capas). Versões novas do Storage só
-- deixam apagar por SQL com `storage.allow_delete_query`; se nem assim der, o objeto fica órfão
-- e ILEGÍVEL (a política de leitura exige o post ou a capa) até a limpeza do dono.
create function public.desafio_apagar_objeto(caminho text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if caminho is null then
    return;
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'challenge-media' and name = caminho;
exception when others then
  null;
end;
$$;

-- ── Gatilhos ──────────────────────────────────────────────────────────────────────────────────

-- Post apagado (pelo autor, por desmarcar o hábito, por sair, ser removido ou excluir a conta)
-- → a foto dele some do bucket.
create function public.desafio_on_post_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.desafio_apagar_objeto(old.foto);
  return null;
end;
$$;

create trigger challenge_posts_media_gone
  after delete on public.challenge_posts
  for each row execute function public.desafio_on_post_gone();

-- Registro apagado (desmarcar o hábito, sair, ser removido, excluir a conta) → a foto daquele
-- dia some, mesmo a enviada sem post.
create function public.desafio_on_checkin_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.desafio_apagar_objeto(
    old.challenge_id::text || '/' || old.user_id::text || '/' || to_char(old.dia, 'YYYY-MM-DD') || '.webp'
  );
  return null;
end;
$$;

create trigger challenge_checkins_media_gone
  after delete on public.challenge_checkins
  for each row execute function public.desafio_on_checkin_gone();

-- Desafio apagado (conta de quem criou) → a capa some.
create function public.desafio_on_challenge_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.desafio_apagar_objeto(old.id::text || '/capa.webp');
  return null;
end;
$$;

create trigger challenges_media_gone
  after delete on public.challenges
  for each row execute function public.desafio_on_challenge_gone();

-- Perfil social excluído (social_delete_profile) → sai de todos os desafios e os que criou são
-- apagados (registros e fotos em cascata). Excluir a CONTA já faz isso pelas FKs.
create function public.desafio_on_profile_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.challenges where criador = old.user_id;
  delete from public.challenge_members where user_id = old.user_id;
  return old;
end;
$$;

create trigger profiles_challenges_cleanup
  after delete on public.profiles
  for each row execute function public.desafio_on_profile_gone();

-- O Supabase dá EXECUTE padrão em funções novas: tudo revogado. `desafio_ativo` é avaliada pelas
-- políticas com o papel de quem consulta, então `authenticated` a executa (só responde sim/não).
revoke execute on function public.desafio_ativo(uuid, uuid) from public, anon;
grant execute on function public.desafio_ativo(uuid, uuid) to authenticated;
revoke execute on function public.desafio_amigos(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.desafio_bloqueio_com_membros(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.desafio_hoje(text) from public, anon, authenticated;
revoke execute on function public.desafio_ativos_de(uuid) from public, anon, authenticated;
revoke execute on function public.desafio_apagar_objeto(text) from public, anon, authenticated;
revoke execute on function public.desafio_on_post_gone() from public, anon, authenticated;
revoke execute on function public.desafio_on_checkin_gone() from public, anon, authenticated;
revoke execute on function public.desafio_on_challenge_gone() from public, anon, authenticated;
revoke execute on function public.desafio_on_profile_gone() from public, anon, authenticated;
