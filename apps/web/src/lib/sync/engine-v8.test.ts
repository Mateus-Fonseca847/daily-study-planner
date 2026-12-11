import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSnapshot } from '@daily/shared';
import { DATA_VERSION } from '../data/envelope';
import { task } from '../data/test-utils';
import { fakeCloud, last, settle, setup, withSubject } from './test-helpers';

const shared = {
  conviteId: '0b9a1f3e-7c55-4c2e-9d41-2a7f3b8c6d10',
  comUsuario: 'bia',
  papel: 'convidado',
  estado: 'aceito',
} as const;
const withShared = (base: DataSnapshot): DataSnapshot => ({
  ...base,
  events: [{ ...task('t1'), compartilhado: shared }],
});

describe('sincronização com o formato v8 (eventos em conjunto)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('app v7 em cache diante de uma nuvem v8: para (desatualizado) e não apaga a marca', async () => {
    const cloud = fakeCloud({ data: withShared(withSubject('nuvem')), version: DATA_VERSION });
    const old = setup(
      cloud,
      withSubject('antigo'),
      { revision: 1, hash: 'x', version: 7 },
      { dataVersion: 7 },
    );
    await old.engine.start();
    expect(last(old.status)).toBe('outdated');
    old.edit(withSubject('antigo-2'));
    await settle();
    await vi.advanceTimersByTimeAsync(500);
    await old.engine.flush();
    expect(cloud.calls.update + cloud.calls.insert).toBe(0);
    expect((cloud.row!.data as DataSnapshot).events[0]?.compartilhado).toEqual(shared);
  });

  it('nuvem v7 lida pelo v8: migra em memória e os dados chegam iguais', async () => {
    const cloud = fakeCloud({ data: withSubject('nuvem'), version: 7 });
    const t = setup(cloud, withSubject('nuvem'));
    await t.engine.start();
    expect(last(t.status)).toBe('synced');
    expect(t.snap.subjects[0]?.id).toBe('nuvem');
  });
});
