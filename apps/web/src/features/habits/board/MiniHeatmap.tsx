import { useMemo } from 'react';
import type { Habit } from '@daily/shared';
import { cn } from '../../../lib/cn';
import { dayState, type HabitContext } from '../../../lib/habits';
import { boardWeeks } from '../../../lib/habits/board';
import { weekStart } from '../../../lib/habits/matrix';
import { habitCellKind } from '../HabitHeatmap';
import { cellClass } from '../HeatGrid';

interface MiniHeatmapProps {
  habit: Habit;
  ctx: HabitContext;
  /** Dia escolhido no Painel (destacado). */
  date: string;
  weeks: number;
  /** Célula em px (calculada pela grade a partir dos tokens). */
  cell: number;
}

/**
 * Heatmap compacto do cartão do Painel: 7 linhas (domingo a sábado) × as últimas semanas que
 * cabem, nas cores do heatmap anual. Decorativo (o cartão e o botão já dizem o estado).
 */
export function MiniHeatmap({ habit, ctx, date, weeks, cell }: MiniHeatmapProps) {
  const columns = useMemo(() => boardWeeks(ctx.today, weeks, weekStart), [ctx.today, weeks]);
  const size = `${cell}px`;

  return (
    <span
      aria-hidden
      data-testid="mini-heatmap"
      data-weeks={weeks}
      className="grid grid-flow-col justify-end gap-board-heat-gap"
      style={{ gridTemplateRows: `repeat(7, ${size})`, gridAutoColumns: size }}
    >
      {columns.flat().map((day) => (
        <span
          key={day}
          data-date={day}
          data-state={dayState(habit, day, ctx)}
          className={cn(
            'rounded-board-heat',
            cellClass(habitCellKind(habit, day, ctx)),
            day === date ? 'heat-selected' : day === ctx.today && 'heat-today',
          )}
        />
      ))}
    </span>
  );
}
