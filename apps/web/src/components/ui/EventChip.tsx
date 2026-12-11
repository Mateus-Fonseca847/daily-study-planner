import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import type { EventStatus, EventType } from '@daily/shared';
import { cn } from '../../lib/cn';
import { chipStyle, EVENT_TYPE_META } from '../../lib/event-meta';
import { statusSuffix } from '../../lib/tasks/complete-control';
import { RecurrenceIcon } from './RecurrenceIcon';
import { SharedIcon } from './SharedIcon';

interface EventChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  eventType: EventType;
  title: string;
  /** Intervalo já formatado, ex.: “09:30 – 10:30”. */
  time: string;
  /** Concluído e cancelado ficam esmaecidos, com título riscado. */
  status?: EventStatus;
  selected?: boolean;
  /** Sendo arrastado (o original fica esmaecido enquanto o fantasma anda). */
  dragging?: boolean;
  /** Texto da regra numa ocorrência de série (mostra o ícone de repetição). */
  recurrence?: string | null;
  /** Marca de evento em conjunto (“Aguardando @bia”, “Com @bia”): mostra o ícone de pessoas. */
  shared?: string | null;
  /**
   * Controle irmão do botão principal (o “concluir com um clique”). Fica fora do `<button>` que
   * abre o painel: nunca um botão dentro de outro.
   */
  trailing?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Chip de 3 linhas: tipo (minúsculo, colorido), título e horário. O contêiner tem duas áreas
 * irmãs: o botão principal (abre o painel) e, opcionalmente, o controle de concluir.
 */
export function EventChip({
  eventType,
  title,
  time,
  status,
  selected,
  dragging,
  recurrence,
  shared,
  trailing,
  className,
  ref,
  ...rest
}: EventChipProps) {
  const meta = EVENT_TYPE_META[eventType];
  const Icon = meta.icon;
  const style = chipStyle({ type: eventType, status: status ?? 'pendente' });
  const finished = status === 'concluido' || status === 'cancelado';
  return (
    <div
      data-chip
      className={cn(
        'group/chip no-callout relative flex w-full items-center rounded-sm border-l-stripe transition-[filter] hover:brightness-125 coarse:select-none',
        style.chip,
        finished && 'opacity-done',
        selected && 'brightness-150',
        dragging && 'opacity-dimmed',
        className,
      )}
    >
      <button
        ref={ref}
        type="button"
        aria-label={`${meta.label}: ${title}, ${time}${recurrence ? `, repete: ${recurrence}` : ''}${shared ? `, evento em conjunto: ${shared}` : ''}${statusSuffix(status)}`}
        title={title}
        aria-expanded={selected}
        className="flex min-w-0 flex-1 flex-col self-stretch rounded-sm px-2 py-chip-y text-left"
        {...rest}
      >
        <span className={cn('flex items-center gap-1 text-2xs font-medium lowercase', style.text)}>
          <Icon aria-hidden strokeWidth={1.5} className="size-icon-sm shrink-0" />
          <span className="truncate">{meta.label}</span>
          {recurrence && <RecurrenceIcon label={recurrence} decorative />}
          {shared && <SharedIcon label={shared} decorative />}
        </span>
        <span className={cn('truncate text-sm font-semibold text-fg', finished && 'line-through')}>
          {title}
        </span>
        <span className="truncate text-2xs text-soft">{time}</span>
      </button>
      {trailing}
    </div>
  );
}
