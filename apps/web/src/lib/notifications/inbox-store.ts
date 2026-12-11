import { create } from 'zustand';
import type { InviteSnapshot, SharedEvent, StudyEvent } from '@daily/shared';
import { useAuth } from '../auth/auth-store';
import { getSupabase } from '../cloud/client';
import type { DataActions, DataState } from '../data/store';
import { SocialError, toSocialError } from '../social/errors';
import { startCounterPolling, type CounterPolling } from '../social/friend-counter';
import type { Person } from '../social/friends-repository';
import { friendsActive, friendsRepositoryFor, useFriends } from '../social/friends-store';
import { useSocial } from '../social/social-store';
import { eventFromSnapshot } from './invites';
import {
  materialize,
  recoverAccepted,
  refreshSentInvites,
  type MaterializeDeps,
} from './materialize';
import {
  createInboxRepository,
  type InboxItem,
  type InboxPrefs,
  type InboxRepository,
} from './repository';

/**
 * Caixa de entrada em MEMÓRIA (nada de outras pessoas vai para o `localStorage`): a lista, o
 * número de não lidas e as preferências. Tudo some ao sair da conta ou trocar de usuário. As
 * ações são otimistas: a tela muda na hora e volta se o servidor recusar.
 */
export type InboxPhase = 'idle' | 'loading' | 'ready' | 'erro' | 'indisponivel';

/** De onde vem o evento do convite. */
export type InviteSource =
  | { kind: 'novo' }
  | { kind: 'evento'; eventId: string }
  /** Uma ocorrência de série: ela sai da série e vira o evento em conjunto. */
  | { kind: 'ocorrencia'; occurrenceId: string };

interface InboxState {
  phase: InboxPhase;
  items: InboxItem[];
  hasMore: boolean;
  cursor: number | null;
  loadingMore: boolean;
  error: SocialError | null;
  unread: number;
  prefs: InboxPrefs | null;
  load(): Promise<void>;
  loadMore(): Promise<void>;
  refreshCount(): Promise<void>;
  markAllRead(): Promise<void>;
  markRead(item: InboxItem): Promise<void>;
  remove(item: InboxItem): Promise<void>;
  respondInvite(item: InboxItem, accept: boolean): Promise<StudyEvent | null>;
  respondFriend(item: InboxItem, accept: boolean): Promise<void>;
  sendInvite(to: Person, snapshot: InviteSnapshot, source: InviteSource): Promise<string>;
  cancelInvite(event: StudyEvent): Promise<void>;
  syncInvites(): Promise<void>;
  loadPrefs(): Promise<void>;
  savePrefs(patch: Partial<InboxPrefs>): Promise<void>;
}

/** Fábrica injetável (os testes trocam o repositório). */
export let inboxRepositoryFor = (): InboxRepository | null => {
  if (useAuth.getState().status !== 'signed-in') return null;
  const client = getSupabase();
  return client ? createInboxRepository(client) : null;
};
export const setInboxRepositoryFactory = (factory: typeof inboxRepositoryFor) => {
  inboxRepositoryFor = factory;
};

const repo = (): InboxRepository => {
  const r = inboxRepositoryFor();
  if (!r) throw new SocialError('sem_login');
  return r;
};

/** Fuso deste aparelho: o servidor decide por ele quando “a data do evento passou”. */
const timeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
};

/** A agenda deste aparelho (o store de dados do app; injetado em `startInbox` e nos testes). */
export interface InboxDataStore {
  getState(): Pick<DataState, 'events'> &
    Pick<DataActions, 'createEvent' | 'updateEvent' | 'deleteOccurrence'>;
}
let dataStore: InboxDataStore | null = null;
export const connectInboxData = (store: InboxDataStore) => {
  dataStore = store;
};
const data = () => {
  if (!dataStore) throw new SocialError('desconhecido');
  return dataStore.getState();
};

const dataDeps = (r: InboxRepository): MaterializeDeps => ({
  repo: r,
  events: () => data().events,
  createEvent: (draft) => data().createEvent(draft),
  updateEvent: (event) => data().updateEvent(event),
  now: () => new Date(),
});

const INITIAL = {
  phase: 'idle' as InboxPhase,
  items: [] as InboxItem[],
  hasMore: false,
  cursor: null as number | null,
  loadingMore: false,
  error: null,
  unread: 0,
  prefs: null,
};

/** As tabelas não existem no banco (migração do Prompt 20 não aplicada): o contador para. */
let unavailable = false;

const unreadOf = (items: readonly InboxItem[]) => items.filter((i) => !i.read).length;

export const useInbox = create<InboxState>()((set, get) => {
  /** Muda a lista na hora (o contador acompanha a diferença) e volta se o servidor recusar. */
  const optimistic = async (
    next: (items: InboxItem[]) => InboxItem[],
    run: (r: InboxRepository) => Promise<void>,
  ) => {
    const r = repo();
    const before = { items: get().items, unread: get().unread };
    const items = next(before.items);
    const unread = Math.max(0, before.unread - (unreadOf(before.items) - unreadOf(items)));
    set({ items, unread });
    try {
      await run(r);
    } catch (error) {
      set(before);
      throw toSocialError(error);
    }
  };

  const patchItem = (id: number, patch: (item: InboxItem) => InboxItem) => (items: InboxItem[]) =>
    items.map((i) => (i.id === id ? patch(i) : i));

  return {
    ...INITIAL,

    async load() {
      if (get().phase === 'loading') return;
      set({ phase: 'loading', error: null });
      try {
        const page = await repo().list(null);
        unavailable = false;
        set({
          phase: 'ready',
          items: page.items,
          hasMore: page.hasMore,
          cursor: page.cursor,
        });
        void get().refreshCount();
      } catch (error) {
        const err = toSocialError(error);
        if (err.kind === 'indisponivel') unavailable = true;
        set({ phase: err.kind === 'indisponivel' ? 'indisponivel' : 'erro', error: err });
      }
    },

    async loadMore() {
      const { hasMore, cursor, loadingMore } = get();
      if (!hasMore || loadingMore) return;
      set({ loadingMore: true });
      try {
        const page = await repo().list(cursor);
        const known = new Set(get().items.map((i) => i.id));
        set({
          items: [...get().items, ...page.items.filter((i) => !known.has(i.id))],
          hasMore: page.hasMore,
          cursor: page.cursor,
        });
      } catch (error) {
        set({ error: toSocialError(error) });
      } finally {
        set({ loadingMore: false });
      }
    },

    async refreshCount() {
      try {
        const before = get().unread;
        const unread = await repo().countUnread();
        set({ unread });
        // Chegou aviso novo: quem convidou confere o estado dos convites (aceite → “Com @…”).
        if (unread > before) void get().syncInvites();
      } catch (error) {
        if (toSocialError(error).kind === 'indisponivel') unavailable = true;
      }
    },

    markAllRead: () =>
      optimistic(
        (items) => items.map((i) => ({ ...i, read: true })),
        async (r) => {
          await r.markRead(null);
          set({ unread: 0 });
        },
      ),

    markRead: (item) =>
      item.read
        ? Promise.resolve()
        : optimistic(
            patchItem(item.id, (i) => ({ ...i, read: true })),
            (r) => r.markRead([item.id]),
          ),

    remove: (item) =>
      optimistic(
        (items) => items.filter((i) => i.id !== item.id),
        (r) => r.remove(item.id),
      ),

    async respondInvite(item, accept) {
      const invite = item.invite;
      if (!invite) return null;
      let accepted: Awaited<ReturnType<InboxRepository['respondInvite']>> = null;
      await optimistic(
        accept
          ? patchItem(item.id, (i) => ({
              ...i,
              read: true,
              invite: { ...invite, state: 'aceito' },
            }))
          : (items) => items.filter((i) => i.id !== item.id),
        async (r) => {
          accepted = await r.respondInvite(invite.id, accept);
        },
      );
      if (!accepted) return null;
      const r = repo();
      const deps = dataDeps(r);
      // Cria o evento local e confirma; se a confirmação falhar, a recuperação ao reabrir resolve.
      await materialize(deps, [accepted]).catch(() => undefined);
      return data().events.find((e) => e.compartilhado?.conviteId === invite.id) ?? null;
    },

    async respondFriend(item, accept) {
      const request = item.request;
      if (!request) return;
      const friends = friendsRepositoryFor();
      if (!friends) throw new SocialError('sem_login');
      await optimistic(
        patchItem(item.id, (i) => ({ ...i, read: true, request: { ...request, pending: false } })),
        async (r) => {
          await friends.respond(request.id, accept);
          await r.markRead([item.id]).catch(() => undefined);
        },
      );
      // A página Amigos (se já carregada) passa a mostrar a amizade nova.
      if (useFriends.getState().phase === 'ready') void useFriends.getState().load();
    },

    async sendInvite(to, snapshot, source) {
      const r = repo();
      const sent = await r.sendInvite(to.id, snapshot, timeZone()).catch((error: unknown) => {
        throw toSocialError(error);
      });
      const mark: SharedEvent = {
        conviteId: sent.id,
        comUsuario: to.username,
        papel: 'convidante',
        estado: 'aguardando',
      };
      const agenda = data();
      if (source.kind === 'evento') {
        const event = agenda.events.find((e) => e.id === source.eventId);
        if (event) agenda.updateEvent({ ...event, compartilhado: mark });
        else agenda.createEvent(eventFromSnapshot(snapshot, mark, new Date()));
      } else {
        // Uma ocorrência sai da série (sem duplicar na agenda) e vira um evento avulso marcado.
        if (source.kind === 'ocorrencia') agenda.deleteOccurrence(source.occurrenceId, 'esta');
        agenda.createEvent(eventFromSnapshot(snapshot, mark, new Date()));
      }
      return sent.id;
    },

    async cancelInvite(event) {
      const mark = event.compartilhado;
      if (!mark || mark.papel !== 'convidante') return;
      try {
        await repo().cancelInvite(mark.conviteId);
      } catch (error) {
        const err = toSocialError(error);
        // Já não está pendente (aceito ou vencido): atualiza a marca em vez de mentir.
        if (err.kind === 'nao_encontrado') void get().syncInvites();
        throw err;
      }
      const current = data().events.find((e) => e.id === event.id);
      if (current) data().updateEvent({ ...current, compartilhado: undefined });
    },

    async syncInvites() {
      const r = inboxRepositoryFor();
      if (!r || unavailable) return;
      const deps = dataDeps(r);
      try {
        await recoverAccepted(deps);
        await refreshSentInvites(deps);
      } catch (error) {
        if (toSocialError(error).kind === 'indisponivel') unavailable = true;
      }
    },

    async loadPrefs() {
      try {
        set({ prefs: await repo().prefs() });
      } catch (error) {
        throw toSocialError(error);
      }
    },

    async savePrefs(patch) {
      const before = get().prefs;
      if (before) set({ prefs: { ...before, ...patch } });
      try {
        await repo().savePrefs(patch);
      } catch (error) {
        set({ prefs: before });
        throw toSocialError(error);
      }
    },
  };
});

/** Esquece tudo (sair da conta, trocar de usuário): lista, contador e preferências. */
export function resetInbox(): void {
  unavailable = false;
  useInbox.setState({ ...INITIAL, items: [] });
}

/** Logado, com perfil social ativo e a caixa de entrada disponível no banco. */
export function inboxActive(): boolean {
  return !unavailable && friendsActive();
}

/**
 * Liga o distintivo único de não lidas (ao abrir, ao voltar o foco e a cada 60 s, só com a aba
 * visível e o social ativo), a recuperação dos convites ao abrir e a limpeza ao trocar de usuário.
 * Quem nunca ativou o perfil social não faz nenhuma requisição.
 */
export function startInbox(store: InboxDataStore): () => void {
  connectInboxData(store);
  const currentUser = () => {
    const auth = useAuth.getState();
    return auth.status === 'signed-in' ? auth.user.id : null;
  };
  let lastUser = currentUser();
  let synced = false;
  const polling: CounterPolling = startCounterPolling({
    fetchCount: async () => {
      if (!synced) {
        synced = true;
        void useInbox.getState().syncInvites();
      }
      await useInbox.getState().refreshCount();
    },
    isActive: inboxActive,
    doc: document,
    win: window,
  });
  const onChange = () => {
    const id = currentUser();
    if (id !== lastUser) {
      lastUser = id;
      synced = false;
      resetInbox();
    }
    if (!inboxActive()) useInbox.setState({ unread: 0 });
    polling.refresh();
  };
  const offAuth = useAuth.subscribe(onChange);
  const offFriends = useFriends.subscribe((s, prev) => {
    if (s.phase !== prev.phase) onChange();
  });
  // O perfil social (cache) liga e desliga o contador: `friendsActive` lê o mesmo cache.
  const offSocial = useSocial.subscribe((s, prev) => {
    if (s.cached !== prev.cached) onChange();
  });
  return () => {
    offAuth();
    offFriends();
    offSocial();
    polling.stop();
  };
}
