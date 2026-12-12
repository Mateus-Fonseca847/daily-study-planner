import { EVENT_TYPES, type EventType } from '@daily/shared';

/** Tipos oferecidos para eventos novos: Prova saiu do app (Prompt 23). */
export const CREATABLE_TYPES: readonly EventType[] = EVENT_TYPES.filter((t) => t !== 'prova');

/**
 * Tipos do seletor do painel. Um evento que já é Prova continua mostrando e mantendo o rótulo
 * atual; para os demais, Prova não aparece.
 */
export function typeOptionsFor(current: EventType | undefined): readonly EventType[] {
  return current === 'prova' ? EVENT_TYPES : CREATABLE_TYPES;
}
