/** Rota de entrada do app (onde caem as rotas aposentadas). */
export const CALENDAR_PATH = '/calendario';

/**
 * Rotas que saíram do app e para onde levam: Blocos (v4) e Provas/Matérias (Prompt 23) vão ao
 * Calendário; Estatísticas virou o Perfil (v4). Links antigos e favoritos continuam funcionando.
 */
export const LEGACY_REDIRECTS: Readonly<Record<string, string>> = {
  '/blocos': CALENDAR_PATH,
  '/provas': CALENDAR_PATH,
  '/materias': CALENDAR_PATH,
  '/estatisticas': '/perfil',
};
