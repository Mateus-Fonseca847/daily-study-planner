import { useMemo, type ReactNode } from 'react';
import { Archive, Copy, Moon, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { Habit } from '@daily/shared';
import { Menu, type MenuItem } from '../../../components/ui/Menu';
import { cn } from '../../../lib/cn';
import { deleteHabitWithUndo, setRestDaysWithUndo } from '../../../lib/data/actions';
import { useData } from '../../../lib/data/app-store';
import { dayState, streaks, type HabitContext } from '../../../lib/habits';
import { boardAction, progressText, type BoardLayout } from '../../../lib/habits/board';
import { formatDays } from '../../../lib/stats/format';
import { openHabitForm } from '../../../lib/ui-store';
import { habitColorClass, HABIT_ICON_COMPONENT } from '../habit-icons';
import { StreakFlame } from '../StreakFlame';
import { BoardCheck } from './BoardCheck';
import { MiniHeatmap } from './MiniHeatmap';

interface BoardCardProps {
  habit: Habit;
  ctx: HabitContext;
  now: Date;
  /** Dia escolhido no Painel. */
  date: string;
  layout: BoardLayout;
  cupMl: number;
}

/**
 * Cartão do Painel: ícone, nome (com reticências) e chama; mini heatmap quando cabe; o botão de
 * check na base. Tocar no corpo abre a edição; o “…” tem descanso, editar e as ações da Lista.
 */
export function BoardCard({ habit, ctx, now, date, layout, cupMl }: BoardCardProps) {
  const duplicateHabit = useData((s) => s.duplicateHabit);
  const archiveHabit = useData((s) => s.archiveHabit);
  const Icon = HABIT_ICON_COMPONENT[habit.icon];
  const streak = useMemo(() => streaks(habit, ctx).current, [habit, ctx]);

  const scheduled = dayState(habit, date, ctx) !== 'nao-agendado';
  const restOwn = ctx.rest.has(`${habit.id}:${date}`);
  const restAll = ctx.rest.has(`*:${date}`);
  const items: MenuItem[] = [
    ...(scheduled || restOwn || restAll
      ? [
          restOwn || restAll
            ? {
                label: 'Desfazer descanso',
                icon: Moon,
                onSelect: () => setRestDaysWithUndo(restAll ? null : habit.id, [date], false),
              }
            : {
                label: 'Marcar descanso',
                icon: Moon,
                onSelect: () => setRestDaysWithUndo(habit.id, [date], true),
              },
        ]
      : []),
    { label: 'Editar hábito', icon: Pencil, onSelect: () => openHabitForm(habit) },
    { label: 'Duplicar', icon: Copy, onSelect: () => duplicateHabit(habit.id, now) },
    { label: 'Arquivar', icon: Archive, onSelect: () => archiveHabit(habit.id, now) },
    { label: 'Excluir', icon: Trash2, onSelect: () => deleteHabitWithUndo(habit.id) },
  ];

  const menu = (
    <Menu
      label={`Ações de ${habit.name}`}
      align="end"
      items={items}
      trigger={(props) => (
        <button
          type="button"
          aria-label={`Ações de ${habit.name}`}
          data-touch="dense"
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-full text-soft hover:text-fg',
            layout.tier === 'linha' ? 'h-touch w-touch-dense' : 'size-touch-dense',
          )}
          {...props}
        >
          <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
        </button>
      )}
    />
  );

  const small = layout.tier === 'mini' || layout.tier === 'linha';
  const action = boardAction(habit, date, ctx, cupMl);
  const progress = action.progress ? progressText(habit, action.progress) : null;
  const title = (
    <>
      <Icon
        aria-hidden
        strokeWidth={1.5}
        className={cn('habit-text shrink-0', small ? 'size-icon-sm' : 'size-icon')}
      />
      <span className="min-w-0 flex-1 truncate text-left" title={habit.name}>
        {habit.name}
      </span>
      <StreakFlame days={streak} />
    </>
  );
  const streakText = <span className="sr-only">{`Sequência: ${formatDays(streak)}`}</span>;
  const check = (inline?: ReactNode, className?: string) => (
    <BoardCheck
      habit={habit}
      date={date}
      ctx={ctx}
      now={now}
      cupMl={cupMl}
      inline={inline}
      className={className}
    />
  );
  const shell = cn(
    'surface-glass relative flex min-w-0 rounded-card-sm',
    habitColorClass(habit.color),
  );

  // Mínimo absoluto: uma linha do tamanho do alvo de toque, com o nome dentro do botão.
  if (layout.tier === 'linha') {
    return (
      <section
        aria-label={habit.name}
        data-tier="linha"
        className={cn(shell, 'items-center gap-1 text-sm')}
        style={{ height: layout.cardH }}
      >
        {check(
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {progress ? (
              <>
                <Icon aria-hidden strokeWidth={1.5} className="habit-text size-icon-sm shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left tabular-nums">{progress}</span>
              </>
            ) : (
              <span className="min-w-0 flex-1 truncate text-left">{habit.name}</span>
            )}
            <StreakFlame days={streak} />
          </span>,
          'flex-1',
        )}
        {menu}
        {streakText}
      </section>
    );
  }

  const edit = (children: ReactNode, className: string) => (
    <button
      type="button"
      aria-label={`Editar ${habit.name}`}
      title={habit.name}
      onClick={() => openHabitForm(habit)}
      className={className}
    >
      {children}
    </button>
  );

  // Linha fina com o nome e o check embaixo, sem respiro (celular com muitos hábitos).
  if (layout.tier === 'mini') {
    return (
      <section
        aria-label={habit.name}
        data-tier="mini"
        className={cn(shell, 'flex-col justify-end')}
        style={{ height: layout.cardH }}
      >
        <span className="flex min-h-board-mini-head min-w-0 flex-1 items-center pr-1">
          {edit(
            <>{title}</>,
            'flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pl-2 text-sm',
          )}
          {menu}
        </span>
        {check()}
        {streakText}
      </section>
    );
  }

  return (
    <section
      aria-label={habit.name}
      data-tier={layout.tier}
      className={cn(shell, 'flex-col gap-board-inner p-board-pad')}
      style={{ height: layout.cardH }}
    >
      {edit(
        <>
          <span className="flex h-board-head w-full min-w-0 items-center gap-2 pr-touch-dense">
            {title}
          </span>
          {layout.tier === 'completo' && (
            <span className="flex min-h-0 w-full flex-1 items-center justify-end overflow-hidden">
              <MiniHeatmap
                habit={habit}
                ctx={ctx}
                date={date}
                weeks={layout.weeks}
                cell={layout.heatCell}
              />
            </span>
          )}
        </>,
        'flex min-h-0 flex-1 flex-col gap-board-inner rounded-md text-md',
      )}
      <span className="absolute top-board-pad right-board-pad">{menu}</span>
      {check()}
      {streakText}
    </section>
  );
}
