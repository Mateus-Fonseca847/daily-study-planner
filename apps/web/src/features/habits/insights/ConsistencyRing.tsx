import type { Ratio } from '../../../lib/habits/insights';

/** Anel da constância na cor do hábito, com “X/Y dias concluídos” no centro. */
export function ConsistencyRing({ ratio }: { ratio: Ratio }) {
  const percent = ratio.percent ?? 0;
  const label =
    ratio.percent === null
      ? 'Constância: sem dias previstos no período'
      : `Constância: ${ratio.percent}%, ${ratio.done} de ${ratio.scheduled} dias concluídos`;
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="consistency-ring"
      className="relative grid size-insights-ring shrink-0 place-items-center"
    >
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90">
        <circle cx="50" cy="50" r="44" fill="none" strokeWidth={9} className="stroke-chart-track" />
        {percent > 0 && (
          <circle
            cx="50"
            cy="50"
            r="44"
            fill="none"
            strokeWidth={9}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${percent} 100`}
            className="habit-stroke"
          />
        )}
      </svg>
      <span aria-hidden className="flex flex-col items-center text-center">
        <span className="text-title font-semibold text-fg">
          {ratio.percent === null ? '—' : `${ratio.percent}%`}
        </span>
        <span data-testid="ring-days" className="text-xs text-muted">
          {`${ratio.done}/${ratio.scheduled} dias`}
        </span>
        <span className="text-xs text-muted">concluídos</span>
      </span>
    </div>
  );
}
