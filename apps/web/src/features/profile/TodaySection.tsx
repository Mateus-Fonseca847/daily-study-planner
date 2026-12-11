import { waterOn } from '../../lib/stats/derive';
import { AgendaCard } from './AgendaCard';
import { useOccurrences } from '../../lib/recurrence/use-occurrences';
import { HabitsTodayCard } from './HabitsTodayCard';
import { FocusTimeCard } from './FocusTimeCard';
import type { StatsModel } from './useStatsModel';
import { WaterCard } from './WaterCard';

/** Seção “Hoje”: tempo de foco, água, hábitos de hoje (com chamas) e agenda. */
export function TodaySection({ now, today, index, habits, habitCtx }: StatsModel) {
  const { preferences, focusSessions } = index.data;

  // A agenda de hoje mostra as ocorrências das séries no dia.
  const agendaEvents = useOccurrences(today, today);

  return (
    <div className="grid-stats">
      {/* Wrappers `contents`: no desktop somem; no celular só definem a ordem de leitura. */}
      <div className="contents max-md:order-2 max-md:block">
        <FocusTimeCard sessions={focusSessions} today={today} />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-card-gap max-md:order-4 max-md:flex-col-reverse">
        <WaterCard
          ml={waterOn(index, today)}
          goalMl={preferences.waterGoalMl}
          cupMl={preferences.cupMl}
          now={now}
        />
      </div>
      <div className="max-md:order-3 xl:row-span-2">
        <HabitsTodayCard habits={habits} ctx={habitCtx} now={now} />
      </div>
      <div className="col-span-1 max-md:order-5 md:col-span-2 lg:col-span-3">
        <AgendaCard events={agendaEvents} today={today} now={now} />
      </div>
    </div>
  );
}
