import { describe, expect, it } from 'vitest';
import { CHALLENGE_LIMITS } from '@daily/shared';
import { encodeUnderLimit } from '../social/image';
import { photoRect } from './photo';
import { planCheckins, sentKey, type LinkedChallenge } from './checkins';
import { checkinWindow, periodError, periodLine } from './period';
import { longestRun, rankEntries } from './ranking';

describe('ranking', () => {
  const e = (id: string, days: number, streak: number, reachedAt: string | null) => ({
    id,
    days,
    streak,
    reachedAt,
  });

  it('ordena por dias, depois sequência, depois quem chegou antes, depois id', () => {
    const ranked = rankEntries([
      e('d', 1, 1, '2026-12-01T08:00:00Z'),
      e('c', 3, 2, '2026-12-01T07:00:00Z'),
      e('b', 3, 3, '2026-12-01T09:00:00Z'),
      e('a', 3, 3, '2026-12-01T06:00:00Z'),
      e('z', 0, 0, null),
      e('y', 0, 0, null),
    ]);
    expect(ranked.map((r) => `${r.position}${r.id}`)).toEqual(['1a', '2b', '3c', '4d', '5y', '6z']);
  });

  it('sem registros fica depois de quem tem o mesmo placar com registro', () => {
    expect(rankEntries([e('a', 0, 0, null), e('b', 0, 0, '2026-12-01T00:00:00Z')])[0]?.id).toBe(
      'b',
    );
  });

  it('maior sequência de dias seguidos', () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun(['2026-12-03', '2026-12-01', '2026-12-02', '2026-12-05'])).toBe(3);
    expect(longestRun(['2026-02-28', '2026-03-01', '2026-03-01'])).toBe(2);
  });
});

describe('período', () => {
  const p = { start: '2026-12-01', end: '2026-12-20', ended: false };

  it('janela de 2 dias, dentro do período', () => {
    expect(checkinWindow(p, '2026-12-11')).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    expect(checkinWindow(p, '2026-12-01')).toEqual(['2026-12-01']);
    expect(checkinWindow(p, '2026-12-22')).toEqual(['2026-12-20']);
    expect(checkinWindow(p, '2026-12-23')).toEqual([]);
    expect(checkinWindow({ ...p, ended: true }, '2026-12-11')).toEqual([]);
  });

  it('linha do cartão', () => {
    expect(periodLine(p, '2026-12-08')).toBe('faltam 12 dias');
    expect(periodLine(p, '2026-12-19')).toBe('falta 1 dia');
    expect(periodLine(p, '2026-12-20')).toBe('último dia');
    expect(periodLine(p, '2026-12-21')).toBe('encerrado');
    expect(periodLine({ ...p, ended: true }, '2026-12-08')).toBe('encerrado');
    expect(periodLine(p, '2026-11-28')).toBe('começa em 3 dias');
  });

  it('regras do período (7 a 90 dias, sem passado, até 60 dias à frente)', () => {
    expect(periodError('2026-12-11', '2026-12-17', '2026-12-11')).toBeNull();
    expect(periodError('2026-12-11', '2026-12-16', '2026-12-11')).toMatch(/7 a 90/);
    expect(periodError('2026-12-11', '2027-03-11', '2026-12-11')).toMatch(/7 a 90/);
    expect(periodError('2026-12-10', '2026-12-30', '2026-12-11')).toMatch(/passado/);
    expect(periodError('2027-02-10', '2027-02-20', '2026-12-11')).toMatch(/60 dias/);
  });
});

describe('publicação dos registros a partir do hábito', () => {
  const linked: LinkedChallenge[] = [
    { id: 'c1', habitId: 'h1', start: '2026-12-01', end: '2026-12-31', ended: false },
  ];
  const doneSet = (days: string[]) => (habitId: string, day: string) =>
    habitId === 'h1' && days.includes(day);

  it('marcar hoje publica; repetir o mesmo estado não chama de novo', () => {
    const first = planCheckins(linked, doneSet(['2026-12-11']), '2026-12-11', new Map());
    expect(first).toEqual([{ challengeId: 'c1', day: '2026-12-11', done: true }]);
    const sent = new Map([[sentKey('c1', '2026-12-11'), true]]);
    expect(planCheckins(linked, doneSet(['2026-12-11']), '2026-12-11', sent)).toEqual([]);
  });

  it('desmarcar remove o registro enviado', () => {
    const sent = new Map([[sentKey('c1', '2026-12-10'), true]]);
    expect(planCheckins(linked, doneSet([]), '2026-12-11', sent)).toEqual([
      { challengeId: 'c1', day: '2026-12-10', done: false },
    ]);
  });

  it('só olha a janela de 2 dias (dia antigo não é publicado)', () => {
    const calls = planCheckins(
      linked,
      doneSet(['2026-12-05', '2026-12-09']),
      '2026-12-11',
      new Map(),
    );
    expect(calls).toEqual([{ challengeId: 'c1', day: '2026-12-09', done: true }]);
  });

  it('nada para quem não vinculou ou para desafio encerrado', () => {
    expect(planCheckins([], doneSet(['2026-12-11']), '2026-12-11', new Map())).toEqual([]);
    const ended = [{ ...linked[0]!, ended: true }];
    expect(planCheckins(ended, doneSet(['2026-12-11']), '2026-12-11', new Map())).toEqual([]);
  });
});

describe('foto do registro (pipeline do avatar)', () => {
  it('recorta ao centro dentro de 4:5 a 1,91:1 e limita o maior lado a 1080', () => {
    expect(photoRect(4000, 3000)).toMatchObject({ sw: 4000, sh: 3000, width: 1080, height: 810 });
    const tall = photoRect(1000, 3000);
    expect(tall.sh).toBe(1250);
    expect(tall.sy).toBe(875);
    expect(tall).toMatchObject({ width: 864, height: 1080 });
    const wide = photoRect(4000, 1000);
    expect(wide.sw).toBeCloseTo(1910);
    expect(photoRect(600, 600)).toMatchObject({ width: 600, height: 600 });
  });

  it('recodifica até caber em 400 KB e recusa o que não é WebP', async () => {
    const sizes = [500_000, 450_000, 300_000];
    const blob = await encodeUnderLimit(
      async () => new Blob([new Uint8Array(sizes.shift() ?? 0)], { type: 'image/webp' }),
      CHALLENGE_LIMITS.photoBytes,
    );
    expect(blob.size).toBe(300_000);
    await expect(
      encodeUnderLimit(async () => new Blob([], { type: 'image/png' })),
    ).rejects.toThrow();
  });
});
