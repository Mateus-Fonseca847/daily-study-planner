import { useEffect, useState } from 'react';

/** Espera antes de mostrar o skeleton: carregamentos mais rápidos que isso não piscam. */
export const SKELETON_DELAY_MS = 150;

/**
 * Liga `onShow` depois de `delayMs` e devolve o cancelamento. Puro e com o agendador injetável,
 * para testar o atraso sem relógio real.
 */
export function scheduleReveal(
  onShow: () => void,
  delayMs: number = SKELETON_DELAY_MS,
  schedule: (fn: () => void, ms: number) => unknown = setTimeout,
  cancel: (id: unknown) => void = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
): () => void {
  const id = schedule(onShow, delayMs);
  return () => cancel(id);
}

/** `true` só depois de `delayMs` desde a montagem (o skeleton some junto com quem o montou). */
export function useDelayedReveal(delayMs: number = SKELETON_DELAY_MS): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => scheduleReveal(() => setShown(true), delayMs), [delayMs]);
  return shown;
}
