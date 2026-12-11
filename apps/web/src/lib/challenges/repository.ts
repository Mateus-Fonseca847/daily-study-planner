import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReportReason } from '@daily/shared';
import { ensureOk } from '../social/errors';
import { SIGNED_URL_SECONDS } from '../social/friends-repository';
import { call } from '../social/repository';

/**
 * Desafios sobre o Supabase. Tudo passa pelas funções `desafio_*` (o cliente não lê nem escreve
 * as tabelas): elas checam `auth.uid()`, os limites, a amizade, a faixa de idade e os bloqueios,
 * e calculam a pontuação. Os dados de outras pessoas ficam só em memória.
 */
export const CHALLENGE_BUCKET = 'challenge-media';
export const coverPathOf = (challengeId: string) => `${challengeId}/capa.webp`;
export const photoPathOf = (challengeId: string, userId: string, day: string) =>
  `${challengeId}/${userId}/${day}.webp`;

/** Alguém do desafio; `null` quando a pessoa não é mais alcançável (bloqueio, perfil desativado). */
export interface ChallengePerson {
  id: string;
  username: string;
  displayName: string;
  hasAvatar: boolean;
  avatarVersion: number;
  /** É amigo de quem lê (só amigos recebem o link da foto de perfil). */
  friend: boolean;
}

export interface PodiumEntry {
  position: number;
  days: number;
  person: ChallengePerson | null;
}

export interface ChallengeSummary {
  id: string;
  name: string;
  description: string;
  habit: string;
  start: string;
  end: string;
  hasCover: boolean;
  ended: boolean;
  mine: boolean;
  creator: ChallengePerson | null;
  /** Rótulo do hábito que EU vinculei (null num convite). */
  myHabit: string | null;
  members: number;
  top3: PodiumEntry[];
}

export interface RankingRow extends PodiumEntry {
  streak: number;
  me: boolean;
}

export interface ChallengeDetail {
  challenge: ChallengeSummary;
  ranking: RankingRow[];
  /** Convites pendentes (só quem criou recebe). */
  invited: ChallengePerson[];
}

export interface FeedPost {
  id: number;
  day: string;
  caption: string | null;
  photoPath: string | null;
  createdAt: string;
  mine: boolean;
  person: ChallengePerson | null;
}

export interface FeedPage {
  posts: FeedPost[];
  more: boolean;
}

export interface CreateInput {
  name: string;
  description: string;
  habit: string;
  start: string;
  end: string;
  friends: string[];
}

type Row = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

function body(value: unknown): Row {
  const data = (value ?? {}) as Row;
  if (data.status !== 'ok') ensureOk(data.status);
  return data;
}

export function toPerson(v: unknown): ChallengePerson | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Row;
  return {
    id: text(r.id),
    username: text(r.username),
    displayName: text(r.nome),
    hasAvatar: r.tem_foto === true,
    avatarVersion: Number(r.versao_foto) || 0,
    friend: r.amigo === true,
  };
}

const toPodium = (r: Row): PodiumEntry => ({
  position: Number(r.posicao) || 0,
  days: Number(r.dias) || 0,
  person: toPerson(r.pessoa),
});

export function toSummary(r: Row): ChallengeSummary {
  return {
    id: text(r.id),
    name: text(r.nome),
    description: text(r.descricao),
    habit: text(r.habito),
    start: text(r.inicio),
    end: text(r.fim),
    hasCover: r.capa === true,
    ended: r.encerrado === true,
    mine: r.sou_criador === true,
    creator: toPerson(r.criador),
    myHabit: text(r.meu_habito) || null,
    members: Number(r.participantes) || 0,
    top3: rows(r.top3).map(toPodium),
  };
}

/** Fuso do aparelho (o servidor usa para saber qual é “hoje” da pessoa). */
const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

export function createChallengesRepository(client: SupabaseClient, userId: string) {
  const rpc = (fn: string, args: Row = {}) => call(() => client.rpc(fn, args));
  const bucket = () => client.storage.from(CHALLENGE_BUCKET);

  const upload = (path: string, blob: Blob) =>
    call(() => bucket().upload(path, blob, { contentType: 'image/webp', upsert: true }));

  return {
    userId,

    async list(): Promise<{ challenges: ChallengeSummary[]; invites: ChallengeSummary[] }> {
      const data = body(await rpc('desafios_listar'));
      return {
        challenges: rows(data.desafios).map(toSummary),
        invites: rows(data.convites).map(toSummary),
      };
    },

    async create(input: CreateInput, cover: Blob | null): Promise<string> {
      const data = body(
        await rpc('desafio_criar', {
          nome: input.name,
          descricao: input.description || null,
          habito: input.habit,
          inicio: input.start,
          fim: input.end,
          amigos: input.friends,
          fuso: zone(),
        }),
      );
      const id = text(data.id);
      if (cover) {
        // A capa é opcional: se falhar, o desafio já existe e segue sem ela.
        try {
          await upload(coverPathOf(id), cover);
          ensureOk(await rpc('desafio_definir_capa', { desafio: id, tem: true }));
        } catch {
          /* sem capa */
        }
      }
      return id;
    },

    async invite(challengeId: string, personId: string): Promise<void> {
      ensureOk(await rpc('desafio_convidar', { desafio: challengeId, pessoa: personId }));
    },

    async respond(challengeId: string, accept: boolean, habit: string | null): Promise<void> {
      ensureOk(
        await rpc('desafio_responder', { desafio: challengeId, aceitar: accept, habito: habit }),
      );
    },

    async leave(challengeId: string): Promise<void> {
      ensureOk(await rpc('desafio_sair', { desafio: challengeId }));
    },

    async remove(challengeId: string, personId: string): Promise<void> {
      ensureOk(await rpc('desafio_remover', { desafio: challengeId, pessoa: personId }));
    },

    async end(challengeId: string): Promise<void> {
      ensureOk(await rpc('desafio_encerrar', { desafio: challengeId }));
    },

    async checkin(challengeId: string, day: string, done: boolean): Promise<void> {
      ensureOk(
        await rpc('desafio_checkin', { desafio: challengeId, dia: day, feito: done, fuso: zone() }),
      );
    },

    async detail(challengeId: string): Promise<ChallengeDetail> {
      const data = body(await rpc('desafio_ranking', { desafio: challengeId }));
      return {
        challenge: toSummary((data.desafio ?? {}) as Row),
        ranking: rows(data.itens).map((r) => ({
          ...toPodium(r),
          streak: Number(r.sequencia) || 0,
          me: r.eu === true,
        })),
        invited: rows(data.convidados).flatMap((p) => {
          const person = toPerson(p);
          return person ? [person] : [];
        }),
      };
    },

    async feed(challengeId: string, before: number | null = null): Promise<FeedPage> {
      const data = body(
        await rpc('desafio_feed', { desafio: challengeId, antes: before, limite: 20 }),
      );
      return {
        posts: rows(data.itens).map((r) => ({
          id: Number(r.id),
          day: text(r.dia),
          caption: text(r.legenda) || null,
          photoPath: text(r.foto) || null,
          createdAt: text(r.criado_em),
          mine: r.meu === true,
          person: toPerson(r.pessoa),
        })),
        more: data.mais === true,
      };
    },

    /** Publica o post do registro do dia (envia a foto antes, se houver). */
    async publish(
      challengeId: string,
      day: string,
      caption: string,
      photo: Blob | null,
    ): Promise<void> {
      if (photo) await upload(photoPathOf(challengeId, userId, day), photo);
      const data = await rpc('desafio_post_publicar', {
        desafio: challengeId,
        dia: day,
        legenda: caption.trim() || null,
        com_foto: Boolean(photo),
        fuso: zone(),
      });
      body(data);
    },

    async deletePost(postId: number): Promise<void> {
      ensureOk(await rpc('desafio_post_apagar', { post: postId }));
    },

    async reportPost(postId: number, reason: ReportReason, detail: string): Promise<void> {
      ensureOk(
        await rpc('desafio_post_denunciar', {
          post: postId,
          motivo: reason,
          detalhe: detail.trim() || null,
        }),
      );
    },

    /**
     * Fotos do desafio por links assinados curtos (a política só os emite para participantes),
     * baixadas sem cache HTTP e mostradas por `blob:`. Nada vai para o disco.
     */
    async media(paths: string[]): Promise<Map<string, Blob>> {
      const result = new Map<string, Blob>();
      if (paths.length === 0) return result;
      const signed = await call(() => bucket().createSignedUrls(paths, SIGNED_URL_SECONDS));
      await Promise.all(
        (signed ?? []).map(async (item, index) => {
          const path = paths[index];
          if (!path || item.error || !item.signedUrl) return;
          try {
            const res = await fetch(item.signedUrl, {
              cache: 'no-store',
              credentials: 'omit',
              referrerPolicy: 'no-referrer',
            });
            if (res.ok) result.set(path, await res.blob());
          } catch {
            /* sem a foto: o post aparece sem ela */
          }
        }),
      );
      return result;
    },
  };
}

export type ChallengesRepository = ReturnType<typeof createChallengesRepository>;
