import { describe, expect, it, vi } from 'vitest';
import { MemoryStorage } from '../data/local-storage-repository';
import { makeSnapshot, timedTask } from '../data/test-utils';
import { DEFAULT_PREFS, PushError, type PushApi, type SyncBatch } from '../push/api';
import { readLocalPush, writeLocalPush } from '../push/local';
import { publishOnce, publishPlan, type PublishInput } from './publish';

const NOW = new Date('2026-12-07T13:00:00Z');
const USER = 'user-1';

function fakeApi(sync: (b: SyncBatch) => Promise<void> = () => Promise.resolve()) {
  const calls: SyncBatch[] = [];
  const fn = vi.fn(async (b: SyncBatch) => {
    calls.push(b);
    await sync(b);
  });
  return { api: { sync: fn } as unknown as PushApi, calls, fn };
}

const snapshot = makeSnapshot({
  events: [
    timedTask('e1', null, {
      start: '2026-12-08T10:00:00',
      end: '2026-12-08T11:00:00',
      reminders: [{ beforeMin: 15 }],
    }),
  ],
});

function setup(enabled = true) {
  const storage = new MemoryStorage();
  if (enabled) {
    writeLocalPush(
      USER,
      {
        deviceId: 'd1',
        endpoint: 'https://push.example/1',
        prefs: { ...DEFAULT_PREFS },
        published: null,
        dirty: true,
      },
      storage,
    );
  }
  return storage;
}

const input = (api: PushApi, storage: MemoryStorage, force = false): PublishInput => ({
  api,
  userId: USER,
  snapshot,
  now: NOW,
  timeZone: 'America/Sao_Paulo',
  storage,
  force,
});

describe('publishPlan', () => {
  it('uma geração em lotes de 100; só o último é final', async () => {
    const { api, calls } = fakeApi();
    const plan = Array.from({ length: 250 }, (_, i) => ({
      id: `habito:h${i}:2026-12-08`,
      tipo: 'habito' as const,
      quando: NOW.toISOString(),
      detalhe: 'x',
      url: '/habitos',
    }));
    await publishPlan(api, plan, () => 'g1');
    expect(calls.map((c) => [c.itens.length, c.final, c.geracao])).toEqual([
      [100, false, 'g1'],
      [100, false, 'g1'],
      [50, true, 'g1'],
    ]);
  });

  it('plano vazio ainda manda a chamada final (apaga os órfãos)', async () => {
    const { api, calls } = fakeApi();
    await publishPlan(api, [], () => 'g1');
    expect(calls).toEqual([{ geracao: 'g1', final: true, itens: [] }]);
  });
});

describe('publishOnce', () => {
  it('sem o dispositivo ativado, nenhuma requisição', async () => {
    const { api, fn } = fakeApi();
    expect(await publishOnce(input(api, setup(false), true))).toBe('inativo');
    expect(fn).not.toHaveBeenCalled();
  });

  it('publica, limpa o outbox e não republica o mesmo plano', async () => {
    const storage = setup();
    const { api, calls, fn } = fakeApi();
    expect(await publishOnce(input(api, storage))).toBe('publicado');
    expect(calls[0]?.itens.map((i) => i.id)).toEqual(['tarefa:e1@2026-12-08:15']);
    expect(readLocalPush(USER, storage)?.dirty).toBe(false);
    expect(await publishOnce(input(api, storage))).toBe('sem_mudanca');
    expect(await publishOnce(input(api, storage, true))).toBe('publicado');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('falha de rede deixa no outbox', async () => {
    const storage = setup();
    const { api } = fakeApi(() => Promise.reject(new PushError('rede')));
    expect(await publishOnce(input(api, storage))).toBe('falhou');
    expect(readLocalPush(USER, storage)).toMatchObject({ dirty: true, published: null });
  });

  it('dispositivo removido em outro lugar: este deixa de publicar', async () => {
    const storage = setup();
    const { api } = fakeApi(() => Promise.reject(new PushError('sem_dispositivo')));
    expect(await publishOnce(input(api, storage))).toBe('desativado');
    expect(readLocalPush(USER, storage)).toBeNull();
  });

  it('infraestrutura ausente: não insiste', async () => {
    const storage = setup();
    const { api } = fakeApi(() => Promise.reject(new PushError('indisponivel')));
    expect(await publishOnce(input(api, storage))).toBe('indisponivel');
  });
});
