import interWoff2 from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import type { Theme } from '../../../lib/theme/theme';
import type { ShareColors } from '../../../lib/habits/insights/share-card';
import { habitColorClass } from '../habit-icons';

/**
 * Efeitos da imagem para compartilhar (o que não cabe no módulo puro): ler as cores dos tokens no
 * tema escolhido, embutir a fonte do app, converter o SVG em PNG num canvas, baixar e compartilhar.
 * Nada sai do aparelho além do que a pessoa compartilha; a fonte vem do próprio app (sem rede externa).
 */

/**
 * Cores dos tokens no tema pedido. Troca `data-theme` e volta na mesma tarefa: o navegador não
 * pinta no meio, e a transição de cores só existe com a classe `theme-switching`.
 */
export function readShareColors(theme: Theme, color: string): ShareColors {
  const root = document.documentElement;
  const before = root.dataset.theme;
  const probe = document.createElement('span');
  probe.className = habitColorClass(color);
  probe.hidden = true;
  document.body.append(probe);
  try {
    root.dataset.theme = theme;
    const style = getComputedStyle(probe);
    const token = (name: string) => style.getPropertyValue(name).trim();
    return {
      bg: token('--ds-color-bg'),
      surface: token('--ds-color-surface'),
      fg: token('--ds-color-fg'),
      muted: token('--ds-color-fg-muted'),
      habit: token('--habit'),
      onHabit: token('--ds-color-on-habit'),
      cell: token('--ds-color-heat-0'),
      line: token('--ds-color-border-strong'),
    };
  } finally {
    if (before === undefined) delete root.dataset.theme;
    else root.dataset.theme = before;
    probe.remove();
  }
}

let fontPromise: Promise<string | null> | null = null;

/** A fonte Inter do próprio app como `data:` (uma vez por sessão; falha = fonte do sistema). */
export function embeddedFont(): Promise<string | null> {
  fontPromise ??= fetch(interWoff2)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve(String(reader.result).replace(/^data:[^;]*;/, 'data:font/woff2;'));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        }),
    )
    .catch(() => null);
  return fontPromise;
}

export const svgDataUrl = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Converte o SVG em PNG no tamanho real (1080 px de largura). */
export async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(width, height);
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas indisponível');
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Baixa um arquivo (link temporário). */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** O aparelho sabe compartilhar arquivos (folha de compartilhar do sistema)? */
export function canShareFile(file: File): boolean {
  return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true;
}

/** Nome do arquivo: `daily-leitura-2026-11.png`. */
export function shareFileName(habitName: string, month: string, ext: 'png' | 'svg'): string {
  const slug =
    habitName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'habito';
  return `daily-${slug}-${month}.${ext}`;
}
