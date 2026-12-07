/**
 * Transição ao trocar de período por gesto: o conteúdo novo entra deslizando do lado do gesto
 * (próximo = da direita). Com `prefers-reduced-motion`, só um fade curto. Distância e durações vêm
 * dos tokens (`--ds-slide-distance`, `--ds-slide-duration`, `--ds-fade-duration`).
 */
export function playPeriodTransition(el: HTMLElement, direction: 1 | -1): void {
  if (typeof el.animate !== 'function') return;
  const style = getComputedStyle(el);
  const ms = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reduced) {
    el.animate([{ opacity: 0.6 }, { opacity: 1 }], {
      duration: ms('--ds-fade-duration'),
      easing: 'ease-out',
    });
    return;
  }
  const distance = style.getPropertyValue('--ds-slide-distance').trim() || '0px';
  const from = direction === 1 ? distance : `calc(-1 * ${distance})`;
  el.animate(
    [
      { transform: `translateX(${from})`, opacity: 0.4 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
    { duration: ms('--ds-slide-duration'), easing: 'ease-out' },
  );
}
