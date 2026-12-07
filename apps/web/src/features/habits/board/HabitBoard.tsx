import { useRef } from 'react';
import { PartyPopper, Plus } from 'lucide-react';
import type { Habit } from '@daily/shared';
import { cn } from '../../../lib/cn';
import type { HabitContext } from '../../../lib/habits';
import { dayPhrase, type BoardSummary } from '../../../lib/habits/board';
import { openHabitForm } from '../../../lib/ui-store';
import { BoardCard } from './BoardCard';
import { useBoardLayout } from './useBoardLayout';

interface HabitBoardProps {
  /** Hábitos ativos, em ordem. */
  habits: readonly Habit[];
  /** Todos os hábitos, em ordem (inclusive arquivados), para mover sem perder lugares. */
  all: readonly Habit[];
  ctx: HabitContext;
  now: Date;
  date: string;
  cupMl: number;
}

/** “3 de 8 feitos hoje”; tudo cumprido vira um “Tudo feito” curto (sem movimento se reduzido). */
export function BoardSummaryText({
  summary,
  date,
  today,
  short = false,
}: {
  summary: BoardSummary;
  date: string;
  today: string;
  /** Celular: só “3 de 8” (o seletor ao lado já diz o dia); o texto inteiro vai para o leitor. */
  short?: boolean;
}) {
  const when = dayPhrase(date, today);
  const full =
    summary.total === 0
      ? `Nada agendado ${when}`
      : summary.complete
        ? `Tudo feito ${when}!`
        : `${summary.done} de ${summary.total} feitos ${when}`;
  const visible =
    !short || summary.total === 0
      ? full
      : summary.complete
        ? 'Tudo feito!'
        : `${summary.done} de ${summary.total}`;
  return (
    <p
      role="status"
      data-testid="board-summary"
      className={cn(
        'flex min-w-0 shrink-0 items-center gap-2 text-md whitespace-nowrap tabular-nums',
        summary.complete ? 'font-semibold text-accent-ink' : 'text-soft',
      )}
    >
      {summary.complete && (
        <PartyPopper aria-hidden strokeWidth={1.75} className="board-cheer size-icon shrink-0" />
      )}
      <span
        key={summary.complete ? 'tudo' : 'conta'}
        aria-hidden={short || undefined}
        className={cn('truncate', summary.complete && 'board-cheer')}
      >
        {visible}
      </span>
      {short && <span className="sr-only">{full}</span>}
    </p>
  );
}

/**
 * Painel de marcação rápida: todos os hábitos (e o cartão “+”) numa grade que cabe na tela; as
 * colunas, linhas e o tamanho do mini heatmap saem de `boardLayout` com a área medida.
 */
export function HabitBoard({ habits, all, ctx, now, date, cupMl }: HabitBoardProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const layout = useBoardLayout(gridRef, habits.length);

  return (
    <div
      ref={gridRef}
      data-testid="habit-board"
      data-columns={layout?.columns}
      data-rows={layout?.rows}
      data-fits={layout?.fits}
      className="grid gap-board-gap"
      style={
        layout
          ? {
              gridTemplateColumns: `repeat(${layout.columns}, minmax(0, ${layout.cardW}px))`,
              gridAutoRows: `${layout.cardH}px`,
            }
          : undefined
      }
    >
      {layout &&
        habits.map((habit) => (
          <BoardCard
            key={habit.id}
            habit={habit}
            all={all}
            activeCount={habits.length}
            ctx={ctx}
            now={now}
            date={date}
            layout={layout}
            cupMl={cupMl}
          />
        ))}
      {layout && (
        <button
          type="button"
          data-expand-origin
          onClick={(e) => openHabitForm(undefined, e.currentTarget)}
          className="flex flex-col items-center justify-center gap-2 rounded-card-sm border-hair border-dashed text-md text-soft hover:text-fg"
        >
          <Plus aria-hidden strokeWidth={1.5} className="size-icon" />
          Novo hábito
        </button>
      )}
    </div>
  );
}
