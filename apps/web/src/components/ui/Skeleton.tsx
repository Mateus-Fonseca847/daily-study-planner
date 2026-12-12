import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { useDelayedReveal } from '../../lib/motion/delay';

type Shape = 'block' | 'line' | 'circle';

const SHAPE_CLASS: Record<Shape, string> = {
  block: 'rounded-md',
  line: 'h-3 rounded-full',
  circle: 'rounded-full',
};

/**
 * Peça de carregamento (bloco, linha de texto ou círculo). Decorativa: quem anuncia a espera é o
 * `LoadingRegion`. O tamanho vem de `className`, igual ao do conteúdo final (sem salto de layout).
 */
export function Skeleton({ shape = 'block', className }: { shape?: Shape; className?: string }) {
  return <span aria-hidden className={cn('skeleton block', SHAPE_CLASS[shape], className)} />;
}

interface LoadingRegionProps {
  /** Texto oculto lido pelo leitor de tela (“Carregando amigos…”). */
  label?: string;
  className?: string;
  /** O esqueleto, no formato do conteúdo final. */
  children: ReactNode;
}

/**
 * Região em espera: `aria-busy`, texto oculto “Carregando…” e o esqueleto. Nos primeiros 150 ms o
 * esqueleto já ocupa o lugar, mas invisível: carregamentos rápidos não piscam nem mexem o layout.
 */
export function LoadingRegion({ label = 'Carregando…', className, children }: LoadingRegionProps) {
  const visible = useDelayedReveal();
  return (
    <div role="status" aria-busy="true" data-skeleton className={className}>
      <span className="sr-only">{label}</span>
      <div className={cn('contents', !visible && '[&>*]:invisible')}>{children}</div>
    </div>
  );
}

/** Lista em espera (amigos, notificações, convites): linhas com avatar e duas linhas de texto. */
export function SkeletonRows({ rows = 3, label }: { rows?: number; label?: string }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex min-h-touch items-center gap-3 rounded-md px-2">
          <Skeleton shape="circle" className="size-avatar-md shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton shape="line" className="w-1/2" />
            <Skeleton shape="line" className="w-1/3" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}
