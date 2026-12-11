import { parseDayKey, shiftDay } from '../../dates';

/**
 * Imagem do mês para compartilhar (Story 1080×1920 ou quadrada 1080×1080), montada como SVG —
 * a fonte da verdade; a conversão para PNG acontece no aparelho. Puro: cores (já resolvidas dos
 * tokens), textos, a marcação do ícone e a fonte embutida chegam prontos.
 */

export type ShareFormat = 'story' | 'square';

export const SHARE_FORMATS: Record<ShareFormat, { width: number; height: number; label: string }> =
  {
    story: { width: 1080, height: 1920, label: 'Story (9:16)' },
    square: { width: 1080, height: 1080, label: 'Quadrado (1:1)' },
  };

/** Estado de cada dia na grade da imagem. */
export type ShareDay = 'feito' | 'previsto' | 'descanso' | 'fora' | 'futuro';

export interface ShareColors {
  bg: string;
  surface: string;
  fg: string;
  muted: string;
  /** Cor do hábito (preenchimento dos dias feitos e do ícone). */
  habit: string;
  /** Marca sobre a cor do hábito. */
  onHabit: string;
  /** Dia previsto e não feito. */
  cell: string;
  /** Contorno discreto dos dias fora da agenda e futuros. */
  line: string;
}

export interface ShareCardInput {
  format: ShareFormat;
  /** `yyyy-MM`. */
  month: string;
  /** “Novembro de 2026”. */
  monthLabel: string;
  habitName: string;
  /** Conteúdo interno do `<svg>` do ícone (24×24, traço), do próprio app. */
  iconMarkup: string;
  days: Readonly<Record<string, ShareDay>>;
  /** “87%”. */
  consistency: string;
  /** “12 dias”. */
  streak: string;
  /** `@usuario`, só com “Mostrar meu @” ligado. */
  handle: string | null;
  colors: ShareColors;
  /** `data:font/woff2;base64,…` para o texto não depender das fontes do visualizador. */
  fontDataUrl?: string | null;
}

/** Iniciais dos dias (domingo a sábado). */
export const SHARE_WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

/** Semanas do mês (domingo a sábado); `null` fora do mês. 4 a 6 linhas. */
export function monthGrid(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const lead = parseDayKey(first).getDay();
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = first; day.startsWith(month); day = shiftDay(day, 1)) days.push(day);
  while (days.length % 7 !== 0) days.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

export interface ShareLayout {
  width: number;
  height: number;
  pad: number;
  /** Topo e tamanho do cabeçalho (ícone + nome + mês). */
  headerY: number;
  iconSize: number;
  nameSize: number;
  monthSize: number;
  /** Grade: origem, célula e vão. */
  gridX: number;
  gridY: number;
  cell: number;
  gap: number;
  labelSize: number;
  statsY: number;
  statSize: number;
  footerY: number;
  footerSize: number;
}

/** Medidas da imagem. A grade sempre reserva 6 semanas, para todo mês caber igual. */
export function shareLayout(format: ShareFormat): ShareLayout {
  const { width, height } = SHARE_FORMATS[format];
  const story = format === 'story';
  const pad = story ? 96 : 72;
  const iconSize = story ? 120 : 88;
  const nameSize = story ? 64 : 52;
  const monthSize = story ? 40 : 32;
  const labelSize = story ? 32 : 26;
  const statSize = story ? 56 : 44;
  const footerSize = story ? 32 : 26;
  const gap = story ? 16 : 12;
  const headerH = iconSize;
  const labelsH = labelSize + 20;
  const statsH = statSize + 56;
  const footerH = footerSize + pad;
  const byWidth = (width - 2 * pad - 6 * gap) / 7;
  const roomH = height - pad - headerH - 48 - labelsH - statsH - 48 - footerH;
  const byHeight = (roomH - 5 * gap) / 6;
  const cell = Math.floor(Math.min(byWidth, byHeight));
  // Conteúdo centrado na vertical (no Story sobra altura; no quadrado, cabe justo).
  const contentH = headerH + 48 + labelsH + 6 * cell + 5 * gap + 48 + statsH;
  const headerY = Math.max(pad, Math.round((height - footerH - contentH) / 2));
  const gridW = 7 * cell + 6 * gap;
  const gridX = Math.round((width - gridW) / 2);
  const gridY = headerY + headerH + 48 + labelsH;
  const statsY = gridY + 6 * cell + 5 * gap + 48;
  return {
    width,
    height,
    pad,
    headerY,
    iconSize,
    nameSize,
    monthSize,
    gridX,
    gridY,
    cell,
    gap,
    labelSize,
    statsY,
    statSize,
    footerY: height - pad,
    footerSize,
  };
}

const escapeXml = (text: string): string =>
  text.replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!,
  );

/** Corta o nome para caber numa linha (a fonte é proporcional: estimativa conservadora). */
export function fitName(name: string, size: number, room: number): string {
  const max = Math.max(4, Math.floor(room / (size * 0.56)));
  const clean = name.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

const FONT = "'Daily Inter', 'Inter Variable', Inter, system-ui, sans-serif";

/** O SVG completo da imagem do mês. */
export function shareCardSvg(input: ShareCardInput): string {
  const L = shareLayout(input.format);
  const c = input.colors;
  const weeks = monthGrid(input.month);
  const parts: string[] = [];
  const fontFace = input.fontDataUrl
    ? `<style>@font-face{font-family:'Daily Inter';src:url(${input.fontDataUrl}) format('woff2');font-weight:100 900;}</style>`
    : '';

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" font-family="${FONT}">`,
    fontFace,
    `<rect width="${L.width}" height="${L.height}" fill="${c.bg}"/>`,
  );

  // Cabeçalho: ícone num círculo na cor do hábito, nome e mês.
  const r = L.iconSize / 2;
  const cx = L.pad + r;
  const cy = L.headerY + r;
  const scale = (L.iconSize * 0.5) / 24;
  parts.push(
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c.habit}"/>`,
    `<g transform="translate(${cx - 12 * scale} ${cy - 12 * scale}) scale(${scale})" fill="none" stroke="${c.onHabit}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${input.iconMarkup}</g>`,
  );
  const textX = L.pad + L.iconSize + 32;
  const name = fitName(input.habitName, L.nameSize, L.width - textX - L.pad);
  parts.push(
    `<text x="${textX}" y="${cy - 6}" font-size="${L.nameSize}" font-weight="700" fill="${c.fg}">${escapeXml(name)}</text>`,
    `<text x="${textX}" y="${cy + L.monthSize + 6}" font-size="${L.monthSize}" font-weight="500" fill="${c.muted}">${escapeXml(input.monthLabel)}</text>`,
  );

  // Iniciais dos dias.
  SHARE_WEEKDAYS.forEach((label, i) => {
    const x = L.gridX + i * (L.cell + L.gap) + L.cell / 2;
    parts.push(
      `<text x="${x}" y="${L.gridY - 20}" font-size="${L.labelSize}" font-weight="600" text-anchor="middle" fill="${c.muted}">${label}</text>`,
    );
  });

  // Grade do mês.
  const radius = Math.round(L.cell * 0.22);
  const daySize = Math.round(L.cell * 0.3);
  weeks.forEach((week, row) =>
    week.forEach((day, col) => {
      if (!day) return;
      const x = L.gridX + col * (L.cell + L.gap);
      const y = L.gridY + row * (L.cell + L.gap);
      const state = input.days[day] ?? 'fora';
      const fill =
        state === 'feito'
          ? c.habit
          : state === 'previsto' || state === 'descanso'
            ? c.cell
            : 'none';
      const stroke = fill === 'none' ? ` stroke="${c.line}" stroke-width="2"` : '';
      const opacity = state === 'descanso' ? ' opacity="0.5"' : '';
      parts.push(
        `<rect data-day="${day}" data-state="${state}" x="${x}" y="${y}" width="${L.cell}" height="${L.cell}" rx="${radius}" fill="${fill}"${stroke}${opacity}/>`,
        `<text x="${x + L.cell / 2}" y="${y + L.cell / 2 + daySize * 0.36}" font-size="${daySize}" font-weight="600" text-anchor="middle" fill="${state === 'feito' ? c.onHabit : c.muted}">${Number(day.slice(8))}</text>`,
      );
    }),
  );

  // Constância e sequência.
  const half = (L.width - 2 * L.pad) / 2;
  const stat = (x: number, value: string, label: string) =>
    `<text x="${x}" y="${L.statsY + L.statSize}" font-size="${L.statSize}" font-weight="700" text-anchor="middle" fill="${c.fg}">${escapeXml(value)}</text>` +
    `<text x="${x}" y="${L.statsY + L.statSize + 44}" font-size="${L.labelSize}" font-weight="500" text-anchor="middle" fill="${c.muted}">${label}</text>`;
  parts.push(
    stat(L.pad + half / 2, input.consistency, 'Constância'),
    stat(L.pad + half * 1.5, input.streak, 'Sequência'),
  );

  // Rodapé: @ (opcional) e a marca discreta.
  if (input.handle) {
    parts.push(
      `<text x="${L.pad}" y="${L.footerY}" font-size="${L.footerSize}" font-weight="500" fill="${c.muted}">${escapeXml(input.handle)}</text>`,
    );
  }
  parts.push(
    `<text x="${L.width - L.pad}" y="${L.footerY}" font-size="${L.footerSize}" font-weight="700" text-anchor="end" fill="${c.muted}">Daily</text>`,
    '</svg>',
  );
  return parts.join('');
}
