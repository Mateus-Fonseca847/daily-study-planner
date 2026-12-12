import { describe, expect, it } from 'vitest';
import { MENU_ITEMS, SETTINGS_ITEMS } from '../../components/layout/nav';
import { CALENDAR_PATH, LEGACY_REDIRECTS } from './legacy';

describe('rotas antigas', () => {
  it('/provas e /materias levam ao Calendário', () => {
    expect(LEGACY_REDIRECTS['/provas']).toBe(CALENDAR_PATH);
    expect(LEGACY_REDIRECTS['/materias']).toBe(CALENDAR_PATH);
  });

  it('nenhuma rota aposentada continua na navegação', () => {
    const nav = [...MENU_ITEMS, ...SETTINGS_ITEMS].map((item) => item.to);
    for (const path of Object.keys(LEGACY_REDIRECTS)) expect(nav).not.toContain(path);
  });
});
