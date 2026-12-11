/**
 * Ordenação do ranking, espelho da regra do servidor (`desafio_ranking_interno`): o servidor
 * calcula e ordena; o app usa esta função para manter a mesma ordem ao mostrar (e o Supabase
 * simulado dos e2e, para responder como o banco).
 *
 * Critérios: mais dias concluídos; empate → maior sequência no desafio; empate → quem chegou antes
 * à marca (o último registro que conta, mais cedo primeiro; sem registros fica por último);
 * por fim, o id (estável).
 */
export interface RankingEntry {
  id: string;
  /** Dias concluídos no período. */
  days: number;
  /** Maior sequência de dias seguidos no desafio. */
  streak: number;
  /** Quando foi feito o último registro que conta (ISO), ou `null` sem registros. */
  reachedAt: string | null;
}

export function compareRanking(a: RankingEntry, b: RankingEntry): number {
  if (a.days !== b.days) return b.days - a.days;
  if (a.streak !== b.streak) return b.streak - a.streak;
  if (a.reachedAt !== b.reachedAt) {
    if (a.reachedAt === null) return 1;
    if (b.reachedAt === null) return -1;
    return a.reachedAt < b.reachedAt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Entradas ordenadas, com a posição (1, 2, 3…; sem posições repetidas). */
export function rankEntries<T extends RankingEntry>(
  entries: readonly T[],
): (T & { position: number })[] {
  return [...entries].sort(compareRanking).map((e, i) => ({ ...e, position: i + 1 }));
}

/** Maior sequência de dias seguidos numa lista de dias `yyyy-MM-dd` (qualquer ordem). */
export function longestRun(days: readonly string[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of sorted) {
    const t = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    run = prev !== null && t - prev === 86_400_000 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}
