/**
 * Engole o clique que o navegador dispara logo depois de um gesto (arrastar um chip, deslizar com o
 * mouse): ele não abre o painel nem cria evento. Se o clique não vier, o próximo toque libera.
 */
export function swallowNextClick(): void {
  const stop = () => {
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', stop, true);
  };
  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  window.addEventListener('click', swallow, true);
  window.addEventListener('pointerdown', stop, true);
  window.setTimeout(stop, 400);
}
