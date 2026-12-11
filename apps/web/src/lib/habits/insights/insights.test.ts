import { describe, expect, it } from 'vitest';
import { EVERY_DAY, habitLogId, habitSchema, restDayId, type Habit } from '@daily/shared';
import { shiftDay } from '../../dates';
import { buildHabitContext } from '../context';
import {
  changeLabel,
  consistency,
  habitInsights,
  monthConsistency,
  monthlyTrend,
  monthShareDays,
  nextMilestone,
  periodRange,
  previousRange,
  recentMonths,
  records,
  weekdayFrequency,
} from './insights';

/** Terça-feira. */
const TODAY = '2026-11-10';

const habit = (
  over: Partial<Habit> = {},
  repeat = EVERY_DAY,
  since = '2026-08-01',
  target: number | null = null,
): Habit =>
  habitSchema.parse({
    id: 'h',
    name: 'Leitura',
    icon: 'book-open',
    color: 'ciano',
    type: 'check',
    unit: '',
    source: 'manual',
    rules: [{ since, repeat, target, time: null }],
    createdAt: `${since}T08:00:00`,
    order: 0,
    ...over,
  });

const log = (date: string, value = 1) => ({
  id: habitLogId('h', date),
  habitId: 'h',
  date,
  value,
  updatedAt: `${date}T09:00:00`,
});

const ctxOf = (
  dates: string[],
  extra: { restDays?: { habitId: string | null; date: string }[]; water?: [string, number][] } = {},
) =>
  buildHabitContext(
    {
      habitLogs: dates.map((d) => log(d)),
      waterLogs: (extra.water ?? []).map(([date, ml], i) => ({
        id: `w${i}`,
        date,
        ml,
        time: '10:00',
      })),
      focusSessions: [],
      restDays: (extra.restDays ?? []).map((r) => ({ id: restDayId(r.habitId, r.date), ...r })),
    },
    TODAY,
  );

const lastDays = (n: number, from = TODAY) =>
  Array.from({ length: n }, (_, i) => shiftDay(from, -i));

describe('períodos', () => {
  it('30 dias, 90 dias e 12 meses terminam hoje; o anterior encosta no começo', () => {
    expect(periodRange('30d', TODAY)).toEqual({ from: '2026-10-12', to: TODAY });
    expect(periodRange('90d', TODAY).from).toBe('2026-08-13');
    expect(periodRange('12m', TODAY).from).toBe('2025-11-11');
    expect(previousRange('30d', TODAY)).toEqual({ from: '2026-09-12', to: '2026-10-11' });
  });
});

describe('constância', () => {
  it('feitos ÷ previstos; hoje pendente não conta', () => {
    const h = habit();
    // feito nos 10 dias até ontem; hoje sem registro
    const ctx = ctxOf(lastDays(10, '2026-11-09'));
    expect(consistency(h, ctx, { from: '2026-10-31', to: TODAY })).toEqual({
      done: 10,
      scheduled: 10,
      percent: 100,
    });
    expect(consistency(h, ctx, { from: '2026-10-21', to: TODAY })).toMatchObject({
      done: 10,
      scheduled: 20,
      percent: 50,
    });
  });

  it('descanso sai do denominador; cumprir no descanso conta como feito', () => {
    const h = habit();
    const ctx = ctxOf(['2026-11-08'], {
      restDays: [
        { habitId: 'h', date: '2026-11-07' },
        { habitId: null, date: '2026-11-08' },
      ],
    });
    expect(consistency(h, ctx, { from: '2026-11-07', to: '2026-11-09' })).toEqual({
      done: 1,
      scheduled: 2,
      percent: 50,
    });
  });

  it('sem dias previstos: percent nulo', () => {
    expect(consistency(habit(), ctxOf([]), { from: '2026-01-01', to: '2026-01-31' }).percent).toBe(
      null,
    );
  });

  it('água: dia com a meta batida é concluído', () => {
    const water = habit(
      { source: 'agua', type: 'quantidade', unit: 'ml' },
      EVERY_DAY,
      '2026-08-01',
      2000,
    );
    const ctx = ctxOf([], {
      water: [
        ['2026-11-08', 2000],
        ['2026-11-09', 1200],
      ],
    });
    expect(consistency(water, ctx, { from: '2026-11-08', to: '2026-11-09' })).toEqual({
      done: 1,
      scheduled: 2,
      percent: 50,
    });
  });
});

describe('dias da semana', () => {
  it('só os dias da agenda (seg, qua, sex) têm denominador', () => {
    const h = habit({}, { kind: 'dias-da-semana', days: [1, 3, 5] }, '2026-10-01');
    // novembro: seg 02, qua 04, sex 06, seg 09 — feitos seg 02, seg 09 e qua 04
    const ctx = ctxOf(['2026-11-02', '2026-11-09', '2026-11-04']);
    const week = weekdayFrequency(h, ctx, { from: '2026-11-01', to: '2026-11-09' });
    expect(week.map((w) => w.scheduled)).toEqual([0, 2, 0, 1, 0, 1, 0]);
    expect(week[1]).toMatchObject({ done: 2, percent: 100 });
    expect(week[5]).toMatchObject({ done: 0, percent: 0 });
    expect(week[0]!.percent).toBeNull();
  });
});

describe('tendência mensal', () => {
  it('mês a mês até hoje, atravessando a virada do ano', () => {
    const h = habit({}, EVERY_DAY, '2025-10-01');
    const trend = monthlyTrend(h, ctxOf([]), '2026-02-10', 6);
    expect(trend.map((t) => t.month)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(trend[0]!.percent).toBeNull(); // antes do hábito
    expect(trend[1]!.scheduled).toBe(31);
    expect(trend[5]!.scheduled).toBe(10); // 01 a 10 (no contexto, hoje é novembro: já passaram)
  });

  it('variação em pontos; sem base = nula', () => {
    expect(changeLabel(12, '90d')).toBe('+12 pontos vs. 90 dias anteriores');
    expect(changeLabel(-1, '30d')).toBe('−1 ponto vs. 30 dias anteriores');
    expect(changeLabel(0, '12m')).toBe('Igual aos 12 meses anteriores');
    expect(changeLabel(null, '90d')).toBeNull();
  });
});

describe('recordes e marcos', () => {
  it('melhor sequência com datas, atual e total', () => {
    const h = habit({}, EVERY_DAY, '2026-10-01');
    const done = [
      ...lastDays(5, '2026-10-10'), // 06–10 out: 5 seguidos
      ...lastDays(3, '2026-11-09'), // 07–09 nov: atual 3
    ];
    const rec = records(h, ctxOf(done));
    expect(rec.best).toEqual({ length: 5, from: '2026-10-06', to: '2026-10-10' });
    expect(rec.current).toEqual({ length: 3, from: '2026-11-07', to: '2026-11-09' });
    expect(rec.totalDone).toBe(8);
  });

  it('próxima medalha: Constância pela sequência atual (limites 7 → bronze)', () => {
    const h = habit();
    const rec = (n: number) => ({
      current: { length: n, from: null, to: null },
      best: { length: n, from: null, to: null },
      totalDone: n,
      totalScheduled: n,
    });
    expect(nextMilestone(h, rec(6))).toMatchObject({
      title: 'Constância',
      level: 'Bronze',
      remaining: 1,
      unit: 'dia',
    });
    expect(nextMilestone(h, rec(7))).toMatchObject({ level: 'Prata', target: 30, remaining: 23 });
    expect(nextMilestone(h, rec(8))).toMatchObject({ level: 'Prata', remaining: 22 });
    expect(nextMilestone(h, rec(100))).toBeNull();
  });

  it('água: Hidratado pelos dias com a meta batida', () => {
    const water = habit(
      { source: 'agua', type: 'quantidade', unit: 'ml' },
      EVERY_DAY,
      '2026-08-01',
      2000,
    );
    const m = nextMilestone(water, {
      current: { length: 0, from: null, to: null },
      best: { length: 0, from: null, to: null },
      totalDone: 26,
      totalScheduled: 40,
    });
    expect(m).toMatchObject({ title: 'Hidratado', level: 'Prata', remaining: 4, unit: 'dias' });
  });
});

describe('habitInsights', () => {
  it('hábito sem histórico (começa hoje) = vazio', () => {
    const h = habit({}, EVERY_DAY, TODAY);
    const insights = habitInsights(h, ctxOf([]), '90d');
    expect(insights.empty).toBe(true);
    expect(insights.consistency.percent).toBeNull();
  });

  it('junta período, anterior, variação, dias da semana e tendência', () => {
    const h = habit({}, EVERY_DAY, '2026-06-01');
    const insights = habitInsights(h, ctxOf(lastDays(30, '2026-11-09')), '30d');
    expect(insights.empty).toBe(false);
    expect(insights.consistency).toMatchObject({ done: 29, scheduled: 29 }); // 12/10 a 09/11
    expect(insights.previous.percent).toBe(3); // 1 de 30
    expect(insights.change).toBe(97);
    expect(insights.weekdays).toHaveLength(7);
    expect(insights.trend).toHaveLength(6);
  });
});

describe('mês para compartilhar', () => {
  it('estados do mês: feito, previsto, descanso, fora da agenda e futuro', () => {
    const h = habit({}, { kind: 'dias-da-semana', days: [1, 2, 3, 4, 5] }, '2026-10-01');
    const ctx = ctxOf(['2026-11-02'], { restDays: [{ habitId: 'h', date: '2026-11-03' }] });
    const days = monthShareDays(h, ctx, '2026-11');
    expect(Object.keys(days)).toHaveLength(30);
    expect(days['2026-11-02']).toBe('feito');
    expect(days['2026-11-03']).toBe('descanso');
    expect(days['2026-11-04']).toBe('previsto');
    expect(days['2026-11-01']).toBe('fora'); // domingo
    expect(days['2026-11-20']).toBe('futuro');
  });

  it('constância do mês atual vai só até hoje', () => {
    const h = habit({}, EVERY_DAY, '2026-10-01');
    expect(monthConsistency(h, ctxOf(lastDays(9, '2026-11-09')), '2026-11')).toEqual({
      done: 9,
      scheduled: 9,
      percent: 100,
    });
  });

  it('últimos meses, atravessando o ano', () => {
    expect(recentMonths('2026-02-10', 4)).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
  });
});
