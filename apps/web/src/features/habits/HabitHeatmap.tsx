import { useMemo } from 'react';
import type { Habit } from '@daily/shared';
import {
  dayConsistency,
  dayState,
  levelOfRatio,
  levelOn,
  weekColumns,
  type HabitContext,
} from '../../lib/habits';
import { formatLongDay } from '../../lib/habits/summary';
import { HeatGrid, HeatLegend, type CellKind, type CellView } from './HeatGrid';

/** Tipo visual da célula de um hábito num dia (mini calendário do Painel). */
export function habitCellKind(habit: Habit, date: string, ctx: HabitContext): CellKind {
  const state = dayState(habit, date, ctx);
  if (state === 'futuro') return 'future';
  if (state === 'nao-agendado') return 'off';
  if (state === 'descanso') return 'rest';
  return levelOn(habit, date, ctx);
}

interface AggregateHeatmapProps {
  habits: readonly Habit[];
  ctx: HabitContext;
  from: string;
  to: string;
}

/** Heatmap agregado (consistência por dia) na cor do Daily. */
export function AggregateHeatmap({ habits, ctx, from, to }: AggregateHeatmapProps) {
  const columns = useMemo(() => weekColumns(from, to), [from, to]);

  const cell = (date: string): CellView => {
    if (date > ctx.today) return { kind: 'future', label: `${formatLongDay(date)} — dia futuro` };
    const day = dayConsistency(habits, date, ctx);
    if (day.percent === null) {
      return { kind: 'off', label: `${formatLongDay(date)} — nenhum hábito agendado` };
    }
    return {
      kind: levelOfRatio(day.percent / 100),
      label: `${formatLongDay(date)} — ${day.done} de ${day.scheduled} hábitos cumpridos (${day.percent}%)`,
    };
  };

  return (
    <div>
      <HeatGrid
        columns={columns}
        from={from}
        to={to}
        today={ctx.today}
        colorClass="habit-amarelo"
        cell={cell}
        caption="Consistência diária dos hábitos"
        initialDate={to < ctx.today ? to : ctx.today}
      />
      <HeatLegend colorClass="habit-amarelo" />
    </div>
  );
}
