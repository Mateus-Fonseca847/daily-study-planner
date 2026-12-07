import { createContext } from 'react';
import { create } from 'zustand';
import type { EventStatus, EventType } from '@daily/shared';
import type { DropTarget } from '../../../lib/tasks/move';

/** O chip sendo arrastado (o fantasma mostra isto). */
export interface DragSource {
  id: string;
  title: string;
  type: EventType;
  status: EventStatus;
  start: string;
  /** Duração em minutos (a prévia na grade de horas usa a mesma altura). */
  durationMin: number;
}

interface DragState {
  source: DragSource | null;
  /** Onde o chip cairia agora (`null` = fora do calendário: soltar cancela). */
  target: DropTarget | null;
  /** Posição do ponteiro (o fantasma segue). */
  x: number;
  y: number;
  /** Borda lateral em que o ponteiro está parado (troca de período), ou 0. */
  edge: -1 | 0 | 1;
  begin(source: DragSource, x: number, y: number): void;
  move(x: number, y: number, target: DropTarget | null, edge: -1 | 0 | 1): void;
  end(): void;
}

/** Estado do arrastar de chips (o controle está em `use-chip-drag.ts`). */
export const useCalendarDrag = create<DragState>()((set) => ({
  source: null,
  target: null,
  x: 0,
  y: 0,
  edge: 0,
  begin: (source, x, y) => set({ source, x, y, target: null, edge: 0 }),
  move: (x, y, target, edge) =>
    set((s) => ({
      x,
      y,
      edge,
      // Mesmo alvo: mantém a referência (quem lê o alvo não renderiza de novo).
      target:
        s.target && target && s.target.date === target.date && s.target.minutes === target.minutes
          ? s.target
          : target,
    })),
  end: () => set({ source: null, target: null, edge: 0 }),
}));

/** O calendário oferece o arrastar: troca de período pela borda. Fora dele, os chips não arrastam. */
export interface CalendarDragApi {
  step(direction: 1 | -1): void;
}

export const CalendarDragContext = createContext<CalendarDragApi | null>(null);
