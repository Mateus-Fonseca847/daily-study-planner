import type { WeekdayStat } from '../../../lib/habits/insights';

const LABELS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'] as const;
const FULL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const;

/** Barras de DOM a SÁB com a % de conclusão nos dias previstos; tabela para leitor de tela. */
export function WeekdayBars({ stats }: { stats: readonly WeekdayStat[] }) {
  // viewBox em unidades próprias; o tamanho real vem das classes (tokens).
  const W = 280;
  const H = 120;
  const top = 18;
  const base = H - 22;
  const slot = W / 7;
  const barW = slot * 0.56;

  return (
    <figure className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        aria-hidden
        data-testid="weekday-bars"
        className="h-insights-bars w-full overflow-visible"
      >
        <line x1={0} x2={W} y1={base} y2={base} strokeWidth={1} className="stroke-chart-track" />
        {stats.map((s) => {
          const x = s.weekday * slot + (slot - barW) / 2;
          const pct = s.percent ?? 0;
          const h = ((base - top) * pct) / 100;
          return (
            <g key={s.weekday} data-weekday={s.weekday} data-percent={s.percent ?? ''}>
              <rect
                x={x}
                y={top}
                width={barW}
                height={base - top}
                rx={4}
                className="fill-chart-track"
                opacity={s.percent === null ? 0.4 : 1}
              />
              {h > 0 && (
                <rect x={x} y={base - h} width={barW} height={h} rx={4} className="habit-fill" />
              )}
              <text
                x={x + barW / 2}
                y={top - 6}
                textAnchor="middle"
                className="fill-current text-2xs text-soft"
              >
                {s.percent === null ? '—' : `${s.percent}%`}
              </text>
              <text
                x={x + barW / 2}
                y={H - 6}
                textAnchor="middle"
                className="fill-current text-2xs font-medium text-muted"
              >
                {LABELS[s.weekday]}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>Conclusão por dia da semana, só nos dias previstos</caption>
        <thead>
          <tr>
            <th scope="col">Dia</th>
            <th scope="col">Concluídos</th>
            <th scope="col">Porcentagem</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => (
            <tr key={s.weekday}>
              <th scope="row">{FULL[s.weekday]}</th>
              <td>{`${s.done} de ${s.scheduled}`}</td>
              <td>{s.percent === null ? 'sem dias previstos' : `${s.percent}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
