import { checkinWindow, type ChallengePeriod } from './period';

/**
 * Publicação dos registros a partir do hábito vinculado. O hábito continua no aparelho; ao mudar
 * o estado de um dia da janela (feito ↔ não feito), o app publica (ou remove) o registro. A
 * pontuação nunca sai daqui: o servidor conta os registros.
 *
 * Idempotente: só pede o que mudou em relação ao último estado ENVIADO (`sent`); repetir o mesmo
 * estado não gera chamadas, e o servidor também ignora repetições.
 */
export interface LinkedChallenge extends ChallengePeriod {
  id: string;
  habitId: string;
}

export interface CheckinCall {
  challengeId: string;
  day: string;
  done: boolean;
}

/** Chave do último estado enviado: `${desafio}:${dia}`. */
export const sentKey = (challengeId: string, day: string) => `${challengeId}:${day}`;

export function planCheckins(
  linked: readonly LinkedChallenge[],
  isDone: (habitId: string, day: string) => boolean,
  today: string,
  sent: ReadonlyMap<string, boolean>,
): CheckinCall[] {
  const calls: CheckinCall[] = [];
  for (const c of linked) {
    for (const day of checkinWindow(c, today)) {
      const done = isDone(c.habitId, day);
      const before = sent.get(sentKey(c.id, day));
      // Sem envio anterior, “não feito” não precisa de chamada (não há registro a remover que o
      // app conheça); “feito” sempre publica.
      if (before === done || (before === undefined && !done)) continue;
      calls.push({ challengeId: c.id, day, done });
    }
  }
  return calls;
}
