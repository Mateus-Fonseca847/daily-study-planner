import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSnapshot } from '@daily/shared';
import { DATA_VERSION } from '../data/envelope';
import { task } from '../data/test-utils';
import { fakeCloud, last, settle, setup, withSubject } from './test-helpers';

const withReminders = (base: DataSnapshot): DataSnapshot => ({
  ...base,
  events: [{ ...task('t1'), reminders: [{ beforeMin: 15 }] }],
});

describe('sincronização com o formato v7 (lembretes)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('app v6 em cache diante de uma nuvem v7: bloqueia e não apaga os lembretes', async () => {
    const cloud = fakeCloud({ data: withReminders(withSubject('nuvem')), version: DATA_VERSION });
    const old = setup(
      cloud,
      withSubject('antigo'),
      { revision: 1, hash: 'x', version: 6 },
      { dataVersion: 6 },
    );
    await old.engine.start();
    expect(last(old.status)).toBe('outdated');
    old.edit(withSubject('antigo-2'));
    await settle();
    await vi.advanceTimersByTimeAsync(500);
    await old.engine.flush();
    expect(cloud.calls.update + cloud.calls.insert).toBe(0);
    expect((cloud.row!.data as DataSnapshot).events[0]?.reminders).toEqual([{ beforeMin: 15 }]);
  });

  it('nuvem v6 lida pelo v7: migra em memória e os dados chegam iguais', async () => {
    const cloud = fakeCloud({ data: withSubject('nuvem'), version: 6 });
    const t = setup(cloud, withSubject('nuvem'));
    await t.engine.start();
    expect(last(t.status)).toBe('synced');
    expect(t.snap.subjects[0]?.id).toBe('nuvem');
  });
});
