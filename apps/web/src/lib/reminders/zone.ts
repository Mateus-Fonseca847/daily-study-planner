/**
 * Hora local → instante UTC num fuso IANA, sem depender do fuso da máquina (puro e testável).
 * Horário de verão: hora que não existe (o relógio salta) vai para depois do salto (02:30 →
 * 03:30); hora que existe duas vezes (o relógio volta) fica com a primeira.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Diferença (ms) entre a hora local do fuso e o UTC no instante `utcMs`. */
export function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = formatter(timeZone).formatToParts(new Date(utcMs));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - (utcMs - (utcMs % 1000));
}

/** `aaaa-mm-dd` + `HH:mm` no fuso → instante. */
export function localToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y!, m! - 1, d!, h!, mi!);
  const first = zoneOffsetMs(wall, timeZone);
  const guess = wall - first;
  const second = zoneOffsetMs(guess, timeZone);
  if (second === first) return new Date(guess);
  const other = wall - second;
  // Com o outro deslocamento a hora existe: perto de uma transição (fica com ele). Senão, a hora
  // caiu no salto e vai para depois dele.
  return new Date(zoneOffsetMs(other, timeZone) === second ? other : guess);
}

/** Data local (`aaaa-mm-dd`) e hora (`HH:mm`) de um instante no fuso. */
export function utcToLocal(instant: Date, timeZone: string): { date: string; time: string } {
  const local = new Date(instant.getTime() + zoneOffsetMs(instant.getTime(), timeZone));
  const iso = local.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Fuso do aparelho (`America/Sao_Paulo` se o navegador não disser). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
}
