import { describe, expect, it } from 'vitest';
import {
  autoScrollStep,
  edgeSide,
  exceedsDragStart,
  exceedsLongPressMove,
  isHorizontalIntent,
  shouldCloseSheet,
  swipeDirection,
  SWIPE_MOUSE_MAX_MS,
  WHEEL_IDLE,
  wheelStep,
} from './gesture';

describe('swipeDirection', () => {
  it('deslize longo e horizontal troca o período (esquerda avança, direita volta)', () => {
    expect(swipeDirection({ dx: -120, dy: 10, dtMs: 300 })).toBe('left');
    expect(swipeDirection({ dx: 120, dy: -10, dtMs: 300 })).toBe('right');
  });

  it('deslize curto e lento não conta', () => {
    expect(swipeDirection({ dx: -40, dy: 0, dtMs: 400 })).toBeNull();
  });

  it('um flick rápido e curto conta', () => {
    expect(swipeDirection({ dx: -40, dy: 4, dtMs: 60 })).toBe('left');
  });

  it('um deslocamento muito pequeno nunca conta, nem rápido', () => {
    expect(swipeDirection({ dx: -12, dy: 0, dtMs: 10 })).toBeNull();
  });

  it('gesto longo demais é segurar, não deslizar', () => {
    expect(swipeDirection({ dx: -200, dy: 0, dtMs: 900 })).toBeNull();
  });

  it('com o mouse o limite de tempo é maior', () => {
    expect(swipeDirection({ dx: -200, dy: 0, dtMs: 900 }, SWIPE_MOUSE_MAX_MS)).toBe('left');
    expect(swipeDirection({ dx: -200, dy: 0, dtMs: 1300 }, SWIPE_MOUSE_MAX_MS)).toBeNull();
  });

  it('gesto mais vertical que horizontal é rolagem', () => {
    expect(swipeDirection({ dx: -80, dy: 70, dtMs: 200 })).toBeNull();
    expect(swipeDirection({ dx: -80, dy: 120, dtMs: 200 })).toBeNull();
  });

  it('exige que o horizontal domine (1,6×) o vertical', () => {
    expect(swipeDirection({ dx: -100, dy: 70, dtMs: 200 })).toBeNull();
    expect(swipeDirection({ dx: -100, dy: 50, dtMs: 200 })).toBe('left');
  });
});

describe('isHorizontalIntent', () => {
  it('só decide depois de passar da folga e com o horizontal dominando', () => {
    expect(isHorizontalIntent(6, 0)).toBe(false);
    expect(isHorizontalIntent(30, 4)).toBe(true);
    expect(isHorizontalIntent(30, 30)).toBe(false);
  });
});

describe('shouldCloseSheet', () => {
  it('fecha ao arrastar a alça longe o bastante para baixo', () => {
    expect(shouldCloseSheet({ dy: 140, dtMs: 800 })).toBe(true);
    expect(shouldCloseSheet({ dy: 60, dtMs: 800 })).toBe(false);
  });

  it('fecha com um arrasto rápido mesmo curto', () => {
    expect(shouldCloseSheet({ dy: 50, dtMs: 60 })).toBe(true);
  });

  it('arrastar para cima nunca fecha', () => {
    expect(shouldCloseSheet({ dy: -200, dtMs: 100 })).toBe(false);
  });
});

describe('toque longo', () => {
  it('cancela quando o dedo anda além da tolerância (era rolagem)', () => {
    expect(exceedsLongPressMove(3, 3)).toBe(false);
    expect(exceedsLongPressMove(0, 12)).toBe(true);
  });
});

describe('arrastar chips', () => {
  it('o mouse só arrasta depois do limiar (antes é clique)', () => {
    expect(exceedsDragStart(3, 2)).toBe(false);
    expect(exceedsDragStart(4, 3)).toBe(true);
  });

  it('borda lateral: por dentro e um pouco por fora, só na altura do calendário', () => {
    const rect = { left: 100, right: 900, top: 50, bottom: 650 };
    expect(edgeSide(110, 300, rect)).toBe(-1);
    expect(edgeSide(80, 300, rect)).toBe(-1);
    expect(edgeSide(890, 300, rect)).toBe(1);
    expect(edgeSide(920, 300, rect)).toBe(1);
    expect(edgeSide(500, 300, rect)).toBe(0);
    expect(edgeSide(40, 300, rect)).toBe(0);
    expect(edgeSide(110, 700, rect)).toBe(0);
  });

  it('rolagem automática perto das bordas, mais rápida colada nelas', () => {
    expect(autoScrollStep(300, 0, 600)).toBe(0);
    expect(autoScrollStep(2, 0, 600)).toBeLessThan(0);
    expect(autoScrollStep(598, 0, 600)).toBeGreaterThan(0);
    expect(Math.abs(autoScrollStep(0, 0, 600))).toBeGreaterThan(
      Math.abs(autoScrollStep(40, 0, 600)),
    );
    expect(autoScrollStep(-30, 0, 600)).toBe(-16);
  });

  it('área pequena demais não rola sozinha', () => {
    expect(autoScrollStep(2, 0, 100)).toBe(0);
  });
});

describe('trackpad (rolagem horizontal)', () => {
  const run = (events: { dx: number; dy?: number; t: number }[]) => {
    let state = WHEEL_IDLE;
    const fired: number[] = [];
    for (const e of events) {
      const out = wheelStep(state, { dx: e.dx, dy: e.dy ?? 0, t: e.t });
      state = out.state;
      if (out.fire) fired.push(out.fire);
    }
    return fired;
  };

  it('acumula até o limiar e troca uma vez por gesto', () => {
    expect(
      run([
        { dx: 30, t: 0 },
        { dx: 30, t: 16 },
        { dx: 30, t: 32 },
        { dx: 60, t: 48 },
      ]),
    ).toEqual([1]);
  });

  it('para a direita volta', () => {
    expect(
      run([
        { dx: -50, t: 0 },
        { dx: -50, t: 16 },
      ]),
    ).toEqual([-1]);
  });

  it('a inércia do mesmo gesto não pula outro período; uma pausa libera', () => {
    expect(
      run([
        { dx: 90, t: 0 },
        { dx: 90, t: 100 },
        { dx: 90, t: 200 },
        { dx: 90, t: 600 },
      ]),
    ).toEqual([1, 1]);
  });

  it('rolagem vertical (ou diagonal) não troca', () => {
    expect(
      run([
        { dx: 40, dy: 100, t: 0 },
        { dx: 50, dy: 90, t: 16 },
      ]),
    ).toEqual([]);
  });
});
