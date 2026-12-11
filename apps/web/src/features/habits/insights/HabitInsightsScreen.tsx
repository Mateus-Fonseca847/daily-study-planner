import { useId, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Share2, X } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { cn } from '../../../lib/cn';
import { parseDayKey } from '../../../lib/dates';
import {
  changeLabel,
  DEFAULT_PERIOD,
  habitInsights,
  INSIGHT_PERIODS,
  type InsightPeriod,
  type StreakRun,
} from '../../../lib/habits/insights';
import { formatDays } from '../../../lib/stats/format';
import { habitColorClass, HABIT_ICON_COMPONENT } from '../habit-icons';
import { ExpandingSheet, useExpandingSheet } from '../screen/ExpandingSheet';
import { useHabitModel } from '../useHabitModel';
import { ConsistencyRing } from './ConsistencyRing';
import { ShareMonthDialog } from './ShareMonthDialog';
import { TrendLine } from './TrendLine';
import { WeekdayBars } from './WeekdayBars';

const PERIOD_OPTIONS = INSIGHT_PERIODS.map((p) => ({ value: p.id, label: p.label }));

const shortDate = (day: string) => format(parseDayKey(day), 'dd/MM/yyyy', { locale: ptBR });
const runDates = (run: StreakRun) =>
  run.from && run.to && run.length > 0
    ? run.from === run.to
      ? shortDate(run.from)
      : `${shortDate(run.from)} a ${shortDate(run.to)}`
    : null;

interface HabitInsightsScreenProps {
  habitId: string;
  origin?: HTMLElement | undefined;
  onClose: () => void;
}

/**
 * Estatísticas de um hábito: constância (anel “X/Y dias”), conclusão por dia da semana, tendência
 * mês a mês com a variação, recordes e a próxima medalha. Sai do cartão como a tela do hábito.
 */
export function HabitInsightsScreen({ habitId, origin, onClose }: HabitInsightsScreenProps) {
  const { habits, ctx } = useHabitModel();
  const habit = habits.find((h) => h.id === habitId);
  const [period, setPeriod] = useState<InsightPeriod>(DEFAULT_PERIOD);
  const [sharing, setSharing] = useState(false);
  const titleId = useId();
  const sheet = useExpandingSheet({ origin, onClose });
  const insights = useMemo(
    () => (habit ? habitInsights(habit, ctx, period) : null),
    [habit, ctx, period],
  );

  if (!habit || !insights) return null;
  const Icon = HABIT_ICON_COMPONENT[habit.icon];
  const delta = changeLabel(insights.change, period);
  const best = runDates(insights.records.best);
  const milestone = insights.milestone;

  return (
    <ExpandingSheet
      sheet={sheet}
      labelledBy={titleId}
      testId="habit-insights"
      onDismiss={sheet.requestClose}
      overlays={
        sharing && <ShareMonthDialog habit={habit} ctx={ctx} onClose={() => setSharing(false)} />
      }
    >
      <header className="flex h-topbar-compact shrink-0 items-center gap-2 border-b-hair px-sheet-x">
        <Button variant="tile" size="xs" aria-label="Fechar" onClick={sheet.requestClose}>
          <X aria-hidden strokeWidth={1.5} className="size-icon-sm" />
        </Button>
        <h2
          id={titleId}
          className="flex min-w-0 flex-1 items-center justify-center gap-2 text-title font-semibold tracking-tight"
        >
          <span className="sr-only">Estatísticas de </span>
          <Icon
            aria-hidden
            strokeWidth={1.5}
            className={cn('habit-text size-icon shrink-0', habitColorClass(habit.color))}
          />
          <span className="truncate">{habit.name}</span>
        </h2>
        <Button
          variant="tile"
          size="xs"
          aria-label="Compartilhar o mês"
          title="Compartilhar o mês"
          onClick={() => setSharing(true)}
        >
          <Share2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
        </Button>
      </header>

      <div
        className={cn(
          'scroll-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-sheet-x py-4',
          habitColorClass(habit.color),
        )}
      >
        <div className="flex flex-col gap-5">
          <SegmentedControl
            aria-label="Período"
            block
            options={PERIOD_OPTIONS}
            value={period}
            onChange={setPeriod}
          />

          {insights.empty ? (
            <p className="rounded-card bg-surface p-4 text-center text-md text-muted">
              Ainda não há dias previstos para este hábito. As estatísticas aparecem depois do
              primeiro dia.
            </p>
          ) : (
            <>
              <section
                aria-label="Constância"
                className="flex items-center gap-4 rounded-card bg-surface p-4"
              >
                <ConsistencyRing ratio={insights.consistency} />
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="text-md font-semibold text-fg">Constância</h3>
                  <p className="text-sm text-muted">
                    Dias concluídos ÷ dias previstos nos últimos{' '}
                    {INSIGHT_PERIODS.find((p) => p.id === period)!.long}. Descanso não conta contra.
                  </p>
                  {delta && (
                    <p data-testid="insights-change" className="text-sm font-medium text-fg">
                      {delta}
                    </p>
                  )}
                </div>
              </section>

              <section
                aria-labelledby={`${titleId}-week`}
                className="flex flex-col gap-2 rounded-card bg-surface p-4"
              >
                <h3 id={`${titleId}-week`} className="text-md font-semibold text-fg">
                  Por dia da semana
                </h3>
                <WeekdayBars stats={insights.weekdays} />
              </section>

              <section
                aria-labelledby={`${titleId}-trend`}
                className="flex flex-col gap-2 rounded-card bg-surface p-4"
              >
                <h3 id={`${titleId}-trend`} className="text-md font-semibold text-fg">
                  Tendência mês a mês
                </h3>
                <TrendLine trend={insights.trend} />
              </section>

              <section
                aria-labelledby={`${titleId}-records`}
                className="flex flex-col gap-3 rounded-card bg-surface p-4"
              >
                <h3 id={`${titleId}-records`} className="text-md font-semibold text-fg">
                  Recordes e marcos
                </h3>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-muted">Sequência atual</dt>
                    <dd className="font-semibold text-fg">
                      {formatDays(insights.records.current.length)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Melhor sequência</dt>
                    <dd className="font-semibold text-fg">
                      {formatDays(insights.records.best.length)}
                    </dd>
                    {best && <dd className="text-xs text-muted">{best}</dd>}
                  </div>
                  <div>
                    <dt className="text-muted">Total de conclusões</dt>
                    <dd className="font-semibold text-fg">{insights.records.totalDone}</dd>
                  </div>
                </dl>
                {milestone ? (
                  <div className="flex flex-col gap-1">
                    <p className="text-sm text-fg" data-testid="insights-milestone">
                      {`Faltam ${milestone.remaining} ${milestone.unit} para ${milestone.title}${milestone.level ? ` — ${milestone.level.toLowerCase()}` : ''}`}
                    </p>
                    <ProgressBar
                      value={milestone.progress}
                      aria-label={`Progresso até ${milestone.title}${milestone.level ? ` ${milestone.level}` : ''}`}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-muted">
                    Todas as medalhas deste hábito já foram alcançadas.
                  </p>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </ExpandingSheet>
  );
}
