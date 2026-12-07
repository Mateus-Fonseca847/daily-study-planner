import { useMemo, useState } from 'react';
import { ArchiveRestore, Plus, Repeat, Trash2 } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Select } from '../../components/ui/Select';
import { deleteHabitWithUndo } from '../../lib/data/actions';
import { useData } from '../../lib/data/app-store';
import { shiftDay } from '../../lib/dates';
import { usePhone } from '../../lib/responsive/use-media';
import { firstDay } from '../../lib/habits';
import { habitSuggestions } from '../../lib/habits/suggestions';
import { openHabitForm } from '../../lib/ui-store';
import { habitSummary } from './HabitCard';
import { SortableHabits } from './SortableHabits';
import { cn } from '../../lib/cn';
import { habitColorClass, HABIT_ICON_COMPONENT } from './habit-icons';
import { useHabitModel } from './useHabitModel';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { boardSummary } from '../../lib/habits/board';
import { readHabitsView, saveHabitsView, type HabitsView } from '../../lib/habits/view';
import { BoardDayPicker } from './board/BoardDayPicker';
import { BoardSummaryText, HabitBoard } from './board/HabitBoard';

const LAST_12_MONTHS = 'ultimos-12-meses';

/** Janela do heatmap: últimos 12 meses (até hoje) ou um ano civil inteiro. */
export function periodRange(period: string, today: string): { from: string; to: string } {
  if (period === LAST_12_MONTHS) return { from: shiftDay(today, -364), to: today };
  return { from: `${period}-01-01`, to: `${period}-12-31` };
}

/** Anos com dados (do primeiro hábito até hoje), do mais recente para o mais antigo. */
export function yearsWithData(starts: readonly string[], today: string): string[] {
  const first = Number((starts.slice().sort()[0] ?? today).slice(0, 4));
  const last = Number(today.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
}

const VIEW_OPTIONS = [
  { value: 'painel', label: 'Painel' },
  { value: 'lista', label: 'Lista' },
] as const;

/**
 * Página `/habitos`. “Painel” (padrão): todos os hábitos de uma vez, para marcar com um toque.
 * “Lista”: um cartão por hábito, com heatmap anual, sequência e ordenação. A escolha é por
 * dispositivo (`daily:habits-view`).
 */
export function HabitsPage() {
  const { now, today, habits, ctx } = useHabitModel();
  const createHabit = useData((s) => s.createHabit);
  const restoreHabit = useData((s) => s.restoreHabit);
  const waterGoalMl = useData((s) => s.preferences.waterGoalMl);
  const [period, setPeriod] = useState(LAST_12_MONTHS);
  const phone = usePhone();
  const cupMl = useData((s) => s.preferences.cupMl);
  const [view, setViewState] = useState<HabitsView>(readHabitsView);
  const [back, setBack] = useState(0);
  const setView = (next: HabitsView) => {
    setViewState(next);
    saveHabitsView(next);
  };

  const active = habits.filter((h) => h.archivedAt === null);
  const archived = habits.filter((h) => h.archivedAt !== null);
  const years = useMemo(() => yearsWithData(habits.map(firstDay), today), [habits, today]);
  const { from, to } = periodRange(period, today);

  const boardDate = shiftDay(today, -back);
  const summary = boardSummary(active, boardDate, ctx);
  const viewToggle = (
    <SegmentedControl
      aria-label="Visão"
      compact
      options={VIEW_OPTIONS}
      value={view}
      onChange={setView}
    />
  );

  const options = [
    { value: LAST_12_MONTHS, label: phone ? '12 meses' : 'Últimos 12 meses' },
    ...years.map((year) => ({ value: year, label: year })),
  ];

  return (
    <PageShell
      title="Hábitos"
      actions={
        view === 'painel' ? (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2 phone:flex-nowrap phone:gap-2">
            {phone ? (
              <>
                {viewToggle}
                <BoardDayPicker today={today} back={back} onChange={setBack} compact />
                <BoardSummaryText summary={summary} date={boardDate} today={today} short />
              </>
            ) : (
              <>
                <BoardSummaryText summary={summary} date={boardDate} today={today} />
                <BoardDayPicker today={today} back={back} onChange={setBack} />
                {viewToggle}
              </>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-3 phone:grid phone:grid-cols-2 phone:gap-2">
            <span className="phone:col-span-2 phone:flex phone:justify-center">{viewToggle}</span>
            <Select
              aria-label="Período"
              value={period}
              options={options}
              className="w-menu phone:w-full phone:min-w-0"
              onChange={(e) => setPeriod(e.target.value)}
            />
            <Button className="phone:min-w-0 phone:px-3" onClick={() => openHabitForm()}>
              <Plus aria-hidden strokeWidth={1.5} className="size-icon" />
              Novo hábito
            </Button>
          </div>
        )
      }
    >
      {(view === 'painel' ? active.length === 0 : active.length === 0 && archived.length === 0) ? (
        <EmptyState
          icon={Repeat}
          title={archived.length > 0 ? 'Nenhum hábito ativo' : 'Nenhum hábito ainda'}
          description={
            archived.length > 0
              ? 'Os arquivados ficam na Lista. Crie um novo ou comece por uma sugestão.'
              : 'Crie o seu primeiro ou comece por uma sugestão; dá para editar tudo depois.'
          }
        >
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
      ) : view === 'painel' ? (
        <HabitBoard habits={active} ctx={ctx} now={now} date={boardDate} cupMl={cupMl} />
      ) : (
        <SortableHabits habits={habits} ctx={ctx} now={now} from={from} to={to} />
      )}

      {view === 'lista' && archived.length > 0 && (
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
