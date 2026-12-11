import { Medal } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useChallenges } from '../../lib/challenges/challenges-store';
import type { ChallengePerson } from '../../lib/challenges/repository';
import { initialsOf } from '../profile/ProfileHeader';

const SIZES = {
  sm: 'size-avatar-sm text-2xs',
  md: 'size-avatar-md text-sm',
  side: 'size-podium-side text-md',
  lg: 'size-profile-avatar text-xl',
} as const;

/** Nome de quem não é mais alcançável (bloqueio, perfil desativado). */
export const SOMEONE = 'Participante';
export const nameOf = (p: ChallengePerson | null) => p?.displayName || SOMEONE;
export const handleOf = (p: ChallengePerson | null) => (p ? `@${p.username}` : SOMEONE);

/** Foto de perfil (só amigos têm o link) ou as iniciais. Decorativa: o nome vem ao lado. */
export function ChallengeAvatar({
  person,
  size = 'md',
  className,
}: {
  person: ChallengePerson | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const url = useChallenges((s) => (person ? s.avatars[person.id] : undefined));
  if (url) {
    return (
      <img
        src={url}
        alt=""
        className={cn(
          'shrink-0 rounded-full border-hair bg-surface object-cover',
          SIZES[size],
          className,
        )}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border-hair bg-surface font-semibold text-fg',
        SIZES[size],
        className,
      )}
    >
      {initialsOf(nameOf(person))}
    </span>
  );
}

/** Cores do pódio: ouro, prata e bronze (sempre com ícone e texto da posição). */
const MEDAL_CLASS: Record<number, string> = {
  1: 'border-tier-gold bg-tier-gold-soft text-tier-gold',
  2: 'border-tier-silver bg-tier-silver-soft text-tier-silver',
  3: 'border-tier-bronze bg-tier-bronze-soft text-tier-bronze',
};

export function PositionMedal({ position, className }: { position: number; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border-hair px-1.5 text-2xs font-semibold tabular-nums',
        MEDAL_CLASS[position] ?? 'bg-surface text-soft',
        className,
      )}
    >
      <Medal aria-hidden strokeWidth={2} className="size-icon-sm" />
      {position}º
    </span>
  );
}
