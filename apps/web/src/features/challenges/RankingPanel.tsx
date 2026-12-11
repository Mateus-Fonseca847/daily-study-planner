import { MoreHorizontal, UserMinus } from 'lucide-react';
import { Menu } from '../../components/ui/Menu';
import type { RankingRow } from '../../lib/challenges/repository';
import { cn } from '../../lib/cn';
import { ChallengeAvatar, handleOf, nameOf, PositionMedal } from './ChallengeAvatar';

interface RankingPanelProps {
  rows: readonly RankingRow[];
  /** Quem criou pode remover participantes. */
  canRemove: boolean;
  onRemove: (row: RankingRow) => void;
}

/** Tabela: posição, foto, nome, dias concluídos e sequência; a própria linha destacada. */
export function RankingPanel({ rows, canRemove, onRemove }: RankingPanelProps) {
  return (
    <table
      className="w-full border-separate border-spacing-y-1 text-md"
      data-testid="challenge-ranking"
    >
      <caption className="sr-only">Ranking do desafio</caption>
      <thead>
        <tr className="text-left text-sm text-muted">
          <th scope="col" className="w-12 px-2 font-medium">
            Pos.
          </th>
          <th scope="col" className="px-2 font-medium">
            Pessoa
          </th>
          <th scope="col" className="px-2 text-right font-medium">
            Dias
          </th>
          <th scope="col" className="px-2 text-right font-medium">
            Sequência
          </th>
          {canRemove && (
            <th scope="col" className="w-touch px-0">
              <span className="sr-only">Ações</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.person?.id ?? `p${row.position}`}
            aria-current={row.me ? 'true' : undefined}
            className={cn(row.me ? 'bg-accent-soft' : 'bg-surface')}
          >
            <td className="rounded-l-md px-2 py-2 tabular-nums">
              {row.position <= 3 ? (
                <PositionMedal position={row.position} />
              ) : (
                <span className="pl-1.5 text-soft">{row.position}º</span>
              )}
            </td>
            <td className="px-2 py-2">
              <span className="flex min-w-0 items-center gap-2">
                <ChallengeAvatar person={row.person} size="md" />
                <span className="flex min-w-0 flex-col">
                  <span className={cn('truncate', row.me && 'font-semibold')}>
                    {nameOf(row.person)}
                    {row.me && <span className="text-soft"> (você)</span>}
                  </span>
                  {row.person && (
                    <span className="truncate text-sm text-muted">{handleOf(row.person)}</span>
                  )}
                </span>
              </span>
            </td>
            <td className="px-2 py-2 text-right tabular-nums">{row.days}</td>
            <td className={cn('px-2 py-2 text-right tabular-nums', !canRemove && 'rounded-r-md')}>
              {row.streak}
            </td>
            {canRemove && (
              <td className="rounded-r-md px-0 py-1">
                {!row.me && row.person && (
                  <Menu
                    label={`Ações de ${handleOf(row.person)}`}
                    align="end"
                    items={[
                      {
                        label: 'Remover do desafio',
                        icon: UserMinus,
                        onSelect: () => onRemove(row),
                      },
                    ]}
                    trigger={(props) => (
                      <button
                        type="button"
                        {...props}
                        aria-label={`Ações de ${handleOf(row.person)}`}
                        className="inline-flex size-touch items-center justify-center rounded-full text-soft hover:text-fg"
                      >
                        <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
                      </button>
                    )}
                  />
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
