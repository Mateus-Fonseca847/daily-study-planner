import { useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/cn';
import { useBackToClose } from '../../../lib/responsive/use-back-close';
import { usePhone, useReducedMotion } from '../../../lib/responsive/use-media';
import { useFocusScope } from '../../../lib/use-focus-scope';
import { useExpandTransition } from './useExpandTransition';
import { usePageInert } from './usePageInert';

export interface ExpandingSheetState {
  phone: boolean;
  panelRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  scrimRef: RefObject<HTMLDivElement | null>;
  /** Fecha recolhendo até o cartão (no celular, desempilha a entrada do “voltar”). */
  requestClose: () => void;
}

interface Options {
  /** Elemento tocado para abrir (o cartão de onde sai e para onde o foco volta). */
  origin: HTMLElement | undefined;
  /** Chamado depois de recolher. */
  onClose: () => void;
  /** Esc (e quem chamar): pode perguntar antes de fechar. Padrão: fecha. */
  onDismiss?: () => void;
}

/**
 * Comportamento das telas que saem de um cartão (tela do hábito, estatísticas): transição de
 * expandir/recolher, “voltar” do celular, página ao fundo inerte e foco preso que volta à origem.
 */
export function useExpandingSheet({ origin, onClose, onDismiss }: Options): ExpandingSheetState {
  const phone = usePhone();
  const reducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => ({ panel: panelRef, content: contentRef, scrim: scrimRef }), []);
  const { close } = useExpandTransition(origin ?? null, refs, reducedMotion);
  const requestClose = useBackToClose(phone, () => close(onClose));
  usePageInert();
  useFocusScope(panelRef, { onEscape: onDismiss ?? requestClose, restoreTo: origin ?? null });
  return { phone, panelRef, contentRef, scrimRef, requestClose };
}

interface ExpandingSheetProps {
  sheet: ExpandingSheetState;
  labelledBy: string;
  testId: string;
  /** Toque no fundo escurecido. */
  onDismiss: () => void;
  children: ReactNode;
  /** Diálogos por cima (confirmações), fora do painel animado. */
  overlays?: ReactNode;
  /** Painel largo (tela do desafio: Ranking e Registros lado a lado). */
  wide?: boolean;
}

/** Moldura: fundo escurecido e o painel (tela cheia no celular; centralizado, até 520 px, no resto). */
export function ExpandingSheet({
  sheet: { phone, panelRef, contentRef, scrimRef },
  labelledBy,
  testId,
  onDismiss,
  children,
  overlays,
  wide = false,
}: ExpandingSheetProps) {
  return createPortal(
    <div className={cn('fixed inset-0 z-50', !phone && 'grid place-items-center p-4')}>
      <div ref={scrimRef} aria-hidden className="absolute inset-0 bg-scrim" onClick={onDismiss} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        data-testid={testId}
        style={{ transformOrigin: '0 0' }}
        className={cn(
          'relative flex flex-col overflow-hidden bg-raised',
          phone
            ? 'readable vv-box fixed pt-safe-top pr-safe-right pb-safe-bottom pl-safe-left'
            : cn(
                'max-h-modal-h w-full rounded-habit-screen border-hair shadow-popover',
                wide ? 'h-modal-h max-w-challenge-screen' : 'max-w-habit-screen',
              ),
        )}
      >
        <div ref={contentRef} className="flex min-h-0 flex-1 flex-col">
          {children}
        </div>
      </div>
      {overlays}
    </div>,
    document.body,
  );
}
