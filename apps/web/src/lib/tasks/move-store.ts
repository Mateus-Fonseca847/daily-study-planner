import { create } from 'zustand';
import { parseOccurrenceId } from '@daily/shared';
import { moveEventWithUndo } from '../data/actions';
import { useData } from '../data/app-store';
import { isSamePlace, movedRange, type DropTarget } from './move';
import { findView } from '../recurrence/expand';

/** Um pedido de mover que espera resposta (o escopo numa série, ou a data em “Mover para…”). */
export type MoveRequest =
  | { kind: 'escopo'; id: string; range: { start: string; end: string } }
  | { kind: 'escolher'; id: string };

interface MoveState {
  pending: MoveRequest | null;
  set(pending: MoveRequest | null): void;
}

/** Pedido de mover em aberto (o `MoveHost` mostra o diálogo correspondente). */
export const useMoveRequest = create<MoveState>()((set) => ({
  pending: null,
  set: (pending) => set({ pending }),
}));

/**
 * Move o compromisso `id` para o alvo. Avulso: move na hora (com “Desfazer”). Ocorrência de série:
 * abre o diálogo de escopo antes. Soltar no mesmo lugar não faz nada.
 */
export function requestMove(id: string, target: DropTarget): void {
  const { events, exceptions } = useData.getState();
  const event = findView(events, exceptions, id);
  if (!event || isSamePlace(event, target)) return;
  const range = movedRange(event, target);
  if (parseOccurrenceId(id) && event.recurrence) {
    useMoveRequest.getState().set({ kind: 'escopo', id, range });
    return;
  }
  moveEventWithUndo(id, 'esta', range);
}

/** Abre “Mover para…” (data e hora) para o compromisso. */
export const openMoveTo = (id: string) => useMoveRequest.getState().set({ kind: 'escolher', id });
