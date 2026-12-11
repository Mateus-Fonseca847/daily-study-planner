import { describe, expect, it } from 'vitest';
import {
  fitName,
  monthGrid,
  SHARE_FORMATS,
  shareCardSvg,
  shareLayout,
  type ShareCardInput,
} from './share-card';

const colors = {
  bg: '#000',
  surface: '#111',
  fg: '#fff',
  muted: '#999',
  habit: '#0af',
  onHabit: '#000',
  cell: '#333',
  line: '#222',
};

const input = (over: Partial<ShareCardInput> = {}): ShareCardInput => ({
  format: 'adesivo',
  month: '2026-11',
  monthLabel: 'Novembro de 2026',
  habitName: 'Leitura',
  iconMarkup: '<path d="M2 2h20"/>',
  days: { '2026-11-02': 'feito', '2026-11-03': 'previsto', '2026-11-04': 'descanso' },
  consistency: '87%',
  streak: '12 dias',
  colors,
  ...over,
});

describe('monthGrid', () => {
  it('fevereiro de 28 dias começando no domingo: 4 semanas exatas', () => {
    const weeks = monthGrid('2026-02'); // 01/02/2026 é domingo
    expect(weeks).toHaveLength(4);
    expect(weeks[0]![0]).toBe('2026-02-01');
    expect(weeks.flat().filter(Boolean)).toHaveLength(28);
  });

  it('bissexto: fevereiro de 2028 tem 29 dias', () => {
    expect(monthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29);
  });

  it('mês de 31 dias começando no sábado: 6 semanas', () => {
    const weeks = monthGrid('2026-08'); // 01/08/2026 é sábado
    expect(weeks).toHaveLength(6);
    expect(weeks[0]!.slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(weeks[0]![6]).toBe('2026-08-01');
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it('mês de 30 dias: cada semana tem 7 posições', () => {
    const weeks = monthGrid('2026-11');
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
  });
});

describe('shareLayout', () => {
  for (const format of ['adesivo', 'transparente'] as const) {
    it(`${format}: dimensões e a grade de 6 semanas cabe dentro das margens`, () => {
      const L = shareLayout(format);
      expect([L.width, L.height]).toEqual([
        SHARE_FORMATS[format].width,
        SHARE_FORMATS[format].height,
      ]);
      const gridRight = L.gridX + 7 * L.cell + 6 * L.gap;
      const gridBottom = L.gridY + 6 * L.cell + 5 * L.gap;
      expect(L.gridX).toBeGreaterThanOrEqual(L.pad);
      expect(gridRight).toBeLessThanOrEqual(L.width - L.pad);
      const bottom = L.statsY === null ? gridBottom : L.statsY + L.statSize + 48;
      expect(bottom).toBeLessThanOrEqual(L.height - L.pad);
      expect(L.cell).toBeGreaterThan(40);
    });
  }

  it('adesivo é um quadrado pequeno; só o transparente tem estatísticas', () => {
    expect(SHARE_FORMATS.adesivo.width).toBe(SHARE_FORMATS.adesivo.height);
    expect(SHARE_FORMATS.adesivo.width).toBeLessThan(1080);
    expect(shareLayout('adesivo').statsY).toBeNull();
    expect(shareLayout('transparente').statsY).not.toBeNull();
  });
});

describe('shareCardSvg', () => {
  it('adesivo: cartão de cantos redondos, um retângulo por dia, sem estatísticas nem marca', () => {
    const svg = shareCardSvg(input());
    expect(svg).toMatch(/^<svg [^>]*width="640" height="640"/);
    expect(svg).toContain('data-card=""');
    expect(svg.match(/data-day="/g)).toHaveLength(30);
    expect(svg).toContain('data-day="2026-11-02" data-state="feito"');
    expect(svg).toContain('data-day="2026-11-04" data-state="descanso"');
    expect(svg).toContain('data-day="2026-11-20" data-state="fora"');
    expect(svg).toContain('>Leitura</text>');
    expect(svg).toContain('>Novembro de 2026</text>');
    expect(svg).not.toContain('Constância');
    expect(svg).not.toContain('87%');
    expect(svg).not.toContain('Daily<');
  });

  it('transparente: sem fundo, com constância e sequência abaixo', () => {
    const svg = shareCardSvg(input({ format: 'transparente' }));
    expect(svg).toMatch(/width="1080" height="1332"/);
    expect(svg).not.toContain('data-card');
    expect(svg).not.toMatch(/<rect width=/);
    expect(svg).toContain('>87%</text>');
    expect(svg).toContain('>12 dias</text>');
    expect(svg).toContain('>Constância</text>');
    expect(svg).toContain('>Sequência</text>');
  });

  it('nada da conta na imagem; textos escapados', () => {
    expect(shareCardSvg(input())).not.toContain('@');
    expect(shareCardSvg(input({ habitName: 'A <b> & "c"' }))).toContain(
      'A &lt;b&gt; &amp; &quot;c&quot;',
    );
  });
  it('fonte embutida só quando informada', () => {
    expect(shareCardSvg(input())).not.toContain('@font-face');
    expect(shareCardSvg(input({ fontDataUrl: 'data:font/woff2;base64,AAAA' }))).toContain(
      "@font-face{font-family:'Daily Inter';src:url(data:font/woff2;base64,AAAA)",
    );
  });

  it('nome longo cortado com reticências', () => {
    expect(fitName('Um nome de hábito realmente muito comprido', 64, 400)).toMatch(/…$/);
    expect(fitName('Ler', 64, 400)).toBe('Ler');
  });
});
