import { describe, expect, it } from 'vitest';
import {
  EVERY_DAY,
  type DataSnapshot,
  type Habit,
  type OccurrenceException,
  type StudyEvent,
} from '@daily/shared';
import { makeSnapshot, task, timedTask } from '../data/test-utils';
import {
  chunk,
  isAllDay,
  planKey,
  planReminders,
  REMINDER_CAP,
  taskDetail,
  type ReminderSettings,
} from './plan';
import { deviceTimeZone, localToUtc, utcToLocal } from './zone';

const SP = 'America/Sao_Paulo';
const settings = (patch: Partial<ReminderSettings> = {}): ReminderSettings => ({
  tasks: true,
  habits: true,
  showTitle: false,
  allDayTime: '09:00',
  timeZone: SP,
  ...patch,
});
/** “Agora” = 07/12/2026 10:00 em São Paulo (13:00 UTC). */
const NOW = new Date('2026-12-07T13:00:00Z');

const timed = (id: string, start: string, reminders: number[], patch: Partial<StudyEvent> = {}) =>
  timedTask(id, null, {
    start: `${start}:00`,
    end: `${start}:00`,
    reminders: reminders.map((beforeMin) => ({ beforeMin })),
    ...patch,
  });

const habit = (id: string, patch: Partial<Habit> = {}): Habit => ({
  id,
  name: `Hábito ${id}`,
  icon: 'dumbbell',
  color: 'ciano',
  type: 'check',
  unit: '',
  source: 'manual',
  rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: null, time: null }],
  createdAt: '2026-11-01T08:00:00',
  archivedAt: null,
  endsOn: null,
  order: 0,
  reminder: { time: '07:30', enabled: true },
  ...patch,
});

const plan = (patch: Partial<DataSnapshot>, s = settings(), now = NOW) =>
  planReminders(makeSnapshot(patch), now, s);
const ids = (patch: Partial<DataSnapshot>, s = settings(), now = NOW) =>
  plan(patch, s, now).map((r) => r.id);

describe('tarefas', () => {
  it('lembrete X min antes, em UTC, com id determinístico, detalhe e destino', () => {
    expect(plan({ events: [timed('e1', '2026-12-07T14:00', [15])] })).toEqual([
      {
        id: 'tarefa:e1@2026-12-07:15',
        tipo: 'tarefa',
        quando: '2026-12-07T16:45:00.000Z',
        detalhe: 'Tarefa às 14:00',
        url: '/calendario?visao=dia&data=2026-12-07',
      },
    ]);
  });

  it('o título só vai quando a pessoa escolheu mostrá-lo', () => {
    const [r] = plan(
      { events: [timed('e1', '2026-12-07T14:00', [0])] },
      settings({ showTitle: true }),
    );
    expect(r?.titulo).toBe('Bloco e1');
  });

  it('janela de 14 dias: o que já passou e o que está além dela ficam de fora', () => {
    const events = [
      timed('passou', '2026-12-07T10:10', [15]), // 09:55 < agora
      timed('limite', '2026-12-21T10:00', [0]), // exatamente 14 dias
      timed('longe', '2026-12-21T10:01', [0]),
      timed('antes', '2026-12-30T10:00', [10 * 1440]), // começa depois, dispara dentro
    ];
    expect(ids({ events })).toEqual([
      'tarefa:antes@2026-12-30:14400',
      'tarefa:limite@2026-12-21:0',
    ]);
  });

  it('concluída e cancelada não lembram; sem lembretes, nada', () => {
    const events = [
      timed('ok', '2026-12-08T10:00', [0], { status: 'concluido' }),
      timed('x', '2026-12-08T10:00', [0], { status: 'cancelado' }),
      timed('sem', '2026-12-08T10:00', []),
      { ...timed('nada', '2026-12-08T10:00', []), reminders: undefined },
    ];
    expect(ids({ events })).toEqual([]);
  });

  it('“dia inteiro” (23:59 ou 00:00): na hora escolhida, antecedência em dias', () => {
    const events = [
      task('d', {
        start: '2026-12-09T23:59:00',
        end: '2026-12-09T23:59:00',
        reminders: [{ beforeMin: 0 }, { beforeMin: 1440 }],
      }),
    ];
    expect(
      plan({ events }, settings({ allDayTime: '08:30' })).map((r) => [r.quando, r.detalhe]),
    ).toEqual([
      ['2026-12-08T11:30:00.000Z', 'Tarefa em 09/12'],
      ['2026-12-09T11:30:00.000Z', 'Tarefa hoje'],
    ]);
    expect(isAllDay('2026-12-09T00:00:00')).toBe(true);
    expect(isAllDay('2026-12-09T08:00:00')).toBe(false);
  });

  it('séries: uma por ocorrência; pulada, concluída só nela e movida (id fica na data original)', () => {
    const series = timed('s1', '2026-12-08T09:00', [30], {
      recurrence: { freq: 'diaria', interval: 1, end: { kind: 'apos', count: 4 } },
    });
    const exceptions: OccurrenceException[] = [
      { id: 's1@2026-12-09', eventId: 's1', originalDate: '2026-12-09', kind: 'pulada' },
      {
        id: 's1@2026-12-10',
        eventId: 's1',
        originalDate: '2026-12-10',
        kind: 'alterada',
        status: 'concluido',
      },
      {
        id: 's1@2026-12-11',
        eventId: 's1',
        originalDate: '2026-12-11',
        kind: 'alterada',
        changes: { start: '2026-12-12T15:00:00', end: '2026-12-12T15:00:00' },
      },
    ];
    expect(plan({ events: [series], exceptions }).map((r) => [r.id, r.quando])).toEqual([
      ['tarefa:s1@2026-12-08:30', '2026-12-08T11:30:00.000Z'],
      ['tarefa:s1@2026-12-11:30', '2026-12-12T17:30:00.000Z'],
    ]);
  });

  it('id que o banco não aceita não gera lembrete', () => {
    expect(ids({ events: [timed('com espaço', '2026-12-08T10:00', [0])] })).toEqual([]);
    expect(ids({ habits: [habit('com espaço')] })).toEqual([]);
    expect(ids({ events: [timed('ontem', '2026-12-06T10:00', [0])] })).toEqual([]);
  });

  it('categoria desligada não gera nada', () => {
    expect(
      ids({ events: [timed('e', '2026-12-08T10:00', [0])] }, settings({ tasks: false })),
    ).toEqual([]);
  });

  it('detalhe: tipo, dia (se não for o do disparo) e hora', () => {
    expect(taskDetail('prova', '2026-12-09', '08:00', '2026-12-08')).toBe(
      'Prova em 09/12 às 08:00',
    );
    expect(taskDetail('especial', '2026-12-08', '19:00', '2026-12-08')).toBe(
      'Compromisso às 19:00',
    );
  });
});

describe('hábitos', () => {
  it('no horário, nos dias agendados da janela; hoje já passou das 07:30', () => {
    const r = plan({ habits: [habit('h1')] });
    expect(r).toHaveLength(14);
    expect(r[0]).toEqual({
      id: 'habito:h1:2026-12-08',
      tipo: 'habito',
      quando: '2026-12-08T10:30:00.000Z',
      detalhe: 'Hoje às 07:30',
      url: '/habitos',
    });
    expect(r.at(-1)?.id).toBe('habito:h1:2026-12-21');
  });

  it('agenda (dias da semana), descanso, já feito hoje, arquivado e desligado', () => {
    const tarde = habit('h1', { reminder: { time: '20:00', enabled: true } });
    const weekdays = habit('h2', {
      rules: [
        {
          since: '2026-11-01',
          repeat: { kind: 'dias-da-semana', days: [1] },
          target: null,
          time: null,
        },
      ],
    });
    expect(ids({ habits: [weekdays] })).toEqual(['habito:h2:2026-12-14', 'habito:h2:2026-12-21']);

    const all = ids({
      habits: [tarde],
      restDays: [
        { id: 'rest:h1:2026-12-09', habitId: 'h1', date: '2026-12-09' },
        { id: 'rest:*:2026-12-10', habitId: null, date: '2026-12-10' },
      ],
    });
    expect(all[0]).toBe('habito:h1:2026-12-07');
    expect(all).not.toContain('habito:h1:2026-12-09');
    expect(all).not.toContain('habito:h1:2026-12-10');

    const done = ids({
      habits: [tarde],
      habitLogs: [
        {
          id: 'h1:2026-12-07',
          habitId: 'h1',
          date: '2026-12-07',
          value: 1,
          updatedAt: '2026-12-07T09:00:00',
        },
      ],
    });
    expect(done[0]).toBe('habito:h1:2026-12-08');

    expect(ids({ habits: [habit('h1', { archivedAt: '2026-12-01T10:00:00' })] })).toEqual([]);
    expect(ids({ habits: [habit('h1', { endsOn: '2026-12-09' })] })).toEqual([
      'habito:h1:2026-12-08',
      'habito:h1:2026-12-09',
    ]);
    expect(ids({ habits: [habit('h1', { reminder: { time: '07:30', enabled: false } })] })).toEqual(
      [],
    );
    expect(ids({ habits: [habit('h1', { reminder: undefined })] })).toEqual([]);
    expect(ids({ habits: [habit('h1')] }, settings({ habits: false }))).toEqual([]);
  });
});

describe('teto e lotes', () => {
  it('no máximo 300, os mais próximos', () => {
    const events = Array.from({ length: 40 }, (_, i) =>
      timed(
        `e${i}`,
        `2026-12-${String(8 + (i % 10)).padStart(2, '0')}T${String(8 + Math.floor(i / 10)).padStart(2, '0')}:00`,
        [0, 5, 10],
      ),
    );
    const habits = Array.from({ length: 20 }, (_, i) => habit(`h${i}`));
    const r = plan({ events, habits });
    expect(r).toHaveLength(REMINDER_CAP);
    expect([...r].sort((a, b) => a.quando.localeCompare(b.quando))).toEqual(r);
    expect(chunk(r).map((c) => c.length)).toEqual([100, 100, 100]);
    expect(planKey(r)).toBe(planKey(plan({ events, habits })));
  });
});

describe('hora local → UTC', () => {
  it('virada de mês e de ano', () => {
    const r = plan(
      { events: [timed('ano', '2027-01-01T00:30', [60])] },
      settings(),
      new Date('2026-12-31T12:00:00Z'),
    );
    expect(r[0]?.quando).toBe('2027-01-01T02:30:00.000Z'); // 31/12 23:30 em São Paulo
    expect(localToUtc('2026-11-30', '23:30', SP).toISOString()).toBe('2026-12-01T02:30:00.000Z');
  });

  it('ano bissexto', () => {
    expect(localToUtc('2028-02-29', '22:00', SP).toISOString()).toBe('2028-03-01T01:00:00.000Z');
    expect(utcToLocal(new Date('2028-03-01T01:00:00Z'), SP)).toEqual({
      date: '2028-02-29',
      time: '22:00',
    });
  });

  it('horário de verão: salto (a hora vai para depois) e volta (fica a primeira)', () => {
    const NY = 'America/New_York';
    expect(localToUtc('2027-03-14', '02:30', NY).toISOString()).toBe('2027-03-14T07:30:00.000Z'); // 03:30 EDT
    expect(localToUtc('2027-03-14', '05:00', NY).toISOString()).toBe('2027-03-14T09:00:00.000Z');
    expect(localToUtc('2027-11-07', '01:30', NY).toISOString()).toBe('2027-11-07T05:30:00.000Z'); // 1ª vez (EDT)
    expect(localToUtc('2027-11-07', '05:00', NY).toISOString()).toBe('2027-11-07T10:00:00.000Z');
    // São Paulo ainda tinha horário de verão em 2018: a meia-noite de 04/11 não existiu.
    expect(localToUtc('2018-11-04', '00:00', SP).toISOString()).toBe('2018-11-04T03:00:00.000Z');
  });

  it('o fuso do aparelho decide: a mesma tarefa em Lisboa', () => {
    const r = plan(
      { events: [timed('e', '2026-12-08T09:00', [0])] },
      settings({ timeZone: 'Europe/Lisbon' }),
    );
    expect(r[0]?.quando).toBe('2026-12-08T09:00:00.000Z');
  });

  it('fuso do aparelho: o do navegador (ou São Paulo)', () => {
    expect(deviceTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});
