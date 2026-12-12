import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePhone } from '../../lib/responsive/use-media';
import { useFocusScope } from '../../lib/use-focus-scope';
import { BottomSheet } from './BottomSheet';

interface PopoverProps {
  /** Elemento âncora (ex.: o chip clicado). */
  anchor: HTMLElement;
  onClose: () => void;
  'aria-label': string;
  children: ReactNode;
}

/** Distância mínima entre o popover e as bordas da janela / a âncora (px). */
const GAP = 8;

interface Position {
  top: number;
  left: number;
}

/** Prefere abrir à direita da âncora; se não couber, à esquerda; sempre dentro da janela. */
function computePosition(anchor: DOMRect, panel: DOMRect): Position {
  const { innerWidth, innerHeight } = window;
  let left = anchor.right + GAP;
  if (left + panel.width > innerWidth - GAP) left = anchor.left - GAP - panel.width;
  left = Math.max(GAP, Math.min(left, innerWidth - GAP - panel.width));
  const top = Math.max(GAP, Math.min(anchor.top, innerHeight - GAP - panel.height));
  return { top, left };
}

function FloatingPopover({ anchor, onClose, children, ...rest }: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Position | null>(null);
  // Ref evita reabrir/refocar o popover quando o pai recria `onClose` a cada render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useFocusScope(panelRef, { onEscape: () => onCloseRef.current(), restoreTo: anchor });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const place = () =>
      setPosition(computePosition(anchor.getBoundingClientRect(), panel.getBoundingClientRect()));
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, children]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchor.contains(target)) return;
      // “Desfazer” de um aviso não fecha o painel que o gerou.
      if (target instanceof Element && target.closest('.toast-region')) return;
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [anchor]);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={rest['aria-label']}
      style={{ top: position?.top ?? 0, left: position?.left ?? 0 }}
      className={`scroll-body fixed z-50 max-h-modal w-popover overflow-y-auto rounded-xl border-hair bg-raised p-4 shadow-popover ${
        position ? 'fade-in' : 'opacity-0'
      }`}
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * Popover ancorado em tablet e desktop; em celular o mesmo conteúdo vira um sheet na borda
 * inferior (sem âncora, com o botão voltar e o arrasto para fechar).
 */
export function Popover(props: PopoverProps) {
  const phone = usePhone();
  if (phone) {
    return (
      <BottomSheet title={props['aria-label']} onClose={props.onClose} hideTitle>
        {props.children}
      </BottomSheet>
    );
  }
  return <FloatingPopover {...props} />;
}
