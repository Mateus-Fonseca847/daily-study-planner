import { useEffect } from 'react';

/** Enquanto a tela está aberta, o app ao fundo (`#root`) fica inerte: sem foco, clique ou leitura. */
export function usePageInert(): void {
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    const before = root.inert;
    root.inert = true;
    return () => {
      root.inert = before;
    };
  }, []);
}
