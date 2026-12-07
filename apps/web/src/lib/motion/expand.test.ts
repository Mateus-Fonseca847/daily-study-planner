import { describe, expect, it } from 'vitest';
import {
  expandKeyframes,
  flipTransform,
  isVisible,
  motionKind,
  parseDuration,
  reverseDuration,
  scaledRadius,
} from './expand';

const card = { x: 40, y: 300, width: 200, height: 160 };
const screen = { x: 460, y: 45, width: 520, height: 810 };
const viewport = { width: 1440, height: 900 };

describe('flipTransform', () => {
  it('leva a tela ao retângulo do cartão', () => {
    const t = flipTransform(card, screen);
    expect(t.translateX).toBe(-420);
    expect(t.translateY).toBe(255);
    expect(t.scaleX).toBeCloseTo(200 / 520);
    expect(t.scaleY).toBeCloseTo(160 / 810);
    // canto e tamanho conferem: x' = to.x + translate; largura' = to.width × escala
    expect(screen.x + t.translateX).toBe(card.x);
    expect(screen.width * t.scaleX).toBeCloseTo(card.width);
  });

  it('mesmo retângulo = identidade; tela sem tamanho não divide por zero', () => {
    expect(flipTransform(card, card)).toEqual({
      translateX: 0,
      translateY: 0,
      scaleX: 1,
      scaleY: 1,
    });
    expect(Number.isFinite(flipTransform(card, { ...screen, width: 0 }).scaleX)).toBe(true);
  });
});

describe('expandKeyframes', () => {
  it('começa no cartão e termina sem transform, com o raio da tela', () => {
    const [start, end] = expandKeyframes(card, screen, 16, 20);
    expect(start.transform).toMatch(/^translate\(-420px, 255px\) scale\(/);
    expect(end).toEqual({ transform: 'none', borderRadius: '20px' });
  });

  it('o raio inicial compensa a escala nos dois eixos', () => {
    const t = flipTransform(card, screen);
    expect(scaledRadius(16, t)).toBe(
      `${Math.round((16 / t.scaleX) * 100) / 100}px / ${Math.round((16 / t.scaleY) * 100) / 100}px`,
    );
  });
});

describe('motionKind', () => {
  it('expande com o cartão visível e movimento permitido', () => {
    expect(motionKind({ reducedMotion: false, origin: card, viewport })).toBe('expand');
  });

  it('movimento reduzido: só fade', () => {
    expect(motionKind({ reducedMotion: true, origin: card, viewport })).toBe('fade');
  });

  it('sem cartão, fora da janela (rolou) ou sem tamanho (sumiu): fade', () => {
    expect(motionKind({ reducedMotion: false, origin: null, viewport })).toBe('fade');
    expect(motionKind({ reducedMotion: false, origin: { ...card, y: 1000 }, viewport })).toBe(
      'fade',
    );
    expect(motionKind({ reducedMotion: false, origin: { ...card, y: -200 }, viewport })).toBe(
      'fade',
    );
    expect(isVisible({ x: 0, y: 0, width: 0, height: 0 }, viewport)).toBe(false);
  });

  it('parcialmente visível ainda expande', () => {
    expect(isVisible({ ...card, y: 850 }, viewport)).toBe(true);
  });
});

describe('reverseDuration', () => {
  it('fechar no meio volta só o caminho já feito', () => {
    expect(reverseDuration(1, 260)).toBe(260);
    expect(reverseDuration(0.5, 260)).toBe(130);
    expect(reverseDuration(0, 260)).toBe(0);
  });

  it('progresso inválido ou fora de 0–1 é limitado', () => {
    expect(reverseDuration(1.4, 260)).toBe(260);
    expect(reverseDuration(-1, 260)).toBe(0);
    expect(reverseDuration(Number.NaN, 260)).toBe(260);
  });
});

describe('parseDuration', () => {
  it('lê ms e s; inválido cai no padrão', () => {
    expect(parseDuration('320ms', 0)).toBe(320);
    expect(parseDuration(' 0.26s ', 0)).toBe(260);
    expect(parseDuration('', 300)).toBe(300);
    expect(parseDuration('rápido', 300)).toBe(300);
  });
});
