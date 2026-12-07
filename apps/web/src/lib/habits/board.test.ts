import { describe, expect, it } from 'vitest';
import { EVERY_DAY, habitLogId, habitSchema, restDayId, type Habit } from '@daily/shared';
import { buildHabitContext } from './context';
import {
  BOARD_FIT_MAX_HABITS,
  boardAction,
  boardDays,
  boardLayout,
  boardSummary,
  dayPhrase,
  lengthToPx,
  minCardH,
  progressText,
  type BoardMetrics,
} from './board';

/** Os tokens `--ds-board-*` em px (rem = 16 px); no celular, sempre 2 colunas. */
const DESKTOP: BoardMetrics = {
  gap: 8,
  cardMinW: 152,
  cardMaxW: 352,
  cardMaxH: 256,
  cardPad: 10,
  cardInnerGap: 8,
  headH: 24,
  touch: 44,
  heatCellMin: 6,
  heatCellMax: 12,
  heatGap: 2,
  minColumns: 1,
  maxColumns: 6,
};
const PHONE: BoardMetrics = { ...DESKTOP, minColumns: 2, maxColumns: 2 };

/**
 * Área útil da grade (largura × altura) medida no app em cada janela de referência: a janela
 * menos barra lateral/topbar, cabeçalho com o seletor de dia, respiros e a folga do botão
 * flutuante no celular (360 e 390 com toque, que deixa os controles mais altos).
 */
const WINDOWS = {
  '360×640': { width: 312, height: 350, m: PHONE },
  '390×844': { width: 342, height: 554, m: PHONE },
  '768×1024': { width: 648, height: 722, m: DESKTOP },
  '1366×768': { width: 848, height: 562, m: DESKTOP },
  '1920×1080': { width: 848, height: 874, m: DESKTOP },
} as const;
const DESKTOPS = ['768×1024', '1366×768', '1920×1080'] as const;
const PHONES = ['360×640', '390×844'] as const;

const layoutAt = (name: keyof typeof WINDOWS, habits: number) => {
  const { width, height, m } = WINDOWS[name];
  return boardLayout(habits, width, height, m);
};

describe('boardLayout: janelas de referência', () => {
  it.each([1, 8, 12])('tablet e desktop: %i hábito(s) + “+” cabem sem rolar', (habits) => {
    for (const name of DESKTOPS) {
      const layout = layoutAt(name, habits);
      expect(layout.fits, name).toBe(true);
      expect(layout.columns * layout.rows, name).toBeGreaterThanOrEqual(habits + 1);
      // O cartão inteiro cabe, com o calendário e o check do tamanho do alvo de toque.
      expect(layout.cardH, name).toBeGreaterThanOrEqual(minCardH(DESKTOP));
      const { height } = WINDOWS[name];
      expect(
        layout.rows * layout.cardH + (layout.rows - 1) * DESKTOP.gap,
        name,
      ).toBeLessThanOrEqual(height);
    }
  });

  it('tablet e desktop: 3 a 6 colunas com 12 hábitos, com o calendário', () => {
    for (const name of DESKTOPS) {
      const layout = layoutAt(name, 12);
      expect(layout.columns, name).toBeGreaterThanOrEqual(3);
      expect(layout.columns, name).toBeLessThanOrEqual(6);
      expect(layout.weeks, name).toBeGreaterThan(0);
    }
    expect(layoutAt('1366×768', 12)).toMatchObject({ columns: 5, rows: 3 });
    expect(layoutAt('768×1024', 12)).toMatchObject({ columns: 4, rows: 4 });
  });

  it.each([1, 8, 12, 13])(
    'celular: %i hábito(s) sempre em 2 colunas, com o calendário',
    (habits) => {
      for (const name of PHONES) {
        const layout = layoutAt(name, habits);
        expect(layout.columns, name).toBe(2);
        expect(layout.weeks, name).toBeGreaterThan(0);
        expect(layout.heatCell, name).toBeGreaterThanOrEqual(PHONE.heatCellMin);
        expect(layout.cardH, name).toBeGreaterThanOrEqual(minCardH(PHONE));
      }
    },
  );

  it('celular: poucos hábitos cabem; com muitos o calendário fica e a página rola', () => {
    expect(layoutAt('390×844', 1).fits).toBe(true);
    expect(layoutAt('390×844', 8).fits).toBe(false);
    expect(layoutAt('360×640', 12).fits).toBe(false);
  });

  it('1 hábito: cartão limitado pelo máximo (não vira um painel gigante)', () => {
    const layout = layoutAt('1920×1080', 1);
    expect(layout).toMatchObject({ columns: 2, rows: 1 });
    expect(layout.cardW).toBeLessThanOrEqual(DESKTOP.cardMaxW);
    expect(layout.cardH).toBeLessThanOrEqual(DESKTOP.cardMaxH);
  });

  it(`com ${BOARD_FIT_MAX_HABITS + 1} hábitos a página rola, com cartões confortáveis`, () => {
    for (const name of Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]) {
      expect(layoutAt(name, BOARD_FIT_MAX_HABITS + 1).fits, name).toBe(false);
    }
  });

  it('semanas do mini calendário crescem com a largura do cartão, até o teto', () => {
    const narrow = layoutAt('768×1024', 12);
    const wide = layoutAt('1920×1080', 12);
    expect(wide.weeks).toBeGreaterThan(narrow.weeks);
    expect(wide.weeks).toBeLessThanOrEqual(26);
  });

  it('lengthToPx lê rem, px e números', () => {
    expect(lengthToPx(' 1.5rem', 16)).toBe(24);
    expect(lengthToPx('12px', 16)).toBe(12);
    expect(lengthToPx('6', 16)).toBe(6);
    expect(lengthToPx('', 16)).toBe(0);
  });
});

/* ---------------------------------------------------------------------------------------- */

const TODAY = '2026-11-11'; // quarta
const habit = (patch: Partial<Habit> & { id: string }): Habit =>
  habitSchema.parse({
    name: patch.id,
    icon: 'target',
    color: 'ciano',
    type: 'check',
    unit: '',
    source: 'manual',
    rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: null, time: null }],
    createdAt: '2026-11-01T08:00:00',
    order: 0,
    ...patch,
  });
const log = (h: Habit, date: string, value: number) => ({
  id: habitLogId(h.id, date),
  habitId: h.id,
  date,
  value,
  updatedAt: `${date}T09:00:00`,
});

const leitura = habit({ id: 'leitura' });
const academia = habit({
  id: 'academia',
  rules: [
    {
      since: '2026-11-01',
      repeat: { kind: 'dias-da-semana', days: [1, 3, 5] },
      target: null,
      time: null,
    },
  ],
});
const paginas = habit({
  id: 'paginas',
  type: 'quantidade',
  unit: 'páginas',
  rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: 20, time: null }],
});
const agua = habit({
  id: 'agua',
  type: 'quantidade',
  unit: 'ml',
  source: 'agua',
  rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: 3000, time: null }],
});
const foco = habit({
  id: 'foco',
  type: 'quantidade',
  unit: 'min',
  source: 'foco',
  rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: 30, time: null }],
});

const ctxOf = (
  logs: ReturnType<typeof log>[] = [],
  waterMl = 0,
  rest: { habitId: string | null; date: string }[] = [],
) =>
  buildHabitContext(
    {
      habitLogs: logs,
      waterLogs: waterMl ? [{ id: 'w1', date: TODAY, time: '09:00', ml: waterMl }] : [],
      focusSessions: [],
      restDays: rest.map((r) => ({ ...r, id: restDayId(r.habitId, r.date) })),
    },
    TODAY,
  );

describe('boardAction: estados do botão', () => {
  it('check: Marcar → Feito (o próximo clique desmarca)', () => {
    expect(boardAction(leitura, TODAY, ctxOf(), 250)).toMatchObject({
      kind: 'marcar',
      done: false,
      next: 1,
      enabled: true,
    });
    expect(boardAction(leitura, TODAY, ctxOf([log(leitura, TODAY, 1)]), 250)).toMatchObject({
      kind: 'feito',
      done: true,
      next: 0,
    });
  });

  it('não agendado: discreto e sem ação', () => {
    // Terça, 10/11: a academia é seg, qua e sex.
    expect(boardAction(academia, '2026-11-10', ctxOf(), 250)).toMatchObject({
      kind: 'nao-agendado',
      enabled: false,
      next: null,
    });
  });

  it('descanso: o clique registra a meta (cumprir num descanso conta como feito)', () => {
    const ctx = ctxOf([], 0, [{ habitId: null, date: TODAY }]);
    expect(boardAction(leitura, TODAY, ctx, 250)).toMatchObject({ kind: 'descanso', next: 1 });
    expect(boardAction(paginas, TODAY, ctx, 250)).toMatchObject({ kind: 'descanso', next: 20 });
  });

  it('dia passado (ontem) segue as mesmas regras', () => {
    expect(boardAction(leitura, '2026-11-10', ctxOf(), 250)).toMatchObject({
      kind: 'marcar',
      enabled: true,
    });
  });

  it('quantidade manual: soma o passo até a meta e mostra o progresso', () => {
    const action = boardAction(paginas, TODAY, ctxOf([log(paginas, TODAY, 5)]), 250);
    expect(action).toMatchObject({ kind: 'somar', step: 1, next: 6 });
    expect(progressText(paginas, action.progress!)).toBe('5 de 20 páginas');
  });

  it('água: soma o copo padrão, mostra “1,5 de 3 L” e continua somando depois da meta', () => {
    const half = boardAction(agua, TODAY, ctxOf([], 1500), 250);
    expect(half).toMatchObject({ kind: 'somar', step: 250, enabled: true, done: false });
    expect(progressText(agua, half.progress!)).toBe('1,5 de 3 L');
    const full = boardAction(agua, TODAY, ctxOf([], 3000), 250);
    expect(full).toMatchObject({ kind: 'feito', done: true, step: 250, enabled: true });
    expect(
      boardAction(agua, TODAY, ctxOf([], 0, [{ habitId: 'agua', date: TODAY }]), 250),
    ).toMatchObject({ kind: 'descanso', enabled: true });
  });

  it('foco: automático, sem ação', () => {
    expect(boardAction(foco, TODAY, ctxOf(), 250)).toMatchObject({
      kind: 'automatico',
      enabled: false,
    });
  });
});

describe('boardSummary: X de Y feitos', () => {
  it('conta só agendados; descanso conta como cumprido; arquivados ficam de fora', () => {
    const arquivado = habit({ id: 'velho', archivedAt: '2026-11-05T10:00:00' });
    const ctx = ctxOf([log(leitura, TODAY, 1)], 0, [{ habitId: 'paginas', date: TODAY }]);
    expect(boardSummary([leitura, academia, paginas, arquivado], TODAY, ctx)).toEqual({
      done: 2,
      total: 3,
      complete: false,
    });
    // Terça: a academia não conta.
    expect(
      boardSummary([leitura, academia], '2026-11-10', ctxOf([log(leitura, '2026-11-10', 1)])),
    ).toEqual({
      done: 1,
      total: 1,
      complete: true,
    });
  });

  it('nada agendado não é “tudo feito”', () => {
    expect(boardSummary([academia], '2026-11-10', ctxOf())).toEqual({
      done: 0,
      total: 0,
      complete: false,
    });
  });
});

describe('seletor de dia', () => {
  it('hoje e os 7 dias anteriores; frases relativas', () => {
    expect(boardDays(TODAY)).toHaveLength(8);
    expect(boardDays(TODAY).at(-1)).toBe('2026-11-04');
    expect(dayPhrase(TODAY, TODAY)).toBe('hoje');
    expect(dayPhrase('2026-11-10', TODAY)).toBe('ontem');
    expect(dayPhrase('2026-11-09', TODAY)).toBe('anteontem');
    expect(dayPhrase('2026-11-08', TODAY)).toMatch(/^em dom\., 8 de nov/);
  });
});
