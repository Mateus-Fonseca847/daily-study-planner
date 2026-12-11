import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BellRing,
  Copy,
  Moon,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { Habit } from '@daily/shared';
import { Menu, type MenuItem } from '../../../components/ui/Menu';
import { cn } from '../../../lib/cn';
import { deleteHabitWithUndo, setRestDaysWithUndo } from '../../../lib/data/actions';
import { useData } from '../../../lib/data/app-store';
import { dayState, streaks, type HabitContext } from '../../../lib/habits';
import type { BoardLayout } from '../../../lib/habits/board';
import { activePosition, stepActiveHabit } from '../../../lib/habits/order';
import { formatDays } from '../../../lib/stats/format';
import { openHabitForm, openHabitInsights } from '../../../lib/ui-store';
import { habitColorClass, HABIT_ICON_COMPONENT } from '../habit-icons';
import { StreakFlame } from '../StreakFlame';
import { BoardCheck } from './BoardCheck';
import { MiniHeatmap } from './MiniHeatmap';
import { ReminderDialog } from './ReminderDialog';

interface BoardCardProps {
  habit: Habit;
  /** Todos os hábitos, em ordem (os arquivados mantêm seus lugares ao mover). */
  all: readonly Habit[];
  /** Quantos hábitos ativos há (para “Mover para depois”). */
  activeCount: number;
  ctx: HabitContext;
  now: Date;
  /** Dia escolhido no Painel. */
  date: string;
  layout: BoardLayout;
  cupMl: number;
}

/**
 * Cartão do Painel: ícone, nome (com reticências) e chama; o mini calendário; o botão de check
 * na base. Tocar no corpo abre a edição; o “…” tem descanso, editar, mover e as demais ações.
 */
export function BoardCard({
  habit,
  all,
  activeCount,
  ctx,
  now,
  date,
  layout,
  cupMl,
}: BoardCardProps) {
  const duplicateHabit = useData((s) => s.duplicateHabit);
  const archiveHabit = useData((s) => s.archiveHabit);
  const reorderHabits = useData((s) => s.reorderHabits);
  const Icon = HABIT_ICON_COMPONENT[habit.icon];
  const bodyRef = useRef<HTMLButtonElement>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const open = () => openHabitForm(habit, bodyRef.current);
  const streak = useMemo(() => streaks(habit, ctx).current, [habit, ctx]);

  const scheduled = dayState(habit, date, ctx) !== 'nao-agendado';
  const restOwn = ctx.rest.has(`${habit.id}:${date}`);
  const restAll = ctx.rest.has(`*:${date}`);
  const position = activePosition(all, habit.id) ?? 0;
  const move = (direction: -1 | 1) => () => {
    const order = stepActiveHabit(all, habit.id, direction);
    if (order) reorderHabits(order);
  };

  const items: MenuItem[] = [
    ...(restOwn || restAll
      ? [
          {
            label: 'Desfazer descanso',
            icon: Moon,
            onSelect: () => setRestDaysWithUndo(restAll ? null : habit.id, [date], false),
          },
        ]
      : scheduled
        ? [
            {
              label: 'Marcar descanso',
              icon: Moon,
              onSelect: () => setRestDaysWithUndo(habit.id, [date], true),
            },
          ]
        : []),
    { label: 'Editar hábito', icon: Pencil, onSelect: open },
    {
      label: 'Estatísticas',
      icon: BarChart3,
      onSelect: () => openHabitInsights(habit.id, bodyRef.current),
    },
    { label: 'Lembrete…', icon: BellRing, onSelect: () => setReminderOpen(true) },
    ...(position > 1 ? [{ label: 'Mover para antes', icon: ArrowUp, onSelect: move(-1) }] : []),
    ...(position < activeCount
      ? [{ label: 'Mover para depois', icon: ArrowDown, onSelect: move(1) }]
      : []),
    { label: 'Duplicar', icon: Copy, onSelect: () => duplicateHabit(habit.id, now) },
    { label: 'Arquivar', icon: Archive, onSelect: () => archiveHabit(habit.id, now) },
    { label: 'Excluir', icon: Trash2, onSelect: () => deleteHabitWithUndo(habit.id) },
  ];

  return (
    <section
      aria-label={habit.name}
      data-expand-origin
      className={cn(
        'surface-glass relative flex min-w-0 flex-col gap-board-inner rounded-card-sm p-board-pad',
        habitColorClass(habit.color),
      )}
      style={{ height: layout.cardH }}
    >
      <button
        ref={bodyRef}
        type="button"
        aria-label={`Editar ${habit.name}`}
        title={habit.name}
        onClick={open}
        className="flex min-h-0 flex-1 flex-col gap-board-inner rounded-md text-md"
      >
        <span className="flex h-board-head w-full min-w-0 items-center gap-2 pr-board-actions">
          <Icon aria-hidden strokeWidth={1.5} className="habit-text size-icon shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">{habit.name}</span>
          <StreakFlame days={streak} />
        </span>
        <span className="flex min-h-0 w-full flex-1 items-center justify-end overflow-hidden">
          <MiniHeatmap
            habit={habit}
            ctx={ctx}
            date={date}
            weeks={layout.weeks}
            cell={layout.heatCell}
          />
        </span>
      </button>
      <span className="absolute top-board-pad right-board-pad flex items-center">
        <button
          type="button"
          aria-label={`Estatísticas de ${habit.name}`}
          title="Estatísticas"
          data-touch="dense"
          onClick={(e) => openHabitInsights(habit.id, e.currentTarget)}
          className="inline-flex size-touch-dense shrink-0 items-center justify-center rounded-full text-soft hover:text-fg"
        >
          <BarChart3 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
        </button>
        <Menu
          label={`Ações de ${habit.name}`}
          align="end"
          items={items}
          trigger={(props) => (
            <button
              type="button"
              aria-label={`Ações de ${habit.name}`}
              data-touch="dense"
              className="inline-flex size-touch-dense shrink-0 items-center justify-center rounded-full text-soft hover:text-fg"
              {...props}
            >
              <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
            </button>
          )}
        />
      </span>
      <BoardCheck habit={habit} date={date} ctx={ctx} now={now} cupMl={cupMl} />
      <span className="sr-only">{`Sequência: ${formatDays(streak)}`}</span>
      {reminderOpen && (
        <ReminderDialog habit={habit} now={now} onClose={() => setReminderOpen(false)} />
      )}
    </section>
  );
}
