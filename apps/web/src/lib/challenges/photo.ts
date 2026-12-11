import { CHALLENGE_LIMITS } from '@daily/shared';
import { encodeUnderLimit, imageError, inspectImage } from '../social/image';

/**
 * Fotos dos registros e capas: o mesmo pipeline da foto de perfil (Prompt 15) — validação pelos
 * bytes, decodificação, recorte, redimensionamento e recodificação em WebP (o canvas não leva o
 * EXIF) —, mas com até 1080 px no maior lado e 400 KB.
 */

/** Proporções aceitas (largura ÷ altura): de 4:5 (retrato) a 1,91:1 (paisagem). */
export const PHOTO_MIN_RATIO = 4 / 5;
export const PHOTO_MAX_RATIO = 1.91;

/** Recorte central dentro das proporções e o tamanho final (maior lado ≤ 1080). */
export function photoRect(
  width: number,
  height: number,
  maxSide: number = CHALLENGE_LIMITS.photoSide,
) {
  const ratio = Math.min(PHOTO_MAX_RATIO, Math.max(PHOTO_MIN_RATIO, width / height));
  const sw = Math.min(width, height * ratio);
  const sh = Math.min(height, width / ratio);
  const sx = (width - sw) / 2;
  const sy = (height - sh) / 2;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  return {
    sx,
    sy,
    sw,
    sh,
    width: Math.max(1, Math.round(sw * scale)),
    height: Math.max(1, Math.round(sh * scale)),
  };
}

/** Valida, recorta e gera o WebP final (só no navegador). */
export async function renderChallengePhoto(file: Blob): Promise<Blob> {
  await inspectImage(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw imageError('corrompida');
  }
  try {
    const r = photoRect(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = r.width;
    canvas.height = r.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw imageError('navegador');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, r.sx, r.sy, r.sw, r.sh, 0, 0, r.width, r.height);
    return await encodeUnderLimit(
      (quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality)),
      CHALLENGE_LIMITS.photoBytes,
    );
  } finally {
    bitmap.close();
  }
}
