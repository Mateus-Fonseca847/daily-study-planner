import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useReducedMotion } from '../../lib/responsive/use-media';

/** Arrasto mínimo (px) com o mouse para trocar de aba. */
export const DRAG_SWITCH_PX = 40;

/**
 * Abas lado a lado numa faixa horizontal com `scroll-snap`: o dedo (e o trackpad) já rolam
 * nativamente; o mouse arrasta por eventos de ponteiro e solta na aba mais próxima. A aba ativa
 * sai da posição da rolagem. Sem `scroll-snap` brigando com a rolagem vertical: cada painel rola
 * na vertical por conta própria.
 */
export function useSwipeTabs(scrollerRef: RefObject<HTMLElement | null>, count: number) {
  const [active, setActive] = useState(0);
  const reduced = useReducedMotion();
  const drag = useRef<{ x: number; left: number; id: number } | null>(null);

  const goTo = useCallback(
    (index: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      const i = Math.max(0, Math.min(count - 1, index));
      setActive(i);
      el.scrollTo({ left: i * el.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
    },
    [scrollerRef, count, reduced],
  );

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => {
      if (drag.current || el.clientWidth === 0) return;
      setActive(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / el.clientWidth))));
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if ((e.target as Element).closest('button, a, input, textarea, select, [role="menu"]'))
        return;
      if (el.scrollWidth <= el.clientWidth) return; // lado a lado: nada para arrastar
      drag.current = { x: e.clientX, left: el.scrollLeft, id: e.pointerId };
      el.style.scrollSnapType = 'none';
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      el.scrollLeft = d.left - (e.clientX - d.x);
    };
    const onUp = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      el.style.scrollSnapType = '';
      const dx = e.clientX - d.x;
      const from = Math.round(d.left / el.clientWidth);
      goTo(Math.abs(dx) >= DRAG_SWITCH_PX ? from + (dx < 0 ? 1 : -1) : from);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [scrollerRef, count, goTo]);

  return { active, goTo };
}
