import { useLayoutEffect, useState, type RefObject } from 'react';
import {
  boardLayout,
  lengthToPx,
  type BoardLayout,
  type BoardMetrics,
} from '../../../lib/habits/board';

/** Token de cada medida do Painel (`styles/tokens.css`). */
const TOKENS: Record<keyof BoardMetrics, string> = {
  gap: '--ds-board-gap',
  cardMinW: '--ds-board-card-min-w',
  cardMaxW: '--ds-board-card-max-w',
  cardMaxH: '--ds-board-card-max-h',
  cardPad: '--ds-board-card-pad',
  cardInnerGap: '--ds-board-inner-gap',
  headH: '--ds-board-head-h',
  touch: '--ds-touch',
  heatCellMin: '--ds-board-heat-cell-min',
  heatCellMax: '--ds-board-heat-cell-max',
  heatGap: '--ds-board-heat-gap',
  minColumns: '--ds-board-min-cols',
  maxColumns: '--ds-board-max-cols',
};

/** Lê as medidas do Painel dos tokens, já em px. */
function readMetrics(): BoardMetrics {
  const style = getComputedStyle(document.documentElement);
  const rootPx = Number.parseFloat(style.fontSize);
  const entries = Object.entries(TOKENS).map(([key, token]) => [
    key,
    lengthToPx(style.getPropertyValue(token), rootPx),
  ]);
  return Object.fromEntries(entries) as unknown as BoardMetrics;
}

const same = (a: BoardLayout | null, b: BoardLayout): boolean =>
  a !== null && (Object.keys(b) as (keyof BoardLayout)[]).every((key) => a[key] === b[key]);

/**
 * Mede a área útil do Painel e devolve a grade: largura = a da grade; altura = a área rolável da
 * página (`data-page-scroll`) menos o que vem antes da grade (topo, cabeçalho, seletor de dia), o
 * que vem depois (arquivados) e o respiro de baixo do corpo (`data-page-body`). Remede quando a janela ou a grade mudam.
 */
export function useBoardLayout(
  gridRef: RefObject<HTMLElement | null>,
  habits: number,
): BoardLayout | null {
  const [layout, setLayout] = useState<BoardLayout | null>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const scroller = grid.closest<HTMLElement>('[data-page-scroll]');
    const body = grid.closest<HTMLElement>('[data-page-body]');

    const measure = () => {
      const width = grid.clientWidth;
      let height = window.innerHeight - grid.getBoundingClientRect().top;
      if (scroller) {
        const top =
          grid.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop;
        height = scroller.clientHeight - top;
      }
      if (body) height -= Number.parseFloat(getComputedStyle(body).paddingBottom) || 0;
      // O que vem depois da grade (os arquivados, recolhidos) também precisa caber.
      const gap = grid.parentElement
        ? Number.parseFloat(getComputedStyle(grid.parentElement).rowGap) || 0
        : 0;
      for (let el = grid.nextElementSibling; el; el = el.nextElementSibling) {
        height -= (el as HTMLElement).offsetHeight + gap;
      }
      const next = boardLayout(habits, width, height, readMetrics());
      setLayout((current) => (same(current, next) ? current : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (scroller) observer.observe(scroller);
    for (let el = grid.nextElementSibling; el; el = el.nextElementSibling) observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [gridRef, habits]);

  return layout;
}
