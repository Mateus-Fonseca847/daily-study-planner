import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { InviteSnapshot, SharedEvent, StudyEvent } from '@daily/shared';
import { useAuth } from '../auth/auth-store';
import { createDataStore } from '../data/store';
import type { Draft } from '../data/repository';
import { memoryRepo, task } from '../data/test-utils';
import { SOCIAL_MESSAGES, SocialError, toSocialError } from '../social/errors';
import { useSocial } from '../social/social-store';
import { groupItems, itemText, snapshotWhen } from './present';
import {
  eventFromSnapshot,
  firstFutureOccurrence,
  nextInviteState,
  planMaterialization,
  planSentUpdates,
  senderView,
  sharedLabel,
  sharedStateFor,
  snapshotFromEvent,
} from './invites';
import {
  connectInboxData,
  inboxActive,
  resetInbox,
  setInboxRepositoryFactory,
  useInbox,
} from './inbox-store';
import {
  materialize,
  recoverAccepted,
  refreshSentInvites,
  type MaterializeDeps,
} from './materialize';
import {
  createInboxRepository,
  type AcceptedInvite,
  type InboxItem,
  type InboxRepository,
  type SentInvite,
} from './repository';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const bia = { id: 'b', username: 'bia', displayName: 'Bia' };
const snap: InviteSnapshot = {
  titulo: 'Estudar juntos',
  data: '2026-12-20',
  hora: '14:00',
  duracao_min: 90,
  tipo: 'tarefa',
  descricao: 'Biblioteca',
};
const accepted = (id: string): AcceptedInvite => ({ id, from: bia, snapshot: snap });

describe('máquina de estados do convite', () => {
  it('só o pendente muda; os outros estados são finais', () => {
    expect(nextInviteState('pendente', 'aceitar')).toBe('aceito');
    expect(nextInviteState('pendente', 'recusar')).toBe('recusado');
    expect(nextInviteState('pendente', 'cancelar')).toBe('cancelado');
    expect(nextInviteState('pendente', 'expirar')).toBe('expirado');
    for (const final of ['aceito', 'recusado', 'cancelado', 'expirado'] as const)
      expect(nextInviteState(final, 'aceitar')).toBeNull();
  });

  it('quem convidou nunca vê a recusa: pendente até vencer, depois expirado', () => {
    expect(senderView('recusado', false)).toBe('pendente');
    expect(senderView('recusado', true)).toBe('expirado');
    expect(senderView('pendente', true)).toBe('expirado');
    expect(senderView('aceito', true)).toBe('aceito');
  });

  it('marca na agenda: Aguardando → Com @amigo; cancelado tira a marca', () => {
    expect(sharedStateFor('pendente')).toBe('aguardando');
    expect(sharedStateFor('aceito')).toBe('aceito');
    expect(sharedStateFor('expirado')).toBe('expirado');
    expect(sharedStateFor('cancelado')).toBeNull();
    const mark: SharedEvent = {
      conviteId: ID_A,
      comUsuario: 'bia',
      papel: 'convidante',
      estado: 'aguardando',
    };
    expect(sharedLabel(mark)).toBe('Aguardando @bia');
    expect(sharedLabel({ ...mark, estado: 'aceito' })).toBe('Com @bia');
    expect(sharedLabel({ ...mark, estado: 'expirado' })).toBe('@bia não respondeu');
  });
});

describe('instantâneo ↔ evento', () => {
  it('evento com hora: data, hora e duração; título e descrição cortados', () => {
    const result = snapshotFromEvent(
      task('t', {
        title: 'x'.repeat(100),
        start: '2026-12-20T14:00:00',
        end: '2026-12-20T15:30:00',
        notes: 'y'.repeat(600),
      }),
    );
    expect(result.ok && result.snapshot).toMatchObject({
      titulo: 'x'.repeat(80),
      data: '2026-12-20',
      hora: '14:00',
      duracao_min: 90,
      tipo: 'tarefa',
    });
    expect(result.ok && result.snapshot.descricao).toHaveLength(500);
  });

  it('dia inteiro: sem hora nem duração; Prova não pode', () => {
    const allDay = snapshotFromEvent(
      task('t', { start: '2026-12-20T23:59:00', end: '2026-12-20T23:59:00' }),
    );
    expect(allDay.ok && [allDay.snapshot.hora, allDay.snapshot.duracao_min]).toEqual([null, null]);
    expect(snapshotFromEvent(task('p', { type: 'prova' }))).toEqual({
      ok: false,
      problem: 'prova',
    });
  });

  it('série: só a 1ª ocorrência futura (pulando as puladas)', () => {
    const series = task('s', {
      start: '2026-12-01T10:00:00',
      end: '2026-12-01T11:00:00',
      recurrence: { freq: 'semanal', interval: 1, weekdays: [2], end: { kind: 'nunca' } },
    } as Partial<StudyEvent>);
    const first = firstFutureOccurrence(series, [], '2026-12-09');
    expect(first?.start).toBe('2026-12-15T10:00:00');
    const skipped = firstFutureOccurrence(
      series,
      [{ id: 's@2026-12-15', eventId: 's', originalDate: '2026-12-15', kind: 'pulada' }],
      '2026-12-09',
    );
    expect(skipped?.start).toBe('2026-12-22T10:00:00');
  });

  it('o evento de quem aceitou: mesmo título, hora, duração e a marca “Com @fulano”', () => {
    const mark: SharedEvent = {
      conviteId: ID_A,
      comUsuario: 'bia',
      papel: 'convidado',
      estado: 'aceito',
    };
    const draft = eventFromSnapshot(snap, mark, new Date('2026-12-11T09:00:00'));
    expect(draft).toMatchObject({
      title: 'Estudar juntos',
      start: '2026-12-20T14:00:00',
      end: '2026-12-20T15:30:00',
      notes: 'Biblioteca',
      compartilhado: mark,
    });
  });
});

describe('materialização idempotente', () => {
  function deps(initial: StudyEvent[] = []) {
    const events: StudyEvent[] = [...initial];
    let n = 0;
    const repo = {
      acceptedToMaterialize: vi.fn(async (): Promise<AcceptedInvite[]> => []),
      confirmMaterialized: vi.fn(async (ids: string[]) => void ids),
      listInvites: vi.fn(async () => ({ sent: [] as SentInvite[], received: [] })),
    };
    const d: MaterializeDeps = {
      repo,
      events: () => events,
      createEvent: (draft: Draft<StudyEvent>) => {
        const e = { ...draft, id: `ev-${++n}` } as StudyEvent;
        events.push(e);
        return e;
      },
      updateEvent: (e) => {
        events.splice(
          events.findIndex((x) => x.id === e.id),
          1,
          e,
        );
      },
      now: () => new Date('2026-12-11T09:00:00'),
    };
    return { d, repo, events };
  }

  it('duas chamadas com o mesmo aceite criam um evento só', async () => {
    const { d, repo, events } = deps();
    await materialize(d, [accepted(ID_A), accepted(ID_A)]);
    await materialize(d, [accepted(ID_A)]);
    expect(events.filter((e) => e.compartilhado?.conviteId === ID_A)).toHaveLength(1);
    expect(repo.confirmMaterialized).toHaveBeenLastCalledWith([ID_A]);
  });

  it('falha no meio (confirmação não chega): a recuperação não duplica e confirma', async () => {
    const { d, repo, events } = deps();
    repo.confirmMaterialized.mockRejectedValueOnce(new SocialError('rede'));
    await expect(materialize(d, [accepted(ID_A)])).rejects.toThrow();
    expect(events).toHaveLength(1);
    repo.acceptedToMaterialize.mockResolvedValueOnce([accepted(ID_A), accepted(ID_B)]);
    expect(await recoverAccepted(d)).toEqual([ID_A, ID_B]);
    expect(events.map((e) => e.compartilhado?.conviteId)).toEqual([ID_A, ID_B]);
    expect(planMaterialization(events, [accepted(ID_B)]).create).toEqual([]);
  });

  it('quem convidou: Aguardando → Com @amigo; sumiu da lista enquanto aguardava = cancelado', async () => {
    const mark = (conviteId: string): SharedEvent => ({
      conviteId,
      comUsuario: 'bia',
      papel: 'convidante',
      estado: 'aguardando',
    });
    const { d, repo, events } = deps([
      task('a', { compartilhado: mark(ID_A) }),
      task('b', { compartilhado: mark(ID_B) }),
      task('c'),
    ]);
    const sent: SentInvite = {
      id: ID_A,
      to: bia,
      snapshot: snap,
      state: 'aceito',
      createdAt: '',
      expiresAt: '',
    };
    expect(planSentUpdates(events, [sent]).map((u) => [u.eventId, u.next?.estado])).toEqual([
      ['a', 'aceito'],
      ['b', undefined],
    ]);
    repo.listInvites.mockResolvedValueOnce({ sent: [sent], received: [] });
    await refreshSentInvites(d);
    expect(events.map((e) => e.compartilhado?.estado)).toEqual(['aceito', undefined, undefined]);
  });
});

/** Cliente Supabase falso: só `rpc`. */
function fakeClient(responses: Record<string, unknown>) {
  const calls: { fn: string; args: unknown }[] = [];
  const client = {
    rpc: vi.fn(async (fn: string, args: unknown) => {
      calls.push({ fn, args });
      return { data: responses[fn], error: null };
    }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe('repositório e erros', () => {
  it('lista: pessoa, pedido e convite; status ≠ ok vira erro em pt-BR', async () => {
    const { client, calls } = fakeClient({
      notificacoes_listar: {
        status: 'ok',
        mais: true,
        cursor: 7,
        itens: [
          {
            id: 9,
            tipo: 'convite_evento',
            criada_em: '2026-12-11T10:00:00Z',
            lida: false,
            pessoa: { id: 'b', username: 'bia', nome: 'Bia' },
            convite: { id: ID_A, estado: 'pendente', instantaneo: snap },
          },
        ],
      },
      convite_enviar: { status: 'limite_pessoa' },
    });
    const repo = createInboxRepository(client);
    const page = await repo.list(null);
    expect(page).toMatchObject({ hasMore: true, cursor: 7 });
    expect(page.items[0]).toMatchObject({ id: 9, read: false, person: bia, invite: { id: ID_A } });
    expect(calls[0]).toEqual({ fn: 'notificacoes_listar', args: { antes: null, limite: 30 } });
    await expect(repo.sendInvite('b', snap, 'America/Sao_Paulo')).rejects.toMatchObject({
      kind: 'limite_pessoa',
      message: SOCIAL_MESSAGES.limite_pessoa,
    });
  });

  it('o que não pode ser dito é o mesmo “não encontrado”; tabela ausente = indisponível', async () => {
    const { client } = fakeClient({ convite_enviar: { status: 'nao_encontrado' } });
    await expect(
      createInboxRepository(client).sendInvite('x', snap, 'America/Sao_Paulo'),
    ).rejects.toMatchObject({ message: 'Não foi possível encontrar esta pessoa.' });
    expect(toSocialError({ code: 'PGRST202', message: 'Could not find the function' }).kind).toBe(
      'indisponivel',
    );
  });

  it('contador: sem perfil conta 0; limite vira erro', async () => {
    expect(
      await createInboxRepository(
        fakeClient({ notificacoes_contar_nao_lidas: { status: 'sem_perfil', total: 4 } }).client,
      ).countUnread(),
    ).toBe(0);
    await expect(
      createInboxRepository(
        fakeClient({ notificacoes_contar_nao_lidas: { status: 'limite', total: 0 } }).client,
      ).countUnread(),
    ).rejects.toMatchObject({ kind: 'limite' });
  });
});

describe('store da caixa de entrada (memória, otimista)', () => {
  const item = (id: number, patch: Partial<InboxItem> = {}): InboxItem => ({
    id,
    type: 'amizade_aceita',
    createdAt: '2026-12-11T10:00:00Z',
    read: false,
    person: bia,
    ...patch,
  });
  function fakeRepo(over: Partial<InboxRepository> = {}): InboxRepository {
    return {
      list: vi.fn(async () => ({
        items: [item(1), item(2, { read: true })],
        hasMore: false,
        cursor: null,
      })),
      countUnread: vi.fn(async () => 1),
      markRead: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      prefs: vi.fn(async () => ({ friendships: true, invites: true })),
      savePrefs: vi.fn(async () => {}),
      sendInvite: vi.fn(async () => ({ id: ID_A, expiresAt: '' })),
      cancelInvite: vi.fn(async () => {}),
      respondInvite: vi.fn(async () => accepted(ID_B)),
      listInvites: vi.fn(async () => ({ sent: [], received: [] })),
      acceptedToMaterialize: vi.fn(async () => []),
      confirmMaterialized: vi.fn(async () => {}),
      ...over,
    } as InboxRepository;
  }

  beforeEach(() => {
    useAuth.setState({
      status: 'signed-in',
      user: { id: 'u1', email: 'ana@x', name: 'Ana', avatarUrl: null },
    } as never);
    resetInbox();
  });
  let useData = createDataStore(memoryRepo().repo);
  beforeEach(() => {
    useData = createDataStore(memoryRepo().repo);
    connectInboxData(useData);
  });

  it('marcar todas como lidas é otimista; se o servidor recusa, volta', async () => {
    const repo = fakeRepo({
      markRead: vi.fn(async () => Promise.reject(new SocialError('limite'))),
    });
    setInboxRepositoryFactory(() => repo);
    await useInbox.getState().load();
    expect(useInbox.getState().unread).toBe(1);
    await expect(useInbox.getState().markAllRead()).rejects.toMatchObject({ kind: 'limite' });
    expect(useInbox.getState().items.map((i) => i.read)).toEqual([false, true]);
    expect(useInbox.getState().unread).toBe(1);
  });

  it('aceitar um convite cria o evento local uma vez, com “Com @bia”', async () => {
    const repo = fakeRepo();
    setInboxRepositoryFactory(() => repo);
    const invite = item(5, {
      type: 'convite_evento',
      invite: { id: ID_B, state: 'pendente', snapshot: snap },
    });
    useInbox.setState({ items: [invite], unread: 1, phase: 'ready' });
    const event = await useInbox.getState().respondInvite(invite, true);
    expect(event?.compartilhado).toEqual({
      conviteId: ID_B,
      comUsuario: 'bia',
      papel: 'convidado',
      estado: 'aceito',
    });
    expect(useInbox.getState().items[0]?.invite?.state).toBe('aceito');
    await useInbox.getState().syncInvites();
    expect(
      useData.getState().events.filter((e) => e.compartilhado?.conviteId === ID_B),
    ).toHaveLength(1);
  });

  it('enviar pelo formulário cria o evento “Aguardando @bia”; cancelar tira a marca', async () => {
    setInboxRepositoryFactory(() => fakeRepo());
    await useInbox.getState().sendInvite(bia, snap, { kind: 'novo' });
    const created = useData.getState().events.find((e) => e.compartilhado?.conviteId === ID_A)!;
    expect(created.compartilhado?.estado).toBe('aguardando');
    await useInbox.getState().cancelInvite(created);
    expect(
      useData.getState().events.find((e) => e.id === created.id)?.compartilhado,
    ).toBeUndefined();
  });

  it('sair da conta: lista, contador e preferências somem da memória', async () => {
    setInboxRepositoryFactory(() => fakeRepo());
    await useInbox.getState().load();
    await useInbox.getState().loadPrefs();
    resetInbox();
    expect(useInbox.getState()).toMatchObject({ items: [], unread: 0, prefs: null, phase: 'idle' });
  });

  it('ativo só logado e com perfil social ativo neste aparelho (senão, nenhuma requisição)', () => {
    useSocial.setState({ cached: null } as never);
    expect(inboxActive()).toBe(false);
    useSocial.setState({ cached: { username: 'ana', disabled: false } } as never);
    expect(inboxActive()).toBe(true);
    useAuth.setState({ status: 'signed-out' } as never);
    expect(inboxActive()).toBe(false);
  });
});

describe('apresentação da caixa de entrada', () => {
  const at = (iso: string, patch: Partial<InboxItem> = {}): InboxItem => ({
    id: Math.random(),
    type: 'amizade_aceita',
    createdAt: iso,
    read: false,
    person: bia,
    ...patch,
  });
  const NOW = new Date('2026-12-11T15:00:00');

  it('agrupa em Hoje, Esta semana e Antes (grupos vazios saem)', () => {
    const groups = groupItems(
      [at('2026-12-11T09:00:00'), at('2026-12-05T09:00:00'), at('2026-12-04T23:00:00')],
      NOW,
    );
    expect(groups.map((g) => [g.group, g.items.length])).toEqual([
      ['hoje', 1],
      ['semana', 1],
      ['antes', 1],
    ]);
    expect(groupItems([at('2026-11-01T09:00:00')], NOW).map((g) => g.group)).toEqual(['antes']);
  });

  it('texto por tipo e quando do convite', () => {
    expect(itemText(at('', { type: 'amizade_pedido', request: { id: 1, pending: true } }))).toBe(
      'quer ser seu amigo.',
    );
    expect(
      itemText(
        at('', { type: 'convite_aceito', invite: { id: ID_A, state: 'aceito', snapshot: snap } }),
      ),
    ).toBe('aceitou seu convite para “Estudar juntos”.');
    expect(snapshotWhen(snap)).toBe('dom, 20/12 · 14:00 · 1h30');
    expect(snapshotWhen({ ...snap, hora: null, duracao_min: null })).toBe(
      'dom, 20/12 · dia inteiro',
    );
  });
});
