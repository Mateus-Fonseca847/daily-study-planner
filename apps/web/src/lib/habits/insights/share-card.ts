import { parseDayKey, shiftDay } from '../../dates';

/**
 * Imagem do mês para compartilhar, montada como SVG — a fonte da verdade; a conversão para PNG
 * acontece no aparelho. Dois formatos, ambos para pôr por cima de um story:
 * - `adesivo`: quadrado pequeno (cartão de cantos redondos) só com ícone, nome, mês e calendário;
 * - `transparente`: fundo transparente com o mesmo conteúdo e, abaixo, constância e sequência.
 * Puro: cores (já resolvidas dos tokens), textos, a marcação do ícone e a fonte chegam prontos.
 */

export type ShareFormat = 'adesivo' | 'transparente';

export const SHARE_FORMATS: Record<ShareFormat, { width: number; height: number; label: string }> =
  {
    adesivo: { width: 640, height: 640, label: 'Adesivo' },
    transparente: { width: 1080, height: 1332, label: 'Fundo transparente' },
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
  /** “87%” (só no formato transparente). */
  consistency: string;
  /** “12 dias” (só no formato transparente). */
  streak: string;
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
  /** Topo do cabeçalho (ícone + nome + mês). */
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
  /** Topo das estatísticas; `null` no adesivo (sem estatísticas). */
  statsY: number | null;
  statSize: number;
  /** Cantos do cartão do adesivo; 0 = sem cartão (transparente). */
  cardRadius: number;
}

/** Medidas da imagem. A grade sempre reserva 6 semanas, para todo mês caber igual. */
export function shareLayout(format: ShareFormat): ShareLayout {
  const { width, height } = SHARE_FORMATS[format];
  const sticker = format === 'adesivo';
  const pad = sticker ? 40 : 72;
  const iconSize = sticker ? 72 : 120;
  const nameSize = sticker ? 40 : 64;
  const monthSize = sticker ? 26 : 40;
  const labelSize = sticker ? 22 : 32;
  const statSize = 64;
  const gap = sticker ? 8 : 16;
  const headerGap = sticker ? 28 : 48;
  const labelsH = labelSize + (sticker ? 12 : 20);
  const statsH = sticker ? 0 : 48 + statSize + 56;
  const byWidth = (width - 2 * pad - 6 * gap) / 7;
  const roomH = height - 2 * pad - iconSize - headerGap - labelsH - statsH;
  const byHeight = (roomH - 5 * gap) / 6;
  const cell = Math.floor(Math.min(byWidth, byHeight));
  const gridW = 7 * cell + 6 * gap;
  const gridX = Math.round((width - gridW) / 2);
  const headerY = pad;
  const gridY = headerY + iconSize + headerGap + labelsH;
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
    statsY: sticker ? null : gridY + 6 * cell + 5 * gap + 48,
    statSize,
    cardRadius: sticker ? 48 : 0,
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
  );
  // Adesivo: cartão de cantos redondos (fora dele, transparente). Transparente: sem fundo.
  if (L.cardRadius > 0) {
    parts.push(
      `<rect data-card="" x="1" y="1" width="${L.width - 2}" height="${L.height - 2}" rx="${L.cardRadius}" fill="${c.bg}" stroke="${c.line}" stroke-width="2"/>`,
    );
  }

  // Cabeçalho: ícone num círculo na cor do hábito, nome e mês.
  const r = L.iconSize / 2;
  const cx = L.gridX + r;
  const cy = L.headerY + r;
  const scale = (L.iconSize * 0.5) / 24;
  parts.push(
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c.habit}"/>`,
    `<g transform="translate(${cx - 12 * scale} ${cy - 12 * scale}) scale(${scale})" fill="none" stroke="${c.onHabit}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${input.iconMarkup}</g>`,
  );
  const textX = L.gridX + L.iconSize + Math.round(L.iconSize * 0.3);
  const name = fitName(input.habitName, L.nameSize, L.width - textX - L.gridX);
  parts.push(
    `<text x="${textX}" y="${cy - 6}" font-size="${L.nameSize}" font-weight="700" fill="${c.fg}">${escapeXml(name)}</text>`,
    `<text x="${textX}" y="${cy + L.monthSize + 6}" font-size="${L.monthSize}" font-weight="500" fill="${c.muted}">${escapeXml(input.monthLabel)}</text>`,
  );

  // Iniciais dos dias.
  SHARE_WEEKDAYS.forEach((label, i) => {
    const x = L.gridX + i * (L.cell + L.gap) + L.cell / 2;
    parts.push(
      `<text x="${x}" y="${L.gridY - Math.round(L.labelSize * 0.6)}" font-size="${L.labelSize}" font-weight="600" text-anchor="middle" fill="${c.muted}">${label}</text>`,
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

  // Constância e sequência (só no transparente).
  if (L.statsY !== null) {
    const statsY = L.statsY;
    const half = (L.width - 2 * L.gridX) / 2;
    const stat = (x: number, value: string, label: string) =>
      `<text x="${x}" y="${statsY + L.statSize}" font-size="${L.statSize}" font-weight="700" text-anchor="middle" fill="${c.fg}">${escapeXml(value)}</text>` +
      `<text x="${x}" y="${statsY + L.statSize + 48}" font-size="${L.labelSize}" font-weight="500" text-anchor="middle" fill="${c.muted}">${label}</text>`;
    parts.push(
      `<g data-stats="">`,
      stat(L.gridX + half / 2, input.consistency, 'Constância'),
      stat(L.gridX + half * 1.5, input.streak, 'Sequência'),
      '</g>',
    );
  }
  parts.push('</svg>');
  return parts.join('');
}
