/**
 * Carga das notificações push (o que a Edge Function `send-due-reminders` envia) e o destino do
 * clique. Puro e sem DOM: roda no service worker e nos testes. Tudo que vem da rede é validado:
 * texto com tamanho máximo e destino só interno (rota conhecida, parâmetros conhecidos).
 */

export const PUSH_PAYLOAD_VERSION = 1;
export const PUSH_TITLE_MAX = 80;
export const PUSH_BODY_MAX = 200;
export const PUSH_TAG_MAX = 200;
/** Ícone das notificações (do pré-cache). */
export const PUSH_ICON = '/icons/daily-192.png';
/** Para onde o clique leva quando o destino não é válido. */
export const DEFAULT_TARGET = '/calendario';

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  /** Destino interno já validado (caminho + busca). */
  url: string;
}

/** Notificação genérica: carga ilegível ainda mostra algo (o navegador exige uma notificação). */
export const FALLBACK_PAYLOAD: PushPayload = {
  title: 'Daily',
  body: 'Você tem um lembrete.',
  tag: 'daily',
  url: DEFAULT_TARGET,
};

/** Rotas que uma notificação pode abrir, e os parâmetros aceitos em cada uma. */
const TARGETS: Readonly<Record<string, Readonly<Record<string, RegExp>>>> = {
  '/calendario': {
    visao: /^(dia|semana|mes|ano)$/,
    data: /^\d{4}-\d{2}-\d{2}$/,
  },
  '/tarefas': {},
  '/habitos': {},
  '/preferencias': { secao: /^notificacoes$/ },
};

/**
 * Destino seguro: só caminhos internos (`/…`, nunca `//host` nem outro protocolo), numa rota
 * conhecida e com parâmetros conhecidos e bem formados. Qualquer outra coisa → `/calendario`.
 */
export function safeTarget(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return DEFAULT_TARGET;
  }
  if (value.length > 300 || /[\\\s]/.test(value)) return DEFAULT_TARGET;
  let url: URL;
  try {
    url = new URL(value, 'https://daily.invalid');
  } catch {
    return DEFAULT_TARGET;
  }
  if (url.origin !== 'https://daily.invalid' || url.hash) return DEFAULT_TARGET;
  const allowed = TARGETS[url.pathname];
  if (!allowed) return DEFAULT_TARGET;
  const params = new URLSearchParams();
  for (const [key, val] of url.searchParams) {
    const pattern = allowed[key];
    if (!pattern || !pattern.test(val) || params.has(key)) return DEFAULT_TARGET;
    params.set(key, val);
  }
  const search = params.toString();
  return search ? `${url.pathname}?${search}` : url.pathname;
}

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  // Caracteres de controle viram espaço (sem regex de controle, que o lint recusa).
  const clean = Array.from(value, (c) => (c.charCodeAt(0) < 32 || c === '\u007f' ? ' ' : c))
    .join('')
    .trim();
  return clean ? clean.slice(0, max) : null;
};

/** Valida a carga recebida (`event.data.json()`). Inválida → `null`. */
export function parsePushPayload(raw: unknown): PushPayload | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== PUSH_PAYLOAD_VERSION) return null;
  const title = text(r.titulo, PUSH_TITLE_MAX);
  const body = text(r.corpo, PUSH_BODY_MAX);
  const tag = text(r.tag, PUSH_TAG_MAX);
  if (!title || !body || !tag) return null;
  return { title, body, tag, url: safeTarget(r.url) };
}

/** Título e opções de `showNotification`. */
export function toNotification(payload: PushPayload): {
  title: string;
  options: NotificationOptions;
} {
  return {
    title: payload.title,
    options: {
      body: payload.body,
      tag: payload.tag,
      icon: PUSH_ICON,
      badge: PUSH_ICON,
      lang: 'pt-BR',
      data: { url: payload.url },
    },
  };
}

/** Mensagem do service worker para a aba aberta: navegar sem recarregar. */
export const OPEN_MESSAGE = 'daily:abrir';
