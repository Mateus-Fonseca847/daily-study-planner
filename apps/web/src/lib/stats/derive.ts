import {
  type FocusSession,
  type Habit,
  type HabitLog,
  type Preferences,
  type StudyEvent,
  type WaterLog,
} from '@daily/shared';
import { parseDayKey, shiftDay } from '../dates';
import { percentOf } from './format';

export interface StatsData {
  events: readonly StudyEvent[];
  habits: readonly Habit[];
  habitLogs: readonly HabitLog[];
  waterLogs: readonly WaterLog[];
  focusSessions: readonly FocusSession[];
  preferences: Preferences;
}

/** Índices por dia, montados uma vez para as consultas ficarem baratas. */
export interface StatsIndex {
  data: StatsData;
  /** ml por dia. */
  water: Map<string, number>;
}

export function buildIndex(data: StatsData): StatsIndex {
  const water = new Map<string, number>();
  for (const log of data.waterLogs) water.set(log.date, (water.get(log.date) ?? 0) + log.ml);

  return { data, water };
}

/* ───────────── Semana ───────────── */

/** Segunda a domingo da semana de `today`. */
export function weekDays(today: string): string[] {
  const weekday = parseDayKey(today).getDay(); // 0 = domingo
  const monday = shiftDay(today, -((weekday + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
}

export const sumBy = <T>(items: readonly T[], pick: (item: T) => number): number =>
  items.reduce((total, item) => total + pick(item), 0);

/** Soma do tempo de foco (segundos) por dia de início: cronômetro e registros manuais. */
export function focusSecondsByDay(
  sessions: readonly FocusSession[],
  days: readonly string[],
): { day: string; seconds: number }[] {
  const totals = new Map<string, number>(days.map((day) => [day, 0]));
  for (const session of sessions) {
    const key = session.startedAt.slice(0, 10);
    if (totals.has(key)) totals.set(key, (totals.get(key) ?? 0) + session.actualSec);
  }
  return days.map((day) => ({ day, seconds: totals.get(day) ?? 0 }));
}

/* ───────────── Água ───────────── */

export const waterOn = (index: StatsIndex, day: string): number => index.water.get(day) ?? 0;

/** % da meta de água (limitado a 100). */
export const waterPercent = (ml: number, goalMl: number): number => percentOf(ml, goalMl);

/* ───────────── Variação ───────────── */

export interface Variation {
  delta: number;
  /** `null` quando o período anterior foi zero (não há base de comparação). */
  percent: number | null;
}

export function variation(current: number, previous: number): Variation {
  return {
    delta: current - previous,
    percent: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null,
  };
}
