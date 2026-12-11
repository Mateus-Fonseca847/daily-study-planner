import { Plus } from 'lucide-react';
import { Skeleton } from '../../components/ui/Skeleton';
import type { ChallengeSummary, PodiumEntry } from '../../lib/challenges/repository';
import { periodLine } from '../../lib/challenges/period';
import { cn } from '../../lib/cn';
import { ChallengeAvatar, nameOf, PositionMedal } from './ChallengeAvatar';

/** Os 3 primeiros: o 1º maior e no centro, 2º e 3º sobrepostos aos lados. */
export function Podium({ top3 }: { top3: readonly PodiumEntry[] }) {
  const at = (position: number) => top3.find((t) => t.position === position);
  const slot = (entry: PodiumEntry | undefined, center: boolean) =>
    entry ? (
      <span
        className={cn(
          'relative flex flex-col items-center',
          center ? 'z-10' : 'mt-4 -mx-podium-overlap',
        )}
      >
        <ChallengeAvatar
          person={entry.person}
          size={center ? 'lg' : 'side'}
          className="ring-2 ring-bg"
        />
        <PositionMedal position={entry.position} className="-mt-2" />
      </span>
    ) : null;
  return (
    <span aria-hidden className="flex items-start justify-center">
      {slot(at(2), false)}
      {slot(at(1), true)}
      {slot(at(3), false)}
    </span>
  );
}

/** Texto do pódio para o leitor de tela. */
export const podiumLabel = (top3: readonly PodiumEntry[]) =>
  top3.length === 0
    ? 'Ninguém registrou ainda'
    : top3
        .map(
          (t) => `${t.position}º ${nameOf(t.person)}, ${t.days} ${t.days === 1 ? 'dia' : 'dias'}`,
        )
        .join('; ');

interface ChallengeCardProps {
  challenge: ChallengeSummary;
  today: string;
  onOpen: (challenge: ChallengeSummary, origin: HTMLElement) => void;
}

/** Cartão quadrado: o pódio, o nome e uma linha discreta (“faltam 12 dias”, “encerrado”). */
export function ChallengeCard({ challenge, today, onOpen }: ChallengeCardProps) {
  const line = periodLine(challenge, today);
  return (
    <button
      type="button"
      data-expand-origin
      data-testid="challenge-card"
      aria-label={`${challenge.name}, ${line}. ${podiumLabel(challenge.top3)}`}
      onClick={(e) => onOpen(challenge, e.currentTarget)}
      className="surface-glass flex aspect-square min-w-0 flex-col items-center justify-between gap-2 rounded-card-sm p-4 text-center transition-transform motion-safe:hover:-translate-y-0.5"
    >
      <span className="flex flex-1 items-center">
        <Podium top3={challenge.top3} />
      </span>
      <span className="flex w-full min-w-0 flex-col gap-0.5">
        <span className="truncate text-md font-semibold tracking-tight">{challenge.name}</span>
        <span className="truncate text-sm text-muted">{line}</span>
      </span>
    </button>
  );
}

export function NewChallengeCard({ onCreate }: { onCreate: (origin: HTMLElement) => void }) {
  return (
    <button
      type="button"
      data-expand-origin
      onClick={(e) => onCreate(e.currentTarget)}
      className="flex aspect-square flex-col items-center justify-center gap-2 rounded-card-sm border-hair border-dashed text-md text-soft hover:text-fg"
    >
      <Plus aria-hidden strokeWidth={1.5} className="size-icon" />
      Novo desafio
    </button>
  );
}

/** Esqueleto do carregamento (mesma grade). */
export function ChallengeCardSkeleton() {
  return (
    <span
      aria-hidden
      className="flex aspect-square flex-col items-center justify-center gap-3 rounded-card-sm bg-surface p-4"
    >
      <Skeleton shape="circle" className="size-profile-avatar" />
      <Skeleton shape="line" className="w-2/3" />
      <Skeleton shape="line" className="w-1/3" />
    </span>
  );
}
