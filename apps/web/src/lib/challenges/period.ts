import { CHALLENGE_LIMITS } from '@daily/shared';
import { daysBetween, shiftDay } from '../dates';

/** Período de um desafio (`yyyy-MM-dd`, inclusivo) e se foi encerrado por quem criou. */
export interface ChallengePeriod {
  start: string;
  end: string;
  ended: boolean;
}

export type ChallengePhase = 'futuro' | 'andamento' | 'encerrado';

export function challengePhase(p: ChallengePeriod, today: string): ChallengePhase {
  if (p.ended || today > p.end) return 'encerrado';
  return today < p.start ? 'futuro' : 'andamento';
}

/** A linha discreta do cartão: “começa em 3 dias”, “faltam 12 dias”, “último dia” ou “encerrado”. */
export function periodLine(p: ChallengePeriod, today: string): string {
  const phase = challengePhase(p, today);
  if (phase === 'encerrado') return 'encerrado';
  if (phase === 'futuro') {
    const n = daysBetween(today, p.start);
    return n === 1 ? 'começa amanhã' : `começa em ${n} dias`;
  }
  const left = daysBetween(today, p.end);
  if (left === 0) return 'último dia';
  return left === 1 ? 'falta 1 dia' : `faltam ${left} dias`;
}

/** Duração em dias (inclusiva). */
export const periodDays = (start: string, end: string) => daysBetween(start, end) + 1;

/** O período cabe nas regras (7 a 90 dias, começa hoje ou até 60 dias à frente)? */
export function periodError(start: string, end: string, today: string): string | null {
  if (start < today) return 'O desafio não pode começar no passado.';
  if (daysBetween(today, start) > CHALLENGE_LIMITS.startAheadMax) {
    return `O início pode ser marcado até ${CHALLENGE_LIMITS.startAheadMax} dias à frente.`;
  }
  const days = periodDays(start, end);
  if (days < CHALLENGE_LIMITS.minDays || days > CHALLENGE_LIMITS.maxDays) {
    return `O período vai de ${CHALLENGE_LIMITS.minDays} a ${CHALLENGE_LIMITS.maxDays} dias.`;
  }
  return null;
}

/**
 * Dias em que um registro ainda pode ser publicado ou removido: dentro do período, até hoje e no
 * máximo 2 dias para trás (a mesma janela do servidor). Do mais antigo ao mais novo.
 */
export function checkinWindow(p: ChallengePeriod, today: string): string[] {
  if (p.ended) return [];
  const days: string[] = [];
  for (let back = CHALLENGE_LIMITS.backfillDays; back >= 0; back -= 1) {
    const d = shiftDay(today, -back);
    if (d >= p.start && d <= p.end) days.push(d);
  }
  return days;
}
