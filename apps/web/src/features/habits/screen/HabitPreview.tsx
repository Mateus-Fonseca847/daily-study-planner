import { useMemo } from 'react';
import type { Habit } from '@daily/shared';
import { cn } from '../../../lib/cn';
import { rate, streaks, type HabitContext } from '../../../lib/habits';
import { boardWeeks } from '../../../lib/habits/board';
import { weekStart } from '../../../lib/habits/matrix';
import { PREVIEW_WEEKS, samplePreview } from '../../../lib/habits/screen';
import { formatDays } from '../../../lib/stats/format';
import { habitCellKind } from '../HabitHeatmap';
import { habitColorClass } from '../habit-icons';
import { cellClass } from '../HeatGrid';

interface HabitPreviewProps {
  /** Hábito existente (histórico real); ausente = padrão de exemplo. */
  habit?: Habit | undefined;
  /** Cor escolhida agora (a pré-visualização muda ao vivo). */
  color: string;
  ctx: HabitContext;
  today: string;
}

/** Taxa dos últimos 30 dias, como no Perfil. */
const RATE_DAYS = 30;

/** Cartão de pré-visualização: heatmap grande na cor escolhida e, se existir, Sequência/Melhor/Taxa. */
export function HabitPreview({ habit, color, ctx, today }: HabitPreviewProps) {
  const columns = useMemo(() => boardWeeks(today, PREVIEW_WEEKS, weekStart), [today]);
  const sample = useMemo(() => samplePreview(PREVIEW_WEEKS), []);
  const stats = useMemo(() => {
    if (!habit) return null;
    const s = streaks(habit, ctx);
    const r = rate(habit, ctx, RATE_DAYS);
    return { current: s.current, best: s.best, percent: r.percent };
  }, [habit, ctx]);

  return (
    <section
      aria-label="Pré-visualização"
      data-testid="habit-preview"
      data-color={color}
      className={cn('flex flex-col gap-3 rounded-card bg-surface p-4', habitColorClass(color))}
    >
      <div
        aria-hidden
        className="grid grid-flow-col gap-board-heat-gap"
        style={{
          gridTemplateRows: 'repeat(7, auto)',
          gridTemplateColumns: `repeat(${PREVIEW_WEEKS}, minmax(0, 1fr))`,
        }}
      >
        {columns.map((week, w) =>
          week.map((day, d) => (
            <span
              key={day}
              className={cn(
                'aspect-square rounded-board-heat',
                habit ? cellClass(habitCellKind(habit, day, ctx)) : cellClass(sample[w]![d]!),
                habit && day === today && 'heat-today',
              )}
            />
          )),
        )}
      </div>
      {stats ? (
        <dl className="flex items-center justify-around gap-2 text-sm">
          <div className="flex flex-col items-center">
            <dt className="text-muted">Sequência</dt>
            <dd className="font-semibold text-fg">{formatDays(stats.current)}</dd>
          </div>
          <div className="flex flex-col items-center">
            <dt className="text-muted">Melhor</dt>
            <dd className="font-semibold text-fg">{formatDays(stats.best)}</dd>
          </div>
          <div className="flex flex-col items-center">
            <dt className="text-muted">Taxa (30 dias)</dt>
            <dd className="font-semibold text-fg">
              {stats.percent === null ? '—' : `${stats.percent}%`}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-center text-sm text-muted">Exemplo: o seu histórico aparece aqui.</p>
      )}
    </section>
  );
}
