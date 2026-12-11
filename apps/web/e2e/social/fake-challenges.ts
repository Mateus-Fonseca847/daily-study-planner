import { longestRun, rankEntries } from '../../src/lib/challenges/ranking';

/**
 * Desafios do mundo simulado (as regras de verdade — RLS, amizade, faixa de idade, bloqueio,
 * limites e a janela de 2 dias — são testadas no banco pelo pgTAP). Aqui: o suficiente para o
 * fluxo da interface, com o ranking ordenado pela mesma regra do servidor.
 */
export interface FakeChallengePerson {
  id: string;
  username: string;
  nome: string;
  /** Amigo da pessoa logada (só amigos recebem a foto de perfil). */
  amigo: boolean;
}

export interface FakeChallenge {
  id: string;
  nome: string;
  descricao: string | null;
  habito: string;
  inicio: string;
  fim: string;
  encerrado: boolean;
  criador: string;
  members: { id: string; estado: 'convidado' | 'ativo'; habito: string | null }[];
  checkins: { user: string; dia: string; criado: string }[];
  posts: { id: number; user: string; dia: string; foto: string | null; legenda: string | null }[];
}

export interface FakeChallenges {
  migrated: boolean;
  people: FakeChallengePerson[];
  items: FakeChallenge[];
  /** Fotos enviadas ao bucket `challenge-media` (caminho → bytes). */
  media: Map<string, Buffer>;
  reports: { post: number; motivo: string; detalhe: string | null }[];
  calls: { fn: string; body: Record<string, unknown> }[];
  nextId: number;
}

export function challengesState(patch: Partial<FakeChallenges> = {}): FakeChallenges {
  return {
    migrated: true,
    people: [],
    items: [],
    media: new Map(),
    reports: [],
    calls: [],
    nextId: 900,
    ...patch,
  };
}

export const CHALLENGE_FUNCTIONS = new Set([
  'desafios_listar',
  'desafio_criar',
  'desafio_definir_capa',
  'desafio_convidar',
  'desafio_responder',
  'desafio_sair',
  'desafio_remover',
  'desafio_encerrar',
  'desafio_checkin',
  'desafio_post_publicar',
  'desafio_post_apagar',
  'desafio_post_denunciar',
  'desafio_ranking',
  'desafio_feed',
]);

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export function challengesRpc(
  c: FakeChallenges,
  me: string,
  fn: string,
  body: Record<string, unknown>,
): unknown {
  c.calls.push({ fn, body });
  const person = (id: string) => {
    const p = c.people.find((x) => x.id === id);
    return p
      ? {
          id: p.id,
          username: p.username,
          nome: p.nome,
          tem_foto: false,
          versao_foto: 0,
          amigo: p.amigo && id !== me,
        }
      : null;
  };
  const find = (id: unknown) => c.items.find((x) => x.id === id);
  const active = (ch: FakeChallenge, id: string) =>
    ch.members.some((m) => m.id === id && m.estado === 'ativo');
  const ranking = (ch: FakeChallenge) =>
    rankEntries(
      ch.members
        .filter((m) => m.estado === 'ativo')
        .map((m) => {
          const mine = ch.checkins.filter((k) => k.user === m.id);
          return {
            id: m.id,
            days: mine.length,
            streak: longestRun(mine.map((k) => k.dia)),
            reachedAt:
              mine
                .map((k) => k.criado)
                .sort()
                .at(-1) ?? null,
          };
        }),
    );
  const summary = (ch: FakeChallenge) => ({
    id: ch.id,
    nome: ch.nome,
    descricao: ch.descricao,
    habito: ch.habito,
    inicio: ch.inicio,
    fim: ch.fim,
    capa: false,
    encerrado: ch.encerrado,
    sou_criador: ch.criador === me,
    criador: person(ch.criador),
    meu_habito: ch.members.find((m) => m.id === me)?.habito ?? null,
    participantes: ch.members.filter((m) => m.estado === 'ativo').length,
  });

  switch (fn) {
    case 'desafios_listar':
      return {
        status: 'ok',
        desafios: c.items
          .filter((ch) => active(ch, me))
          .map((ch) => ({
            ...summary(ch),
            top3: ranking(ch)
              .slice(0, 3)
              .map((r) => ({ posicao: r.position, dias: r.days, pessoa: person(r.id) })),
          })),
        convites: c.items
          .filter((ch) => ch.members.some((m) => m.id === me && m.estado === 'convidado'))
          .map(summary),
      };
    case 'desafio_criar': {
      const id = `0000c0de-0000-4000-8000-${String(c.nextId++).padStart(12, '0')}`;
      const amigos = (body.amigos as string[] | undefined) ?? [];
      c.items.push({
        id,
        nome: s(body.nome),
        descricao: s(body.descricao) || null,
        habito: s(body.habito),
        inicio: s(body.inicio),
        fim: s(body.fim),
        encerrado: false,
        criador: me,
        members: [
          { id: me, estado: 'ativo', habito: s(body.habito) },
          ...amigos.map((a) => ({ id: a, estado: 'convidado' as const, habito: null })),
        ],
        checkins: [],
        posts: [],
      });
      return { status: 'ok', id, convidados: amigos.length, nao_encontrados: 0 };
    }
    case 'desafio_definir_capa':
      return 'ok';
    case 'desafio_convidar': {
      const ch = find(body.desafio);
      if (!ch) return 'nao_encontrado';
      if (!ch.members.some((m) => m.id === body.pessoa)) {
        ch.members.push({ id: s(body.pessoa), estado: 'convidado', habito: null });
      }
      return 'ok';
    }
    case 'desafio_responder': {
      const ch = find(body.desafio);
      const m = ch?.members.find((x) => x.id === me && x.estado === 'convidado');
      if (!ch || !m) return 'nao_encontrado';
      if (!body.aceitar) {
        ch.members = ch.members.filter((x) => x !== m);
        return 'ok';
      }
      m.estado = 'ativo';
      m.habito = s(body.habito);
      return 'ok';
    }
    case 'desafio_checkin': {
      const ch = find(body.desafio);
      if (!ch || !active(ch, me)) return 'nao_encontrado';
      const dia = s(body.dia);
      const has = ch.checkins.some((k) => k.user === me && k.dia === dia);
      if (body.feito && !has) ch.checkins.push({ user: me, dia, criado: new Date().toISOString() });
      if (!body.feito) {
        ch.checkins = ch.checkins.filter((k) => !(k.user === me && k.dia === dia));
        ch.posts = ch.posts.filter((p) => !(p.user === me && p.dia === dia));
      }
      return 'ok';
    }
    case 'desafio_post_publicar': {
      const ch = find(body.desafio);
      if (!ch || !active(ch, me)) return { status: 'nao_encontrado' };
      const dia = s(body.dia);
      if (!ch.checkins.some((k) => k.user === me && k.dia === dia))
        return { status: 'sem_registro' };
      if (ch.posts.some((p) => p.user === me && p.dia === dia)) return { status: 'ja_publicado' };
      const foto = body.com_foto ? `${ch.id}/${me}/${dia}.webp` : null;
      if (foto && !c.media.has(foto)) return { status: 'sem_arquivo' };
      const id = c.nextId++;
      ch.posts.push({ id, user: me, dia, foto, legenda: s(body.legenda) || null });
      return { status: 'ok', id };
    }
    case 'desafio_post_apagar': {
      for (const ch of c.items) {
        const before = ch.posts.length;
        ch.posts = ch.posts.filter((p) => !(p.id === body.post && p.user === me));
        if (ch.posts.length !== before) return 'ok';
      }
      return 'nao_encontrado';
    }
    case 'desafio_post_denunciar':
      c.reports.push({
        post: Number(body.post),
        motivo: s(body.motivo),
        detalhe: s(body.detalhe) || null,
      });
      return 'ok';
    case 'desafio_sair':
    case 'desafio_encerrar':
    case 'desafio_remover':
      return 'ok';
    case 'desafio_ranking': {
      const ch = find(body.desafio);
      if (!ch || !active(ch, me)) return { status: 'nao_encontrado' };
      return {
        status: 'ok',
        desafio: summary(ch),
        itens: ranking(ch).map((r) => {
          const mine = ch.checkins.filter((k) => k.user === r.id);
          return {
            posicao: r.position,
            dias: r.days,
            sequencia: longestRun(mine.map((k) => k.dia)),
            eu: r.id === me,
            pessoa: person(r.id),
          };
        }),
        convidados:
          ch.criador === me
            ? ch.members.filter((m) => m.estado === 'convidado').map((m) => person(m.id))
            : [],
      };
    }
    case 'desafio_feed': {
      const ch = find(body.desafio);
      if (!ch || !active(ch, me)) return { status: 'nao_encontrado' };
      return {
        status: 'ok',
        itens: [...ch.posts]
          .sort((a, b) => b.id - a.id)
          .map((p) => ({
            id: p.id,
            dia: p.dia,
            legenda: p.legenda,
            foto: p.foto,
            criado_em: `${p.dia}T12:00:00Z`,
            meu: p.user === me,
            pessoa: person(p.user),
          })),
        mais: false,
      };
    }
    default:
      return { status: 'invalido' };
  }
}
