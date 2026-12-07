import { useEffect, useRef, type RefObject } from 'react';
import { swallowNextClick } from './swallow-click';
import {
  swipeDirection,
  SWIPE_MAX_MS,
  SWIPE_MOUSE_MAX_MS,
  WHEEL_IDLE,
  wheelStep,
  type SwipeDirection,
} from './gesture';

interface SwipeOptions {
  enabled: boolean;
  /** `left` = dedo para a esquerda (avançar); `right` = para a direita (voltar). */
  onSwipe: (direction: Exclude<SwipeDirection, null>) => void;
  /** Também com o mouse (arrastar e soltar na horizontal). Padrão: só toque e caneta. */
  mouse?: boolean;
  /** Também a rolagem horizontal do trackpad (uma troca por gesto). */
  wheel?: boolean;
}

/** Onde o gesto não começa: chips (o arrastar deles), campos e áreas marcadas. */
const IGNORE = '[data-chip], [data-no-swipe], input, select, textarea, [contenteditable="true"]';

/** Dentro de uma área que ainda rola na horizontal (Semana estreita): o gesto é dela. */
function inHorizontalScroller(target: Element): boolean {
  const scroller = target.closest<HTMLElement>('[data-scroll-x]');
  return Boolean(scroller && scroller.scrollWidth > scroller.clientWidth + 1);
}

/**
 * Deslizar na horizontal muda o período. Usa eventos de ponteiro, sem biblioteca: as áreas que
 * rolam devem ter `touch-action: pan-y` (o navegador cuida da rolagem vertical e deixa o gesto
 * horizontal conosco), então não há conflito com rolar a página. Nunca começa sobre um chip (o
 * arrastar dele), sobre campos nem dentro de uma área que rola para os lados. Com o mouse, um
 * deslize reconhecido engole o clique que viria depois (não cria evento nem abre o dia).
 */
export function useSwipe(
  ref: RefObject<HTMLElement | null>,
  { enabled, onSwipe, mouse = false, wheel = false }: SwipeOptions,
) {
  const onSwipeRef = useRef(onSwipe);
  useEffect(() => {
    onSwipeRef.current = onSwipe;
  }, [onSwipe]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let start: { x: number; y: number; t: number; id: number; mouse: boolean } | null = null;
    let wheelState = WHEEL_IDLE;

    const onDown = (e: PointerEvent) => {
      const isMouse = e.pointerType === 'mouse';
      if ((isMouse && (!mouse || e.button !== 0)) || !e.isPrimary) return;
      const target = e.target as Element;
      if (target.closest(IGNORE) || inHorizontalScroller(target)) return;
      start = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, mouse: isMouse };
    };
    const onUp = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const direction = swipeDirection(
        { dx: e.clientX - start.x, dy: e.clientY - start.y, dtMs: e.timeStamp - start.t },
        start.mouse ? SWIPE_MOUSE_MAX_MS : SWIPE_MAX_MS,
      );
      const wasMouse = start.mouse;
      start = null;
      if (!direction) return;
      if (wasMouse) swallowNextClick();
      onSwipeRef.current(direction);
    };
    const cancel = () => {
      start = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || inHorizontalScroller(e.target as Element)) return;
      const out = wheelStep(wheelState, { dx: e.deltaX, dy: e.deltaY, t: e.timeStamp });
      wheelState = out.state;
      if (out.fire !== 0) onSwipeRef.current(out.fire === 1 ? 'left' : 'right');
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', cancel);
    if (wheel) el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('wheel', onWheel);
    };
  }, [ref, enabled, mouse, wheel]);
}
