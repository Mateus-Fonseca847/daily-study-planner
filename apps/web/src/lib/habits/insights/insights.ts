import type { Habit } from '@daily/shared';
import { CATALOG_BY_ID, LEVEL_NAMES } from '../../achievements/catalog';
import { daysBetween, parseDayKey, shiftDay } from '../../dates';
import type { HabitContext } from '../context';
import { dayState, firstDay, MAX_LOOKBACK_DAYS, type DayState } from '../engine';

/**
 * Estatísticas de um hábito (painel “Estatísticas”). Tudo puro: recebe o hábito, o contexto e o
 * dia de hoje. Regras iguais às do resto do app: só dias previstos na agenda contam; descanso não
 * conta contra (sai do denominador); hoje pendente ainda não conta; cumprir num dia de descanso
 * conta como feito; água = meta do dia batida (o `dayState` já trata as fontes).
 */

export type InsightPeriod = '30d' | '90d' | '12m';

export const INSIGHT_PERIODS: readonly { id: InsightPeriod; label: string; long: string }[] = [
  { id: '30d', label: '30 dias', long: '30 dias' },
  { id: '90d', label: '90 dias', long: '90 dias' },
  { id: '12m', label: '12 meses', long: '12 meses' },
];

export const DEFAULT_PERIOD: InsightPeriod = '90d';

const PERIOD_DAYS: Record<InsightPeriod, number> = { '30d': 30, '90d': 90, '12m': 365 };

export interface Range {
  from: string;
  to: string;
}

/** Os últimos N dias até hoje (12 meses = 365 dias). */
export function periodRange(period: InsightPeriod, today: string): Range {
  return { from: shiftDay(today, -(PERIOD_DAYS[period] - 1)), to: today };
}

/** O período de mesmo tamanho imediatamente antes. */
export function previousRange(period: InsightPeriod, today: string): Range {
  const days = PERIOD_DAYS[period];
  const to = shiftDay(today, -days);
  return { from: shiftDay(to, -(days - 1)), to };
}

/** Estados que entram nas contas (o mesmo critério da taxa e da sequência). */
const counts = (state: DayState): boolean =>
  state === 'feito' || state === 'parcial' || state === 'perdido';

export interface Ratio {
  done: number;
  /** Dias previstos (descanso fora). */
  scheduled: number;
  /** 0–100, ou `null` sem dias previstos. */
  percent: number | null;
}

const ratio = (done: number, scheduled: number): Ratio => ({
  done,
  scheduled,
  percent: scheduled === 0 ? null : Math.round((done / scheduled) * 100),
});

function eachDay(range: Range, fn: (day: string) => void): void {
  const span = daysBetween(range.from, range.to);
  for (let i = 0; i <= span; i += 1) fn(shiftDay(range.from, i));
}

/** Constância no intervalo: dias feitos ÷ dias previstos. */
export function consistency(habit: Habit, ctx: HabitContext, range: Range): Ratio {
  let done = 0;
  let scheduled = 0;
  eachDay(range, (day) => {
    const state = dayState(habit, day, ctx);
    if (!counts(state)) return;
    scheduled += 1;
    if (state === 'feito') done += 1;
  });
  return ratio(done, scheduled);
}

export interface WeekdayStat extends Ratio {
  /** 0 = domingo … 6 = sábado. */
  weekday: number;
}

/** Conclusão por dia da semana (DOM a SÁB), só nos dias previstos. */
export function weekdayFrequency(habit: Habit, ctx: HabitContext, range: Range): WeekdayStat[] {
  const done = [0, 0, 0, 0, 0, 0, 0];
  const scheduled = [0, 0, 0, 0, 0, 0, 0];
  eachDay(range, (day) => {
    const state = dayState(habit, day, ctx);
    if (!counts(state)) return;
    const w = parseDayKey(day).getDay();
    scheduled[w]! += 1;
    if (state === 'feito') done[w]! += 1;
  });
  return done.map((d, weekday) => ({ weekday, ...ratio(d, scheduled[weekday]!) }));
}

export interface MonthStat extends Ratio {
  /** `yyyy-MM`. */
  month: string;
}

/** Constância mês a mês nos últimos `months` meses (o atual até hoje). */
export function monthlyTrend(
  habit: Habit,
  ctx: HabitContext,
  today: string,
  months: number,
): MonthStat[] {
  const result: MonthStat[] = [];
  const [y, m] = today.split('-').map(Number) as [number, number];
  for (let back = months - 1; back >= 0; back -= 1) {
    const index = y * 12 + (m - 1) - back;
    const month = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
    const from = `${month}-01`;
    const nextIndex = index + 1;
    const nextFirst = `${Math.floor(nextIndex / 12)}-${String((nextIndex % 12) + 1).padStart(2, '0')}-01`;
    const last = shiftDay(nextFirst, -1);
    const to = last < today ? last : today;
    result.push({ month, ...consistency(habit, ctx, { from, to }) });
  }
  return result;
}

/** Meses da tendência por período: 12 no período de 12 meses, 6 nos outros. */
export const trendMonths = (period: InsightPeriod): number => (period === '12m' ? 12 : 6);

/** Variação em pontos percentuais em relação ao período anterior (`null` sem base). */
export function change(current: Ratio, previous: Ratio): number | null {
  if (current.percent === null || previous.percent === null) return null;
  return current.percent - previous.percent;
}

export interface StreakRun {
  length: number;
  from: string | null;
  to: string | null;
}

export interface Records {
  current: StreakRun;
  best: StreakRun;
  /** Dias feitos em todo o histórico. */
  totalDone: number;
  /** Dias previstos em todo o histórico (para o estado vazio). */
  totalScheduled: number;
}

/**
 * Sequência atual e melhor (com as datas) e totais, num passe pelo histórico. Mesma regra do
 * `streaks`: dias não previstos e descanso não quebram nem somam; hoje pendente não quebra.
 */
export function records(habit: Habit, ctx: HabitContext): Records {
  const span = Math.min(MAX_LOOKBACK_DAYS, Math.max(0, daysBetween(firstDay(habit), ctx.today)));
  const first = shiftDay(ctx.today, -span);
  let run: StreakRun = { length: 0, from: null, to: null };
  let best: StreakRun = { ...run };
  let totalDone = 0;
  let totalScheduled = 0;
  for (let i = 0; i <= span; i += 1) {
    const day = shiftDay(first, i);
    const state = dayState(habit, day, ctx);
    if (counts(state)) totalScheduled += 1;
    if (state === 'feito') {
      totalDone += 1;
      run = { length: run.length + 1, from: run.from ?? day, to: day };
      if (run.length > best.length) best = { ...run };
    } else if (counts(state)) {
      run = { length: 0, from: null, to: null };
    }
  }
  return { current: run, best, totalDone, totalScheduled };
}

export interface Milestone {
  title: string;
  /** “Prata”; `null` em medalha de nível único. */
  level: string | null;
  target: number;
  remaining: number;
  /** 0–1, para a barra. */
  progress: number;
  unit: string;
}

/**
 * Próxima medalha ligada a este hábito: água → “Hidratado” (dias com a meta batida); os demais →
 * “Constância” (dias seguidos, pela sequência atual). Todos os níveis passados = `null`.
 */
export function nextMilestone(habit: Habit, rec: Records): Milestone | null {
  const id = habit.source === 'agua' ? 'hidratado' : 'constancia';
  const def = CATALOG_BY_ID.get(id);
  if (!def) return null;
  const value = id === 'hidratado' ? rec.totalDone : rec.current.length;
  const index = def.levels.findIndex((goal) => goal > value);
  if (index < 0) return null;
  const target = def.levels[index]!;
  const remaining = target - value;
  return {
    title: def.title,
    level: def.levels.length > 1 ? (LEVEL_NAMES[index] ?? null) : null,
    target,
    remaining,
    progress: value / target,
    unit: remaining === 1 ? 'dia' : 'dias',
  };
}

export interface HabitInsights {
  period: InsightPeriod;
  range: Range;
  consistency: Ratio;
  previous: Ratio;
  change: number | null;
  weekdays: WeekdayStat[];
  trend: MonthStat[];
  records: Records;
  milestone: Milestone | null;
  /** Sem nenhum dia previsto até hoje: o painel mostra o estado vazio. */
  empty: boolean;
}

export function habitInsights(
  habit: Habit,
  ctx: HabitContext,
  period: InsightPeriod,
): HabitInsights {
  const range = periodRange(period, ctx.today);
  const current = consistency(habit, ctx, range);
  const previous = consistency(habit, ctx, previousRange(period, ctx.today));
  const rec = records(habit, ctx);
  return {
    period,
    range,
    consistency: current,
    previous,
    change: change(current, previous),
    weekdays: weekdayFrequency(habit, ctx, range),
    trend: monthlyTrend(habit, ctx, ctx.today, trendMonths(period)),
    records: rec,
    milestone: nextMilestone(habit, rec),
    empty: rec.totalScheduled === 0 && rec.totalDone === 0,
  };
}

/** “+12 pontos” / “−5 pontos” / “igual”. */
export function changeLabel(delta: number | null, period: InsightPeriod): string | null {
  if (delta === null) return null;
  const label = INSIGHT_PERIODS.find((p) => p.id === period)!.long;
  if (delta === 0) return `Igual aos ${label} anteriores`;
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  return `${sign}${abs} ${abs === 1 ? 'ponto' : 'pontos'} vs. ${label} anteriores`;
}

/** Estado de cada dia do mês para a imagem de compartilhar. */
export function monthShareDays(
  habit: Habit,
  ctx: HabitContext,
  month: string,
): Record<string, 'feito' | 'previsto' | 'descanso' | 'fora' | 'futuro'> {
  const days: Record<string, 'feito' | 'previsto' | 'descanso' | 'fora' | 'futuro'> = {};
  for (let day = `${month}-01`; day.startsWith(month); day = shiftDay(day, 1)) {
    const state = dayState(habit, day, ctx);
    days[day] =
      state === 'feito'
        ? 'feito'
        : state === 'descanso'
          ? 'descanso'
          : state === 'nao-agendado'
            ? 'fora'
            : state === 'futuro'
              ? 'futuro'
              : 'previsto';
  }
  return days;
}

/** Constância do mês (até hoje, se for o mês atual). */
export function monthConsistency(habit: Habit, ctx: HabitContext, month: string): Ratio {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const last = shiftDay(next, -1);
  return consistency(habit, ctx, { from: `${month}-01`, to: last < ctx.today ? last : ctx.today });
}

/** Os últimos `count` meses (`yyyy-MM`), do atual para trás. */
export function recentMonths(today: string, count: number): string[] {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, back) => {
    const index = y * 12 + (m - 1) - back;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}
