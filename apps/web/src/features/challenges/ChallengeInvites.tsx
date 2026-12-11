import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useChallenges } from '../../lib/challenges/challenges-store';
import { periodDays } from '../../lib/challenges/period';
import type { ChallengeSummary } from '../../lib/challenges/repository';
import { useToasts } from '../../lib/toast-store';
import { friendlyError } from '../friends/FriendsGate';
import { ChallengeAvatar, handleOf } from './ChallengeAvatar';
import { AcceptInviteDialog } from './dialogs';

/**
 * Convites para desafios (aceitar escolhe o hábito; recusar não avisa ninguém). Aparece no topo
 * de Desafios e em Notificações. `autoLoad`: carrega a lista se ainda não veio (Notificações).
 */
export function ChallengeInvites({ autoLoad = false }: { autoLoad?: boolean }) {
  const phase = useChallenges((s) => s.phase);
  const invites = useChallenges((s) => s.invites);
  const load = useChallenges((s) => s.load);
  const respond = useChallenges((s) => s.respond);
  const [accepting, setAccepting] = useState<ChallengeSummary | null>(null);

  useEffect(() => {
    if (autoLoad && phase === 'idle') void load();
  }, [autoLoad, phase, load]);

  if (invites.length === 0) return null;
  return (
    <section aria-label="Convites para desafios" className="flex flex-col gap-2">
      <h2 className="text-md font-semibold tracking-tight">Convites para desafios</h2>
      <ul className="flex flex-col gap-2">
        {invites.map((c) => (
          <li
            key={c.id}
            className="flex items-center gap-3 rounded-card bg-surface p-3 phone:flex-wrap"
          >
            {c.creator ? (
              <ChallengeAvatar person={c.creator} size="md" />
            ) : (
              <Trophy aria-hidden strokeWidth={1.5} className="size-icon text-muted" />
            )}
            <p className="min-w-0 flex-1 text-md">
              <strong className="font-semibold">{handleOf(c.creator)}</strong> convidou você para{' '}
              <strong className="font-semibold">{c.name}</strong>
              <span className="block text-sm text-muted">
                {c.habit} · {periodDays(c.start, c.end)} dias
              </span>
            </p>
            <div className="flex gap-2 phone:w-full">
              <Button
                aria-label={`Aceitar o convite para ${c.name}`}
                onClick={() => setAccepting(c)}
              >
                Aceitar
              </Button>
              <Button
                variant="secondary"
                aria-label={`Recusar o convite para ${c.name}`}
                onClick={() =>
                  respond(c, false).catch((e: unknown) =>
                    useToasts.getState().push({ message: friendlyError(e) }),
                  )
                }
              >
                Recusar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {accepting && <AcceptInviteDialog challenge={accepting} onClose={() => setAccepting(null)} />}
    </section>
  );
}
