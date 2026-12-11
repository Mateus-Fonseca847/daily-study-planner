import { create } from 'zustand';
import type { ReportReason } from '@daily/shared';
import { useAuth } from '../auth/auth-store';
import { getSupabase } from '../cloud/client';
import type { DataState } from '../data/store';
import { dayKey, shiftDay } from '../dates';
import { buildHabitContext, dayState } from '../habits';
import { SocialError, toSocialError } from '../social/errors';
import { friendsActive, friendsRepositoryFor } from '../social/friends-store';
import { useSocial } from '../social/social-store';
import { planCheckins, sentKey, type LinkedChallenge } from './checkins';
import { forgetLinks, pruneSent, readLinks, writeLinks, type LinksFile } from './links';
import {
  createChallengesRepository,
  type ChallengeDetail,
  type ChallengePerson,
  type ChallengesRepository,
  type ChallengeSummary,
  type CreateInput,
  type FeedPage,
} from './repository';

/**
 * Desafios em MEMÓRIA (nada de outras pessoas vai para o `localStorage`): a lista, os convites e
 * as fotos de perfil dos amigos. Tudo some ao sair da conta ou trocar de usuário. Os vínculos com
 * os hábitos deste aparelho ficam em `links.ts`.
 */
export type ChallengesPhase = 'idle' | 'loading' | 'ready' | 'erro' | 'indisponivel';

interface ChallengesState {
  phase: ChallengesPhase;
  challenges: ChallengeSummary[];
  invites: ChallengeSummary[];
  error: SocialError | null;
  /** id da pessoa → `blob:` da foto de perfil (só amigos). */
  avatars: Record<string, string>;
  load: () => Promise<void>;
  create: (input: CreateInput, habitId: string, cover: Blob | null) => Promise<string>;
  /** Aceitar vincula um hábito deste aparelho (o rótulo vai ao servidor). */
  respond: (
    challenge: ChallengeSummary,
    accept: boolean,
    habit?: { id: string; label: string },
  ) => Promise<void>;
  leave: (challengeId: string) => Promise<void>;
  end: (challengeId: string) => Promise<void>;
  remove: (challengeId: string, personId: string) => Promise<void>;
  invite: (challengeId: string, personId: string) => Promise<void>;
  detail: (challengeId: string) => Promise<ChallengeDetail>;
  feed: (challengeId: string, before?: number | null) => Promise<FeedPage>;
  publish: (challengeId: string, day: string, caption: string, photo: Blob | null) => Promise<void>;
  deletePost: (postId: number) => Promise<void>;
  reportPost: (postId: number, reason: ReportReason, detail: string) => Promise<void>;
  media: (paths: string[]) => Promise<Map<string, Blob>>;
  /** Baixa as fotos de perfil que faltam (só amigos; as demais ficam com as iniciais). */
  loadAvatars: (people: readonly (ChallengePerson | null)[]) => Promise<void>;
}

const INITIAL = {
  phase: 'idle' as ChallengesPhase,
  challenges: [] as ChallengeSummary[],
  invites: [] as ChallengeSummary[],
  error: null as SocialError | null,
  avatars: {} as Record<string, string>,
};

let unavailable = false;

export let challengesRepositoryFor = (): ChallengesRepository | null => {
  const auth = useAuth.getState();
  if (auth.status !== 'signed-in') return null;
  const client = getSupabase();
  return client ? createChallengesRepository(client, auth.user.id) : null;
};
export const setChallengesRepositoryFactory = (factory: typeof challengesRepositoryFor) => {
  challengesRepositoryFor = factory;
};

const repo = (): ChallengesRepository => {
  const r = challengesRepositoryFor();
  if (!r) throw new SocialError('sem_login');
  return r;
};

/** Erro → `SocialError`; função ausente no banco liga o “ainda não disponível”. */
const fail = (error: unknown): SocialError => {
  const e = toSocialError(error);
  if (e.kind === 'indisponivel') {
    unavailable = true;
    useChallenges.setState({ phase: 'indisponivel' });
  }
  return e;
};

const guard = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    throw fail(error);
  }
};

const periodOf = (c: ChallengeSummary) => ({ start: c.start, end: c.end, ended: c.ended });

function updateLinks(change: (file: LinksFile) => void): void {
  const r = challengesRepositoryFor();
  if (!r) return;
  const file = readLinks(r.userId);
  change(file);
  writeLinks(r.userId, file);
}

export const useChallenges = create<ChallengesState>()((set, get) => ({
  ...INITIAL,

  async load() {
    if (unavailable) {
      set({ phase: 'indisponivel' });
      return;
    }
    set({ phase: 'loading', error: null });
    try {
      const { challenges, invites } = await repo().list();
      set({ phase: 'ready', challenges, invites });
      // Os períodos dos vínculos acompanham o servidor (encerrado, saiu, foi removido).
      updateLinks((file) => {
        const ids = new Set(challenges.map((c) => c.id));
        for (const id of Object.keys(file.links)) {
          if (!ids.has(id)) delete file.links[id];
        }
        for (const c of challenges) {
          const link = file.links[c.id];
          if (link) file.links[c.id] = { ...link, ...periodOf(c) };
        }
      });
      void get().loadAvatars(
        [...challenges, ...invites].flatMap((c) => [c.creator, ...c.top3.map((t) => t.person)]),
      );
    } catch (error) {
      const e = fail(error);
      if (e.kind !== 'indisponivel') set({ phase: 'erro', error: e });
    }
  },

  async create(input, habitId, cover) {
    const id = await guard(() => repo().create(input, cover));
    updateLinks((file) => {
      file.links[id] = { habitId, start: input.start, end: input.end, ended: false };
    });
    await get().load();
    scheduleCheckins();
    return id;
  },

  async respond(challenge, accept, habit) {
    await guard(() => repo().respond(challenge.id, accept, habit?.label ?? null));
    if (accept && habit) {
      updateLinks((file) => {
        file.links[challenge.id] = { habitId: habit.id, ...periodOf(challenge) };
      });
    }
    set({ invites: get().invites.filter((c) => c.id !== challenge.id) });
    if (accept) {
      await get().load();
      scheduleCheckins();
    }
  },

  async leave(challengeId) {
    await guard(() => repo().leave(challengeId));
    updateLinks((file) => {
      delete file.links[challengeId];
    });
    set({ challenges: get().challenges.filter((c) => c.id !== challengeId) });
  },

  async end(challengeId) {
    await guard(() => repo().end(challengeId));
    await get().load();
  },

  remove: (challengeId, personId) => guard(() => repo().remove(challengeId, personId)),
  invite: (challengeId, personId) => guard(() => repo().invite(challengeId, personId)),
  detail: (challengeId) => guard(() => repo().detail(challengeId)),
  feed: (challengeId, before = null) => guard(() => repo().feed(challengeId, before)),
  publish: (challengeId, day, caption, photo) =>
    guard(() => repo().publish(challengeId, day, caption, photo)),
  deletePost: (postId) => guard(() => repo().deletePost(postId)),
  reportPost: (postId, reason, detail) => guard(() => repo().reportPost(postId, reason, detail)),
  media: (paths) => guard(() => repo().media(paths)),

  async loadAvatars(people) {
    const have = get().avatars;
    const ids = [
      ...new Set(
        people.flatMap((p) => (p && p.friend && p.hasAvatar && !have[p.id] ? [p.id] : [])),
      ),
    ];
    const friends = friendsRepositoryFor();
    if (ids.length === 0 || !friends) return;
    try {
      const blobs = await friends.friendAvatars(ids);
      const next = { ...get().avatars };
      for (const [id, blob] of blobs) next[id] = URL.createObjectURL(blob);
      set({ avatars: next });
    } catch {
      /* sem fotos: as iniciais aparecem */
    }
  },
}));

/** Esquece tudo da memória (sair da conta, trocar de usuário). */
export function resetChallenges(): void {
  for (const url of Object.values(useChallenges.getState().avatars)) URL.revokeObjectURL(url);
  unavailable = false;
  useChallenges.setState({ ...INITIAL });
}

// ── Registros a partir do hábito vinculado ──────────────────────────────────────────────────

type HabitSlice = Pick<
  DataState,
  'habits' | 'habitLogs' | 'waterLogs' | 'focusSessions' | 'restDays'
>;
let dataSource: (() => HabitSlice) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

/** Publica (ou remove) os registros cujo estado mudou. Sem rede ou sem perfil: espera. */
export async function syncCheckins(now: Date = new Date()): Promise<number> {
  const r = challengesRepositoryFor();
  if (!r || !dataSource || unavailable || !friendsActive() || running) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const file = readLinks(r.userId);
  const linked: LinkedChallenge[] = Object.entries(file.links).map(([id, l]) => ({ id, ...l }));
  if (linked.length === 0) return 0;
  const data = dataSource();
  const today = dayKey(now);
  const ctx = buildHabitContext(data, today);
  const habits = new Map(data.habits.map((h) => [h.id, h]));
  const isDone = (habitId: string, day: string) => {
    const habit = habits.get(habitId);
    return habit ? dayState(habit, day, ctx) === 'feito' : false;
  };
  const calls = planCheckins(linked, isDone, today, new Map(Object.entries(file.sent)));
  if (calls.length === 0) return 0;
  running = true;
  let sent = 0;
  try {
    for (const call of calls) {
      try {
        await r.checkin(call.challengeId, call.day, call.done);
        file.sent[sentKey(call.challengeId, call.day)] = call.done;
        sent += 1;
      } catch (error) {
        const e = toSocialError(error);
        // Fora da janela ou fora do desafio: não adianta tentar de novo.
        if (e.kind === 'fora_da_janela' || e.kind === 'nao_encontrado') {
          file.sent[sentKey(call.challengeId, call.day)] = call.done;
        } else if (e.kind === 'indisponivel') {
          fail(e);
          break;
        }
      }
    }
    file.sent = pruneSent(file.sent, shiftDay(today, -10));
    writeLinks(r.userId, file);
  } finally {
    running = false;
  }
  return sent;
}

/** Agrupa mudanças seguidas (marcar vários hábitos) numa só rodada. */
export function scheduleCheckins(delay = 600): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncCheckins().then((n) => {
      if (n > 0 && useChallenges.getState().phase === 'ready') void useChallenges.getState().load();
    });
  }, delay);
}

interface DataStore {
  getState: () => HabitSlice;
  subscribe: (listener: (state: HabitSlice, prev: HabitSlice) => void) => () => void;
}

/**
 * Liga a publicação dos registros (ao marcar ou desmarcar um hábito vinculado, ao abrir e ao
 * voltar a conexão) e a limpeza ao trocar de usuário. Quem não vinculou nenhum desafio não faz
 * nenhuma requisição.
 */
export function startChallenges(store: DataStore): () => void {
  dataSource = store.getState;
  const currentUser = () => {
    const auth = useAuth.getState();
    return auth.status === 'signed-in' ? auth.user.id : null;
  };
  let lastUser = currentUser();
  const offData = store.subscribe((s, prev) => {
    if (
      s.habitLogs !== prev.habitLogs ||
      s.habits !== prev.habits ||
      s.restDays !== prev.restDays
    ) {
      scheduleCheckins();
    }
  });
  const offAuth = useAuth.subscribe(() => {
    const id = currentUser();
    if (id !== lastUser) {
      if (lastUser && !id) forgetLinks(lastUser);
      lastUser = id;
      resetChallenges();
    }
    scheduleCheckins();
  });
  const offSocial = useSocial.subscribe((s, prev) => {
    if (s.cached !== prev.cached) scheduleCheckins();
  });
  const onOnline = () => scheduleCheckins();
  window.addEventListener('online', onOnline);
  scheduleCheckins(1500);
  return () => {
    offData();
    offAuth();
    offSocial();
    window.removeEventListener('online', onOnline);
  };
}
