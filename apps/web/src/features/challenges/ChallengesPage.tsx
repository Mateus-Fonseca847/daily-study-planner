import { useEffect, useState } from 'react';
import { LoadingRegion } from '../../components/ui/Skeleton';
import { CloudOff, Plus, Trophy, TriangleAlert } from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useChallenges } from '../../lib/challenges/challenges-store';
import type { ChallengeSummary } from '../../lib/challenges/repository';
import { friendlyError, FriendsGate, useFriendsGate } from '../friends/FriendsGate';
import { useHabitModel } from '../habits/useHabitModel';
import { ChallengeCard, ChallengeCardSkeleton, NewChallengeCard } from './ChallengeCard';
import { ChallengeInvites } from './ChallengeInvites';
import { ChallengeScreen } from './ChallengeScreen';
import { CreateChallengeDialog } from './CreateChallengeDialog';

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(var(--spacing-challenge-card),1fr))] gap-4';

function ChallengesContent({ onCreate }: { onCreate: () => void }) {
  const { today } = useHabitModel();
  const phase = useChallenges((s) => s.phase);
  const challenges = useChallenges((s) => s.challenges);
  const error = useChallenges((s) => s.error);
  const load = useChallenges((s) => s.load);
  const [open, setOpen] = useState<{ challenge: ChallengeSummary; origin: HTMLElement } | null>(
    null,
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (phase === 'indisponivel') {
    return (
      <EmptyState
        icon={CloudOff}
        title="Ainda não disponível"
        description="Os desafios ainda não estão disponíveis. O resto do Daily funciona normalmente."
      />
    );
  }
  if (phase === 'erro' && challenges.length === 0) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Não foi possível carregar"
        description={friendlyError(error)}
      >
        <Button variant="secondary" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </EmptyState>
    );
  }
  const loading = (phase === 'idle' || phase === 'loading') && challenges.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <ChallengeInvites />
      {loading ? (
        <LoadingRegion label="Carregando desafios…" className={GRID}>
          {[0, 1, 2].map((i) => (
            <ChallengeCardSkeleton key={i} />
          ))}
        </LoadingRegion>
      ) : (
        <>
          {challenges.length === 0 && (
            <p className="flex items-center gap-2 text-md text-muted">
              <Trophy aria-hidden strokeWidth={1.5} className="size-icon shrink-0" />
              Chame amigos para um desafio: escolham um hábito e um período e vejam quem cumpre mais
              dias.
            </p>
          )}
          <div className={GRID} data-testid="challenge-grid">
            {challenges.map((c) => (
              <ChallengeCard
                key={c.id}
                challenge={c}
                today={today}
                onOpen={(challenge, origin) => setOpen({ challenge, origin })}
              />
            ))}
            <NewChallengeCard onCreate={onCreate} />
          </div>
        </>
      )}
      {open && (
        <ChallengeScreen
          challenge={open.challenge}
          today={today}
          origin={open.origin}
          onClose={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Página `/desafios`: grupos de amigos competindo num hábito durante um período. */
export function ChallengesPage() {
  const gate = useFriendsGate();
  const { today } = useHabitModel();
  const [creating, setCreating] = useState(false);
  return (
    <PageShell
      title="Desafios"
      actions={
        gate === 'ok' ? (
          <Button className="phone:w-full" onClick={() => setCreating(true)}>
            <Plus aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Novo desafio
          </Button>
        ) : undefined
      }
    >
      <FriendsGate>
        <ChallengesContent onCreate={() => setCreating(true)} />
      </FriendsGate>
      {creating && (
        <CreateChallengeDialog
          today={today}
          onClose={() => setCreating(false)}
          onCreated={() => undefined}
        />
      )}
    </PageShell>
  );
}
