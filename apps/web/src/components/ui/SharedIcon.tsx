import { UsersRound } from 'lucide-react';
import { cn } from '../../lib/cn';

/**
 * Ícone de pessoas de um evento em conjunto. Com `label` (“Aguardando @bia”, “Com @bia”) é uma
 * imagem acessível; dentro de um botão que já descreve o convite, use `decorative`.
 */
export function SharedIcon({
  label,
  decorative = false,
  className,
}: {
  label: string;
  decorative?: boolean;
  className?: string;
}) {
  return (
    <UsersRound
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': `Evento em conjunto: ${label}` })}
      strokeWidth={1.75}
      className={cn('size-icon-sm shrink-0', className)}
    >
      {!decorative && <title>{`Evento em conjunto: ${label}`}</title>}
    </UsersRound>
  );
}
