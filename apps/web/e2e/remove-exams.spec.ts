import { expect, test } from '@playwright/test';
import { seedSnapshot } from './helpers';

/** Prompt 23: Provas e Matérias saíram do app, mas os dados continuam (e as provas no calendário). */
const NOW = new Date('2026-11-10T10:30:00');
const EXAM = {
  id: 'p1',
  type: 'prova',
  title: 'Prova de Cálculo',
  status: 'pendente',
  notes: '',
  start: '2026-11-20T09:00:00',
  end: '2026-11-20T11:00:00',
  subjectId: 'calc',
  createdAt: '2026-11-01T08:00:00',
  subtasks: [{ id: 'c0', title: 'Limites', done: true, order: 0 }],
};

test('rotas antigas levam ao Calendário; a prova existente segue lá, editável e com a matéria guardada', async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  await seedSnapshot(page, {
    subjects: [{ id: 'calc', name: 'Cálculo', color: 'ciano' }],
    events: [EXAM],
  });

  for (const path of ['/provas', '/materias']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/calendario/);
  }
  const nav = page.getByRole('navigation', { name: 'Menus' });
  await expect(nav.getByRole('link', { name: /Tarefas/ })).toBeVisible();
  await expect(nav.getByRole('link', { name: /Provas|Matérias/ })).toHaveCount(0);

  await page.goto('/calendario?visao=mes&data=2026-11-20');
  await page
    .getByRole('button', { name: /Prova de Cálculo/ })
    .first()
    .click();
  const panel = page.getByRole('dialog', { name: 'Prova de Cálculo' });
  await expect(panel.getByRole('radio', { name: 'Prova' })).toBeChecked();
  await expect(panel.getByLabel('Matéria')).toHaveCount(0);
  await expect(panel.getByRole('radiogroup', { name: 'Tipo' }).getByRole('radio')).toHaveCount(3);

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('daily:v8')!));
  expect(stored.data.subjects).toHaveLength(1);
  expect(stored.data.events[0].subjectId).toBe('calc');
});
