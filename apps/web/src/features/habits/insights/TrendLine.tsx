import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { parseDayKey } from '../../../lib/dates';
import type { MonthStat } from '../../../lib/habits/insights';

const monthShort = (month: string) =>
  format(parseDayKey(`${month}-01`), 'MMM', { locale: ptBR }).replace('.', '');
const monthLong = (month: string) =>
  format(parseDayKey(`${month}-01`), "MMMM 'de' yyyy", { locale: ptBR });

/** Linha da constância mês a mês (meses sem dias previstos ficam de fora da linha). */
export function TrendLine({ trend }: { trend: readonly MonthStat[] }) {
  const W = 280;
  const H = 80;
  const top = 8;
  const base = H - 20;
  const step = trend.length > 1 ? W / (trend.length - 1) : W;
  const points = trend
    .map((m, i) =>
      m.percent === null ? null : { x: i * step, y: base - ((base - top) * m.percent) / 100, m },
    )
    .filter((p): p is { x: number; y: number; m: MonthStat } => p !== null);

  return (
    <figure className="flex flex-col gap-2">
      <svg
        viewBox={`-6 0 ${W + 12} ${H}`}
        aria-hidden
        data-testid="trend-line"
        className="h-insights-trend w-full overflow-visible"
      >
        <line x1={0} x2={W} y1={base} y2={base} strokeWidth={1} className="stroke-chart-track" />
        {points.length > 1 && (
          <polyline
            points={points.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="habit-stroke"
          />
        )}
        {points.map((p) => (
          <circle key={p.m.month} cx={p.x} cy={p.y} r={3.5} className="habit-fill" />
        ))}
        {trend.map((m, i) => (
          <text
            key={m.month}
            x={i * step}
            y={H - 4}
            textAnchor="middle"
            className="fill-current text-2xs text-muted"
          >
            {monthShort(m.month)}
          </text>
        ))}
      </svg>
      <table className="sr-only">
        <caption>Constância mês a mês</caption>
        <thead>
          <tr>
            <th scope="col">Mês</th>
            <th scope="col">Constância</th>
          </tr>
        </thead>
        <tbody>
          {trend.map((m) => (
            <tr key={m.month}>
              <th scope="row">{monthLong(m.month)}</th>
              <td>
                {m.percent === null
                  ? 'sem dias previstos'
                  : `${m.percent}% (${m.done} de ${m.scheduled})`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
