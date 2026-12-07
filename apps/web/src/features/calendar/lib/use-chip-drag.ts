import { useContext, type PointerEvent as ReactPointerEvent } from 'react';
import type { StudyEvent } from '@daily/shared';
import {
  autoScrollStep,
  DRAG_LONG_PRESS_MS,
  EDGE_HOLD_MS,
  edgeSide,
  exceedsDragStart,
  exceedsLongPressMove,
} from '../../../lib/responsive/gesture';
import { minutesAtPointer, wallMinutes, type DropTarget } from '../../../lib/tasks/move';
import { requestMove } from '../../../lib/tasks/move-store';
import { CalendarDragContext, useCalendarDrag, type CalendarDragApi } from './drag-store';

/**
 * Alvo sob o ponteiro: o elemento com `data-drop-date` (célula do Mês, coluna da grade, cabeçalho).
 * Na grade de horas (`data-drop-range="início,horas"`), o horário sai da posição vertical.
 */
function targetAt(x: number, y: number, grabOffsetPx: number): DropTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-date]');
  const date = el?.dataset.dropDate;
  if (!el || !date) return null;
  const range = el.dataset.dropRange?.split(',').map(Number);
  if (!range || range.length !== 2) return { date };
  const rect = el.getBoundingClientRect();
  const [startHour = 0, hours = 24] = range;
  return {
    date,
    minutes: minutesAtPointer(y, rect, { startHour, hours }, grabOffsetPx),
  };
}

/** Engole o clique que o navegador dispara depois de soltar (não abre o painel nem cria). */
function swallowNextClick() {
  const stop = () => {
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', stop, true);
  };
  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  window.addEventListener('click', swallow, true);
  // Se o navegador não disparar o clique, o próximo toque não pode ser engolido.
  window.addEventListener('pointerdown', stop, true);
  window.setTimeout(stop, 400);
}

/**
 * Arrastar um chip para outro dia (e hora, na grade) com Pointer Events. Mouse: começa depois de um
 * pequeno deslocamento. Toque: segurar ~350 ms parado (antes disso, mexer o dedo é rolar). Durante o
 * arraste: fantasma, destaque do alvo, rolagem automática perto das bordas e troca de período
 * parando na borda lateral; Esc ou soltar fora cancelam. Soltar chama `requestMove` (que pergunta o
 * escopo numa série e mostra “Desfazer”).
 */
function track(e: ReactPointerEvent<HTMLElement>, event: StudyEvent, api: CalendarDragApi): void {
  const store = useCalendarDrag.getState();
  const origin = { x: e.clientX, y: e.clientY };
  const pointerId = e.pointerId;
  const touch = e.pointerType !== 'mouse';
  const block = e.currentTarget.closest<HTMLElement>('[data-drag-block]') ?? e.currentTarget;
  const grabOffsetPx =
    block.dataset.dragBlock === 'grid' ? e.clientY - block.getBoundingClientRect().top : 0;
  let last = { ...origin };
  let dragging = false;
  let pressTimer = 0;
  let edgeTimer = 0;
  let edgeArmed: -1 | 0 | 1 = 0;
  let frame = 0;

  const refresh = () => {
    const root = document.querySelector<HTMLElement>('[data-drag-edge]');
    const scroller = document
      .elementFromPoint(last.x, last.y)
      ?.closest<HTMLElement>('[data-drag-scroll]');
    let edge: -1 | 0 | 1 = root ? edgeSide(last.x, last.y, root.getBoundingClientRect()) : 0;
    // Uma área que ainda rola para aquele lado rola primeiro; a troca de período vem depois.
    if (edge !== 0 && scroller && scroller.scrollWidth > scroller.clientWidth) {
      const atStart = scroller.scrollLeft <= 0;
      const atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
      if ((edge === -1 && !atStart) || (edge === 1 && !atEnd)) edge = 0;
    }
    if (edge !== edgeArmed) {
      window.clearTimeout(edgeTimer);
      edgeArmed = edge;
      if (edge !== 0) {
        const fire = () => {
          api.step(edge);
          edgeTimer = window.setTimeout(fire, EDGE_HOLD_MS);
        };
        edgeTimer = window.setTimeout(fire, EDGE_HOLD_MS);
      }
    }
    useCalendarDrag
      .getState()
      .move(last.x, last.y, edge === 0 ? targetAt(last.x, last.y, grabOffsetPx) : null, edge);
  };

  const autoScroll = () => {
    const scroller = document
      .elementFromPoint(last.x, last.y)
      ?.closest<HTMLElement>('[data-drag-scroll]');
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const dy = autoScrollStep(last.y, rect.top, rect.bottom);
      const dx =
        scroller.scrollWidth > scroller.clientWidth
          ? autoScrollStep(last.x, rect.left, rect.right)
          : 0;
      if (dy !== 0 || dx !== 0) {
        scroller.scrollBy(dx, dy);
        refresh();
      }
    }
    frame = window.requestAnimationFrame(autoScroll);
  };

  const begin = () => {
    dragging = true;
    store.begin(
      {
        id: event.id,
        title: event.title,
        type: event.type,
        status: event.status,
        start: event.start,
        durationMin: Math.max(0, wallMinutes(event.end) - wallMinutes(event.start)),
      },
      last.x,
      last.y,
    );
    document.documentElement.dataset.dragging = 'true';
    if (touch) navigator.vibrate?.(10);
    refresh();
    frame = window.requestAnimationFrame(autoScroll);
  };

  const cleanup = () => {
    window.clearTimeout(pressTimer);
    window.clearTimeout(edgeTimer);
    window.cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', onContextMenu, true);
    delete document.documentElement.dataset.dragging;
    if (dragging) useCalendarDrag.getState().end();
  };

  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    last = { x: ev.clientX, y: ev.clientY };
    const dx = last.x - origin.x;
    const dy = last.y - origin.y;
    if (!dragging) {
      if (touch) {
        if (exceedsLongPressMove(dx, dy)) cleanup(); // era rolagem
        return;
      }
      if (!exceedsDragStart(dx, dy)) return;
      begin();
    }
    ev.preventDefault();
    refresh();
  }
  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    const target = dragging ? useCalendarDrag.getState().target : null;
    const wasDragging = dragging;
    cleanup();
    if (!wasDragging) return;
    swallowNextClick();
    if (target) requestMove(event.id, target);
  }
  function onCancel(ev: PointerEvent) {
    if (ev.pointerId === pointerId) cleanup();
  }
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== 'Escape' || !dragging) return;
    ev.preventDefault();
    ev.stopPropagation();
    cleanup();
    swallowNextClick();
  }
  // Toque: depois de começar, o dedo arrasta o chip e não rola a página.
  function onTouchMove(ev: TouchEvent) {
    if (dragging && ev.cancelable) ev.preventDefault();
  }
  function onContextMenu(ev: Event) {
    if (touch) ev.preventDefault();
  }

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', onContextMenu, true);
  if (touch) pressTimer = window.setTimeout(begin, DRAG_LONG_PRESS_MS);
}

/**
 * Props para o botão principal de um chip ou bloco: arrastar para outro dia. Fora do calendário
 * (sem `CalendarDragContext`) não faz nada.
 */
export function useChipDrag(event: StudyEvent): {
  onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
} {
  const api = useContext(CalendarDragContext);
  if (!api) return {};
  return {
    onPointerDown: (e) => {
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      track(e, event, api);
    },
  };
}

/** Este compromisso está sendo arrastado (o original fica esmaecido)? */
export const useIsDragging = (id: string): boolean => useCalendarDrag((s) => s.source?.id === id);

/** Este dia é o alvo do arraste agora? (`minutes` só na grade de horas.) */
export const useDropTarget = (date: string): DropTarget | null =>
  useCalendarDrag((s) => (s.target?.date === date ? s.target : null));
