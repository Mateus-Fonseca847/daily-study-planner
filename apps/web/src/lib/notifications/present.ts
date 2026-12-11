import { format } from 'date-fns';
import type { InviteSnapshot } from '@daily/shared';
import { dayKey, shiftDay } from '../dates';
import type { InboxItem } from './repository';

/**
 * Como a caixa de entrada mostra cada aviso (texto, grupo por data, resumo do convite). Puro:
 * recebe o relógio.
 */

export type InboxGroup = 'hoje' | 'semana' | 'antes';

export const GROUP_TITLE: Record<InboxGroup, string> = {
  hoje: 'Hoje',
  semana: 'Esta semana',
  antes: 'Antes',
};

/** Hoje; nos 6 dias anteriores; antes disso (pela data local do aparelho). */
export function groupOf(createdAt: string, now: Date): InboxGroup {
  const day = dayKey(new Date(createdAt));
  const today = dayKey(now);
  if (day >= today) return 'hoje';
  if (day >= shiftDay(today, -6)) return 'semana';
  return 'antes';
}

/** Os avisos em grupos, na ordem Hoje, Esta semana, Antes (grupos vazios saem). */
export function groupItems(
  items: readonly InboxItem[],
  now: Date,
): { group: InboxGroup; items: InboxItem[] }[] {
  const order: InboxGroup[] = ['hoje', 'semana', 'antes'];
  return order
    .map((group) => ({ group, items: items.filter((i) => groupOf(i.createdAt, now) === group) }))
    .filter((g) => g.items.length > 0);
}

/** A frase do aviso (sem o @, que vem destacado antes). */
export function itemText(item: InboxItem): string {
  switch (item.type) {
    case 'amizade_pedido':
      return item.request?.pending
        ? 'quer ser seu amigo.'
        : 'pediu para ser seu amigo (pedido já respondido).';
    case 'amizade_aceita':
      return 'aceitou seu pedido de amizade.';
    case 'convite_evento': {
      const title = item.invite?.snapshot.titulo ?? 'um evento';
      if (item.invite?.state === 'aceito') return `convidou você para “${title}”. Você aceitou.`;
      if (item.invite?.state === 'expirado')
        return `convidou você para “${title}”. O convite expirou.`;
      return `convidou você para “${title}”.`;
    }
    case 'convite_aceito':
      return `aceitou seu convite para “${item.invite?.snapshot.titulo ?? 'um evento'}”.`;
  }
}

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;
/** “sáb, 20/12”. */
const shortDay = (date: Date) => `${WEEKDAY[date.getDay()]}, ${format(date, 'dd/MM')}`;

/** “sáb, 20/12 · 14:00 · 1h30” (ou “dia inteiro”). */
export function snapshotWhen(snapshot: InviteSnapshot): string {
  const day = shortDay(new Date(`${snapshot.data}T12:00:00`));
  if (!snapshot.hora) return `${day} · dia inteiro`;
  const parts = [day, snapshot.hora];
  if (snapshot.duracao_min) parts.push(durationText(snapshot.duracao_min));
  return parts.join(' · ');
}

export function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/** Hora curta do aviso: “10:42” hoje, “seg, 08/12” antes. */
export function itemTime(createdAt: string, now: Date): string {
  const date = new Date(createdAt);
  return dayKey(date) === dayKey(now) ? format(date, 'HH:mm') : shortDay(date);
}

/** Link do calendário no dia do evento. */
export const calendarLink = (snapshot: InviteSnapshot): string =>
  `/calendario?visao=dia&data=${snapshot.data}`;
