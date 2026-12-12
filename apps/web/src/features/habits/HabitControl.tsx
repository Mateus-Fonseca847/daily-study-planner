import { useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import type { Habit } from '@daily/shared';
import { cn } from '../../lib/cn';
import { useData } from '../../lib/data/app-store';
import type { HabitContext } from '../../lib/habits';
import { isDone, targetOn, valueOn } from '../../lib/habits';
import { stepFor } from '../../lib/habits/edit';
import { formatAmount } from '../../lib/habits/summary';
import { formatLiters } from '../../lib/stats/format';
import { WaterTrigger } from '../water/WaterPanel';

/** De onde vem o valor de um hábito automático. */
export const SOURCE_TEXT = {
  agua: 'Automático: água do dia',
  foco: 'Automático: tempo de foco',
  blocos: 'Automático: blocos de estudo',
} as const;

interface HabitControlProps {
  habit: Habit;
  date: string;
  ctx: HabitContext;
  now: Date;
  /** Mostra a origem ao lado do valor (cartões estreitos a põem embaixo do nome). */
  showSource?: boolean;
}

/** Controle do dia: check, − / valor / + (manuais) ou a origem e o valor (fontes automáticas). */
export function HabitControl({ habit, date, ctx, now, showSource = true }: HabitControlProps) {
  const setHabitValue = useData((s) => s.setHabitValue);
  const value = valueOn(habit, date, ctx);
  const target = targetOn(habit, date);
  const done = isDone(habit, date, ctx);
  // Microanimação só na marcação feita pela pessoa (não ao abrir a lista já marcada).
  const [popped, setPopped] = useState(false);

  if (habit.source !== 'manual') {
    return (
      <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
        {habit.source === 'agua' && (
          <WaterTrigger date={date}>
            {(trigger) => (
              <button
                type="button"
                aria-label={`${habit.name}: ${formatLiters(value)}. Editar a água`}
                title="Editar a água"
                className="rounded-md px-1 text-md font-medium tabular-nums text-fg hover:text-accent-ink coarse:min-h-touch coarse:min-w-touch"
                {...trigger}
              >
                {formatLiters(value)}
              </button>
            )}
          </WaterTrigger>
        )}
        {showSource && <span className="min-w-0 truncate">{SOURCE_TEXT[habit.source]}</span>}
        <span
          role="img"
          aria-label={done ? 'Cumprido automaticamente' : 'Ainda não cumprido (automático)'}
          className={cn(
            'inline-flex size-goal-check shrink-0 items-center justify-center rounded-full',
            done ? 'bg-accent text-accent-fg' : 'bg-chart-track',
          )}
        >
          {done && <Check aria-hidden strokeWidth={3} className="size-icon-sm" />}
        </span>
      </span>
    );
  }

  if (habit.type === 'check') {
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${habit.name}: feito hoje`}
        onClick={() => {
          setPopped(!done);
          setHabitValue(habit.id, date, done ? 0 : 1, now);
        }}
        className={cn(
          'inline-flex size-goal-check shrink-0 items-center justify-center rounded-full coarse:size-touch',
          done ? 'bg-accent text-accent-fg' : 'bg-chart-track-strong',
        )}
      >
        {done && (
          <Check aria-hidden strokeWidth={3} className={cn('size-icon-sm', popped && 'tick-pop')} />
        )}
      </button>
    );
  }

  const step = stepFor(target);
  return (
    <span
      className="flex items-center gap-2"
      role="group"
      aria-label={`${habit.name}: valor de hoje`}
    >
      <button
        type="button"
        aria-label={`Diminuir ${formatAmount(step, habit.unit)}`}
        disabled={value <= 0}
        onClick={() => setHabitValue(habit.id, date, Math.max(0, value - step), now)}
        className="inline-flex size-goal-check items-center justify-center rounded-full bg-chart-track-strong disabled:opacity-dimmed coarse:size-touch"
      >
        <Minus aria-hidden strokeWidth={2} className="size-icon-sm" />
      </button>
      <span className="min-w-12 text-center text-md tabular-nums">
        {formatAmount(value, habit.unit)}
        <span className="text-xs text-muted"> / {target}</span>
      </span>
      <button
        type="button"
        aria-label={`Aumentar ${formatAmount(step, habit.unit)}`}
        onClick={() => setHabitValue(habit.id, date, value + step, now)}
        className="inline-flex size-goal-check items-center justify-center rounded-full bg-chart-track-strong coarse:size-touch"
      >
        <Plus aria-hidden strokeWidth={2} className="size-icon-sm" />
      </button>
    </span>
  );
}
