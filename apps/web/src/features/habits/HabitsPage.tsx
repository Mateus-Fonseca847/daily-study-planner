import { useState } from 'react';
import { ArchiveRestore, Plus, Repeat, Trash2 } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { cn } from '../../lib/cn';
import { deleteHabitWithUndo } from '../../lib/data/actions';
import { useData } from '../../lib/data/app-store';
import { shiftDay } from '../../lib/dates';
import { boardSummary } from '../../lib/habits/board';
import { habitSuggestions } from '../../lib/habits/suggestions';
import { habitSummary } from '../../lib/habits/summary';
import { usePhone } from '../../lib/responsive/use-media';
import { openHabitForm } from '../../lib/ui-store';
import { BoardDayPicker } from './board/BoardDayPicker';
import { BoardSummaryText, HabitBoard } from './board/HabitBoard';
import { habitColorClass, HABIT_ICON_COMPONENT } from './habit-icons';
import { useHabitModel } from './useHabitModel';

/**
 * Página `/habitos`: o Painel de marcação rápida. Todos os hábitos ativos numa grade que cabe na
 * tela, cada um com o mini calendário e o check; o seletor de dia vale para todos.
 */
export function HabitsPage() {
  const { now, today, habits, ctx } = useHabitModel();
  const createHabit = useData((s) => s.createHabit);
  const restoreHabit = useData((s) => s.restoreHabit);
  const waterGoalMl = useData((s) => s.preferences.waterGoalMl);
  const cupMl = useData((s) => s.preferences.cupMl);
  const phone = usePhone();
  const [back, setBack] = useState(0);

  const active = habits.filter((h) => h.archivedAt === null);
  const archived = habits.filter((h) => h.archivedAt !== null);
  const boardDate = shiftDay(today, -back);
  const summary = boardSummary(active, boardDate, ctx);

  return (
    <PageShell
      title="Hábitos"
      actions={
        active.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2 phone:flex-nowrap phone:gap-2">
            <BoardSummaryText summary={summary} date={boardDate} today={today} short={phone} />
            <BoardDayPicker today={today} back={back} onChange={setBack} compact={phone} />
          </div>
        )
      }
    >
      {active.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title={archived.length > 0 ? 'Nenhum hábito ativo' : 'Nenhum hábito ainda'}
          description={
            archived.length > 0
              ? 'Restaure um arquivado ou crie um novo; dá para começar por uma sugestão.'
              : 'Crie o seu primeiro ou comece por uma sugestão; dá para editar tudo depois.'
          }
        >
          <Button onClick={(e) => openHabitForm(undefined, e.currentTarget)}>
            <Plus aria-hidden strokeWidth={1.5} className="size-icon" />
            Novo hábito
          </Button>
          {habitSuggestions(waterGoalMl).map((suggestion) => (
            <Button
              key={suggestion.id}
              variant="secondary"
              onClick={() => createHabit(suggestion.draft, now)}
            >
              {suggestion.label}
            </Button>
          ))}
        </EmptyState>
      ) : (
        <HabitBoard
          habits={active}
          all={habits}
          ctx={ctx}
          now={now}
          date={boardDate}
          cupMl={cupMl}
        />
      )}

      {archived.length > 0 && (
        <details className="rounded-xl border-hair px-4 py-3">
          <summary className="cursor-pointer text-md font-medium text-soft">
            Arquivados ({archived.length})
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {archived.map((habit) => {
              const Icon = HABIT_ICON_COMPONENT[habit.icon];
              return (
                <li
                  key={habit.id}
                  className={cn(
                    'flex items-center gap-3 rounded-lg bg-surface px-4 py-3',
                    habitColorClass(habit.color),
                  )}
                >
                  <Icon aria-hidden strokeWidth={1.5} className="habit-text size-icon shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-md">{habit.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {habitSummary(habit, today)}
                    </span>
                  </span>
                  <Button variant="secondary" onClick={() => restoreHabit(habit.id)}>
                    <ArchiveRestore aria-hidden strokeWidth={1.5} className="size-icon-sm" />
                    Restaurar
                  </Button>
                  <Button
                    variant="icon"
                    size="xs"
                    aria-label={`Excluir ${habit.name}`}
                    onClick={() => deleteHabitWithUndo(habit.id)}
                  >
                    <Trash2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
                  </Button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </PageShell>
  );
}
