/**
 * Transição “cartão que se expande” (FLIP): a tela é desenhada no lugar final e anima de volta ao
 * retângulo do cartão de origem só com `transform` (e o arredondamento corrigido pela escala), sem
 * animar largura nem altura. Tudo aqui é puro: o componente mede uma vez e entrega os retângulos.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlipTransform {
  translateX: number;
  translateY: number;
  scaleX: number;
  scaleY: number;
}

/** Como a tela, desenhada em `to`, precisa ser transformada para cobrir `from` (origem no topo à esquerda). */
export function flipTransform(from: Rect, to: Rect): FlipTransform {
  const safe = (n: number) => (n > 0 ? n : 1);
  return {
    translateX: from.x - to.x,
    translateY: from.y - to.y,
    scaleX: from.width / safe(to.width),
    scaleY: from.height / safe(to.height),
  };
}

export const transformCss = (t: FlipTransform): string =>
  `translate(${round(t.translateX)}px, ${round(t.translateY)}px) scale(${round(t.scaleX, 4)}, ${round(t.scaleY, 4)})`;

/** Arredondamento que, depois da escala, parece `radius` px (sem virar elipse achatada). */
export const scaledRadius = (radius: number, t: FlipTransform): string =>
  `${round(radius / t.scaleX)}px / ${round(radius / t.scaleY)}px`;

/** Tipo (não interface) para caber em `Keyframe` da Web Animations API. */
export type ExpandFrame = {
  transform: string;
  borderRadius: string;
};

/** Quadros de abrir: do cartão (`from`, raio `fromRadius`) até a tela (`to`, raio `toRadius`). */
export function expandKeyframes(
  from: Rect,
  to: Rect,
  fromRadius: number,
  toRadius: number,
): [ExpandFrame, ExpandFrame] {
  const t = flipTransform(from, to);
  return [
    { transform: transformCss(t), borderRadius: scaledRadius(fromRadius, t) },
    { transform: 'none', borderRadius: `${round(toRadius)}px` },
  ];
}

export type MotionKind = 'expand' | 'fade';

/** Expandir só com movimento permitido e um cartão de origem visível; senão, um fade curto. */
export function motionKind(options: {
  reducedMotion: boolean;
  origin: Rect | null;
  viewport: { width: number; height: number };
}): MotionKind {
  const { reducedMotion, origin, viewport } = options;
  if (reducedMotion || !origin) return 'fade';
  return isVisible(origin, viewport) ? 'expand' : 'fade';
}

/** O retângulo tem área e aparece (ao menos em parte) na janela. */
export function isVisible(rect: Rect, viewport: { width: number; height: number }): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  return (
    rect.x + rect.width > 0 &&
    rect.y + rect.height > 0 &&
    rect.x < viewport.width &&
    rect.y < viewport.height
  );
}

/**
 * Fechar no meio da abertura: a animação volta do ponto em que está. Com o progresso `p` (0 = no
 * cartão, 1 = tela aberta), o caminho de volta leva a fração `p` da duração de fechar.
 */
export function reverseDuration(progress: number, closeMs: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 1));
  return Math.round(p * closeMs);
}

/** Lê uma duração de token (`320ms`, `0.32s`); inválida = `fallback`. */
export function parseDuration(value: string, fallback: number): number {
  const text = value.trim();
  const match = /^(-?\d*\.?\d+)(ms|s)$/.exec(text);
  if (!match) return fallback;
  const n = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
