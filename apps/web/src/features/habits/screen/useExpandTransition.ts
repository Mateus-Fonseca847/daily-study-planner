import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import {
  expandKeyframes,
  motionKind,
  parseDuration,
  reverseDuration,
  type MotionKind,
  type Rect,
} from '../../../lib/motion/expand';

interface Refs {
  panel: RefObject<HTMLElement | null>;
  content: RefObject<HTMLElement | null>;
  scrim: RefObject<HTMLElement | null>;
}

interface Timing {
  open: number;
  close: number;
  fade: number;
  ease: string;
  contentAt: number;
}

/** Durações e curva dos tokens de movimento (lidos uma vez, ao abrir). */
function readTiming(): Timing {
  const style = getComputedStyle(document.documentElement);
  const get = (name: string) => style.getPropertyValue(name);
  const at = Number.parseFloat(get('--ds-expand-content-at'));
  return {
    open: parseDuration(get('--ds-expand-duration'), 320),
    close: parseDuration(get('--ds-collapse-duration'), 260),
    fade: parseDuration(get('--ds-fade-duration'), 120),
    ease: get('--ds-expand-ease').trim() || 'ease-out',
    contentAt: Number.isFinite(at) ? Math.min(0.9, Math.max(0, at)) : 0.5,
  };
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
};

const radiusOf = (el: Element): number =>
  Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;

/** O cartão inteiro de onde a tela sai (o botão tocado fica dentro dele). */
const originCard = (origin: HTMLElement | null): HTMLElement | null =>
  origin?.isConnected ? (origin.closest<HTMLElement>('[data-expand-origin]') ?? origin) : null;

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * Abre a tela saindo do cartão de origem e, ao fechar, recolhe até ele (FLIP com a Web Animations
 * API: só `transform`, `border-radius` e `opacity`). Fechar no meio da abertura volta do ponto em
 * que está; sem o cartão visível, ou com movimento reduzido, é só um fade curto. Redimensionar a
 * janela durante a animação a conclui na hora (o destino mudou).
 */
export function useExpandTransition(
  origin: HTMLElement | null,
  { panel, content, scrim }: Refs,
  reducedMotion: boolean,
) {
  const running = useRef<Animation[]>([]);
  const opening = useRef<{ kind: MotionKind; timing: Timing } | null>(null);
  const closing = useRef(false);
  const hidden = useRef<HTMLElement | null>(null);

  const showOrigin = useCallback(() => {
    if (hidden.current) hidden.current.style.visibility = '';
    hidden.current = null;
  }, []);

  useLayoutEffect(() => {
    const panelEl = panel.current;
    const contentEl = content.current;
    const scrimEl = scrim.current;
    if (!panelEl || !contentEl || !scrimEl || typeof panelEl.animate !== 'function') return;
    const timing = readTiming();
    const card = originCard(origin);
    const from = card ? rectOf(card) : null;
    const kind = motionKind({ reducedMotion, origin: from, viewport: viewport() });
    opening.current = { kind, timing };

    if (kind === 'expand' && card && from) {
      const frames = expandKeyframes(from, rectOf(panelEl), radiusOf(card), radiusOf(panelEl));
      const options = { duration: timing.open, easing: timing.ease };
      running.current = [
        panelEl.animate(frames, options),
        contentEl.animate(
          [{ opacity: 0 }, { opacity: 0, offset: timing.contentAt }, { opacity: 1 }],
          { duration: timing.open },
        ),
        scrimEl.animate([{ opacity: 0 }, { opacity: 1 }], options),
      ];
      card.style.visibility = 'hidden';
      hidden.current = card;
    } else {
      const options = { duration: timing.fade, easing: 'ease-out' };
      running.current = [
        panelEl.animate([{ opacity: 0 }, { opacity: 1 }], options),
        scrimEl.animate([{ opacity: 0 }, { opacity: 1 }], options),
      ];
    }
    return () => {
      running.current.forEach((a) => a.cancel());
      showOrigin();
    };
  }, [origin, panel, content, scrim, reducedMotion, showOrigin]);

  useEffect(() => {
    const finishNow = () => running.current.forEach((a) => a.playState === 'running' && a.finish());
    window.addEventListener('resize', finishNow);
    return () => window.removeEventListener('resize', finishNow);
  }, []);

  /** Recolhe (ou some) e só então chama `done`. Chamadas repetidas são ignoradas. */
  const close = (done: () => void) => {
    if (closing.current) return;
    closing.current = true;
    const panelEl = panel.current;
    const contentEl = content.current;
    const scrimEl = scrim.current;
    const state = opening.current;
    if (!panelEl || !contentEl || !scrimEl || !state || typeof panelEl.animate !== 'function') {
      showOrigin();
      done();
      return;
    }
    const { timing } = state;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      showOrigin();
      done();
    };

    const active = running.current.filter((a) => a.playState === 'running');
    if (state.kind === 'expand' && active.length > 0) {
      // Ainda abrindo: volta do ponto atual, no ritmo de fechar.
      const first = active[0]!;
      const progress = Number(first.currentTime ?? 0) / timing.open;
      active.forEach((a) => {
        a.reverse();
        a.updatePlaybackRate(-(timing.open / timing.close));
      });
      first.finished.then(finish, finish);
      window.setTimeout(finish, reverseDuration(progress, timing.close) + timing.fade);
      return;
    }
    running.current.forEach((a) => a.cancel());

    const card = originCard(hidden.current ?? origin);
    const target = card ? rectOf(card) : null;
    const kind = motionKind({ reducedMotion, origin: target, viewport: viewport() });
    if (kind === 'expand' && card && target) {
      const [start, end] = expandKeyframes(
        target,
        rectOf(panelEl),
        radiusOf(card),
        radiusOf(panelEl),
      );
      const options = { duration: timing.close, easing: timing.ease, fill: 'forwards' as const };
      const cut = 1 - timing.contentAt;
      running.current = [
        panelEl.animate([end, start], options),
        contentEl.animate([{ opacity: 1 }, { opacity: 0, offset: cut }, { opacity: 0 }], options),
        scrimEl.animate([{ opacity: 1 }, { opacity: 0 }], options),
      ];
    } else {
      showOrigin();
      const options = { duration: timing.fade, easing: 'ease-in', fill: 'forwards' as const };
      running.current = [
        panelEl.animate([{ opacity: 1 }, { opacity: 0 }], options),
        scrimEl.animate([{ opacity: 1 }, { opacity: 0 }], options),
      ];
    }
    running.current[0]!.finished.then(finish, finish);
    window.setTimeout(finish, (kind === 'expand' ? timing.close : timing.fade) + timing.fade);
  };

  return { close };
}
