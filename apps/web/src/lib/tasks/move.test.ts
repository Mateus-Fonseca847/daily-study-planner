import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataSnapshotSchema, type DataSnapshot, type StudyEvent } from '@daily/shared';
import { expandEvents } from '../recurrence/expand';
import { moveEvent } from '../data/series';
import { makeSnapshot, task } from '../data/test-utils';
import {
  isSamePlace,
  minutesAtPointer,
  movedRange,
  snapMinutes,
  wallMinutes,
  isoFromWall,
} from './move';

describe('movedRange: nova data e hora ao soltar', () => {
  const event = { start: '2026-11-10T14:00:00', end: '2026-11-10T15:30:00' };

  it('no Mês muda só o dia e mantém o horário e a duração', () => {
    expect(movedRange(event, { date: '2026-11-12' })).toEqual({
      start: '2026-11-12T14:00:00',
      end: '2026-11-12T15:30:00',
    });
  });

  it('na grade de horas muda também a hora', () => {
    expect(movedRange(event, { date: '2026-11-12', minutes: 9 * 60 + 15 })).toEqual({
      start: '2026-11-12T09:15:00',
      end: '2026-11-12T10:45:00',
    });
  });

  it('vira o mês e o ano', () => {
    expect(movedRange(event, { date: '2026-12-31', minutes: 23 * 60 })).toEqual({
      start: '2026-12-31T23:00:00',
      end: '2027-01-01T00:30:00',
    });
    expect(movedRange(event, { date: '2027-02-28' }).start).toBe('2027-02-28T14:00:00');
  });

  it('pontual continua pontual', () => {
    const point = { start: '2026-11-10T23:59:00', end: '2026-11-10T23:59:00' };
    expect(movedRange(point, { date: '2026-11-01' })).toEqual({
      start: '2026-11-01T23:59:00',
      end: '2026-11-01T23:59:00',
    });
  });

  describe('horário de verão (hora de parede, sem fuso)', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('02:30 continua 02:30 no dia em que o relógio pula (EUA, 08/03/2026)', () => {
      vi.stubEnv('TZ', 'America/New_York');
      const night = { start: '2026-03-01T02:30:00', end: '2026-03-01T03:30:00' };
      expect(movedRange(night, { date: '2026-03-08' })).toEqual({
        start: '2026-03-08T02:30:00',
        end: '2026-03-08T03:30:00',
      });
    });

    it('a duração em hora de parede se mantém no dia em que o relógio volta', () => {
      const night = { start: '2026-10-01T00:30:00', end: '2026-10-01T02:30:00' };
      expect(movedRange(night, { date: '2026-11-01' }).end).toBe('2026-11-01T02:30:00');
    });
  });

  it('minutos de parede vão e voltam sem perda', () => {
    expect(isoFromWall(wallMinutes('2028-02-29T07:45:00'))).toBe('2028-02-29T07:45:00');
  });

  it('mesmo lugar = nada a fazer', () => {
    expect(isSamePlace(event, { date: '2026-11-10' })).toBe(true);
    expect(isSamePlace(event, { date: '2026-11-10', minutes: 14 * 60 })).toBe(true);
    expect(isSamePlace(event, { date: '2026-11-10', minutes: 14 * 60 + 15 })).toBe(false);
    expect(isSamePlace(event, { date: '2026-11-11' })).toBe(false);
  });
});

describe('encaixe de 15 minutos', () => {
  it('arredonda para o mais próximo', () => {
    expect(snapMinutes(9 * 60 + 7)).toBe(9 * 60);
    expect(snapMinutes(9 * 60 + 8)).toBe(9 * 60 + 15);
    expect(snapMinutes(9 * 60 + 52)).toBe(9 * 60 + 45);
  });

  it('fica dentro do dia (00:00–23:45)', () => {
    expect(snapMinutes(-40)).toBe(0);
    expect(snapMinutes(24 * 60 + 30)).toBe(23 * 60 + 45);
  });

  it('o topo do bloco vai para o horário, não o ponteiro', () => {
    // Coluna 06h–24h (18 h) em 1800 px: 100 px por hora.
    const column = { top: 0, height: 1800 };
    const range = { startHour: 6, hours: 18 };
    expect(minutesAtPointer(300, column, range)).toBe(9 * 60);
    // Pegou o bloco 50 px abaixo do topo: o início fica meia hora antes do ponteiro.
    expect(minutesAtPointer(300, column, range, 50)).toBe(8 * 60 + 30);
    expect(minutesAtPointer(315, column, range)).toBe(9 * 60 + 15);
  });
});

/** Treino toda segunda e quarta às 19h (1 h), desde quarta 11/11/2026. */
const training = (patch: Partial<StudyEvent> = {}): StudyEvent =>
  task('treino', {
    title: 'Treino',
    start: '2026-11-11T19:00:00',
    end: '2026-11-11T20:00:00',
    recurrence: { freq: 'semanal', interval: 1, weekdays: [1, 3], end: { kind: 'nunca' } },
    ...patch,
  });
const snap = (events: StudyEvent[], exceptions: DataSnapshot['exceptions'] = []): DataSnapshot =>
  dataSnapshotSchema.parse(makeSnapshot({ events, exceptions }));
const days = (s: DataSnapshot, from = '2026-11-01', to = '2026-12-31') =>
  expandEvents(s.events, s.exceptions, { from, to }).map(
    (o) => `${o.start.slice(5, 16)} ${o.id.split('@')[0]}`,
  );
let n = 0;
const newId = () => `nova-${++n}`;
const CREATED = '2026-11-20T09:00:00';
const valid = (s: DataSnapshot) => dataSnapshotSchema.parse(s);

describe('moveEvent: avulso', () => {
  it('troca início e término', () => {
    const s = snap([task('a', { start: '2026-11-10T09:00:00', end: '2026-11-10T10:00:00' })]);
    const out = valid(
      moveEvent(
        s,
        'a',
        'esta',
        { start: '2026-11-12T11:00:00', end: '2026-11-12T12:00:00' },
        newId,
        CREATED,
      ),
    );
    expect(out.events[0]).toMatchObject({
      start: '2026-11-12T11:00:00',
      end: '2026-11-12T12:00:00',
    });
  });

  it('id desconhecido não muda nada', () => {
    const s = snap([task('a')]);
    expect(moveEvent(s, 'x', 'esta', { start: 'a', end: 'b' }, newId, CREATED)).toBe(s);
  });
});

describe('moveEvent: ocorrência recorrente', () => {
  const to = (date: string, time = '19:00') => ({
    start: `${date}T${time}:00`,
    end: `${date}T${String(Number(time.slice(0, 2)) + 1).padStart(2, '0')}${time.slice(2)}:00`,
  });

  it('somente esta: exceção alterada com o id da data original', () => {
    const s = snap([training()]);
    const out = valid(
      moveEvent(s, 'treino@2026-11-16', 'esta', to('2026-11-17', '08:00'), newId, CREATED),
    );
    expect(out.exceptions).toEqual([
      expect.objectContaining({
        id: 'treino@2026-11-16',
        originalDate: '2026-11-16',
        kind: 'alterada',
        changes: { start: '2026-11-17T08:00:00', end: '2026-11-17T09:00:00' },
      }),
    ]);
    const list = days(out, '2026-11-15', '2026-11-18');
    expect(list).toEqual(['11-17T08:00 treino', '11-18T19:00 treino']);
  });

  it('somente esta: voltar ao lugar original tira o horário pontual (e a exceção vazia)', () => {
    const s = snap([training()]);
    const moved = moveEvent(s, 'treino@2026-11-16', 'esta', to('2026-11-17'), newId, CREATED);
    const back = valid(
      moveEvent(moved, 'treino@2026-11-16', 'esta', to('2026-11-16'), newId, CREATED),
    );
    expect(back.exceptions).toEqual([]);
  });

  it('somente esta: mantém título, status e subtarefas da exceção', () => {
    const s = snap(
      [training()],
      [
        {
          id: 'treino@2026-11-16',
          eventId: 'treino',
          originalDate: '2026-11-16',
          kind: 'alterada',
          changes: { title: 'Treino leve' },
          status: 'concluido',
        },
      ],
    );
    const out = valid(moveEvent(s, 'treino@2026-11-16', 'esta', to('2026-11-20'), newId, CREATED));
    expect(out.exceptions[0]).toMatchObject({
      status: 'concluido',
      changes: { title: 'Treino leve', start: '2026-11-20T19:00:00' },
    });
  });

  it('borda: para um dia que já tem outra ocorrência da série (as duas aparecem)', () => {
    const out = valid(
      moveEvent(
        snap([training()]),
        'treino@2026-11-16',
        'esta',
        to('2026-11-18', '07:00'),
        newId,
        CREATED,
      ),
    );
    expect(days(out, '2026-11-18', '2026-11-18')).toEqual(
      ['11-18T19:00 treino', '11-18T07:00 treino'].sort((a, b) => (a < b ? 1 : -1)),
    );
    expect(new Set(out.exceptions.map((e) => e.id)).size).toBe(out.exceptions.length);
  });

  it('borda: para fora da janela visível (aparece na janela do destino)', () => {
    const out = valid(
      moveEvent(snap([training()]), 'treino@2026-11-30', 'esta', to('2027-01-05'), newId, CREATED),
    );
    expect(days(out, '2026-11-29', '2026-12-01')).toEqual([]);
    expect(days(out, '2027-01-01', '2027-01-06')).toContain('01-05T19:00 treino');
  });

  it('borda: para antes da data inicial da série', () => {
    const out = valid(
      moveEvent(snap([training()]), 'treino@2026-11-11', 'esta', to('2026-11-05'), newId, CREATED),
    );
    expect(days(out, '2026-11-01', '2026-11-12')).toEqual(['11-05T19:00 treino']);
  });

  it('esta e as próximas: corta na véspera e desloca a regra (seg/qua → ter/qui)', () => {
    const out = valid(
      moveEvent(
        snap([training()]),
        'treino@2026-11-16',
        'proximas',
        to('2026-11-17'),
        newId,
        CREATED,
      ),
    );
    const [old, next] = out.events;
    expect(old?.recurrence?.end).toEqual({ kind: 'em', date: '2026-11-15' });
    expect(next?.recurrence?.weekdays).toEqual([2, 4]);
    expect(days(out, '2026-11-09', '2026-11-22')).toEqual([
      '11-11T19:00 treino',
      '11-17T19:00 nova-' + n,
      '11-19T19:00 nova-' + n,
    ]);
  });

  it('esta e as próximas: “após N” leva só o que resta, e as exceções seguintes vão junto', () => {
    const counted = training({
      recurrence: {
        freq: 'semanal',
        interval: 1,
        weekdays: [1, 3],
        end: { kind: 'apos', count: 6 },
      },
    });
    const s = snap(
      [counted],
      [
        {
          id: 'treino@2026-11-23',
          eventId: 'treino',
          originalDate: '2026-11-23',
          kind: 'alterada',
          status: 'concluido',
        },
        { id: 'treino@2026-11-25', eventId: 'treino', originalDate: '2026-11-25', kind: 'pulada' },
      ],
    );
    const out = valid(
      moveEvent(s, 'treino@2026-11-18', 'proximas', to('2026-11-19'), newId, CREATED),
    );
    const next = out.events[1]!;
    // 11/11, 16/11 ficam; 18/11 é a 3ª (índice 2): restam 4.
    expect(next.recurrence?.end).toEqual({ kind: 'apos', count: 4 });
    expect(out.exceptions.map((e) => e.id).sort()).toEqual(
      [`${next.id}@2026-11-24`, `${next.id}@2026-11-26`].sort(),
    );
    expect(out.exceptions.find((e) => e.kind === 'alterada')?.status).toBe('concluido');
  });

  it('todas: a série inteira anda o mesmo tanto (âncora, regra, término e exceções)', () => {
    const ending = training({
      recurrence: {
        freq: 'semanal',
        interval: 1,
        weekdays: [1, 3],
        end: { kind: 'em', date: '2026-11-30' },
      },
    });
    const s = snap(
      [ending],
      [
        {
          id: 'treino@2026-11-16',
          eventId: 'treino',
          originalDate: '2026-11-16',
          kind: 'alterada',
          status: 'concluido',
        },
      ],
    );
    const out = valid(
      moveEvent(s, 'treino@2026-11-18', 'todas', to('2026-11-19', '07:30'), newId, CREATED),
    );
    const series = out.events[0]!;
    expect(series.start).toBe('2026-11-12T07:30:00');
    expect(series.end).toBe('2026-11-12T08:30:00');
    expect(series.recurrence).toMatchObject({
      weekdays: [2, 4],
      end: { kind: 'em', date: '2026-12-01' },
    });
    expect(out.exceptions).toEqual([
      expect.objectContaining({
        id: 'treino@2026-11-17',
        originalDate: '2026-11-17',
        status: 'concluido',
      }),
    ]);
  });

  it('a primeira ocorrência com “esta e as próximas” move a série inteira (sem série vazia)', () => {
    const out = valid(
      moveEvent(
        snap([training()]),
        'treino@2026-11-11',
        'proximas',
        to('2026-11-12'),
        newId,
        CREATED,
      ),
    );
    expect(out.events).toHaveLength(1);
    expect(out.events[0]?.start).toBe('2026-11-12T19:00:00');
  });

  it('mensal no último dia continua “último dia” quando cai no último', () => {
    const monthly = task('m', {
      start: '2026-01-31T10:00:00',
      end: '2026-01-31T11:00:00',
      recurrence: { freq: 'mensal', interval: 1, monthDay: 'ultimo', end: { kind: 'nunca' } },
    });
    const out = valid(
      moveEvent(
        snap([monthly]),
        'm@2026-02-28',
        'todas',
        { start: '2026-02-27T10:00:00', end: '2026-02-27T11:00:00' },
        newId,
        CREATED,
      ),
    );
    expect(out.events[0]?.recurrence?.monthDay).toBe(27);
  });
});
