/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL do projeto Supabase. Sem ela (e sem a chave), o app roda 100% local. */
  readonly VITE_SUPABASE_URL?: string;
  /** Chave pública (publishable/anon). Segura no navegador: o acesso é limitado por RLS. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /**
   * Chave VAPID PÚBLICA dos lembretes push (docs/push-setup.md). Sem ela, as notificações ficam
   * “ainda não disponíveis” e o resto do app funciona igual. A privada nunca vem para o front.
   */
  readonly VITE_VAPID_PUBLIC_KEY?: string;
}
