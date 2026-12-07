import { expect, test, type Page } from '@playwright/test';
import { seedSnapshot } from './helpers';

/** Terça, 10/11/2026, 10h30. */
const NOW = new Date('2026-11-10T10:30:00');

const base = {
  status: 'pendente',
  notes: '',
  subtasks: [],
  createdAt: '2026-11-01T08:00:00',
};
const SUBJECTS = [
  { id: 'calc', name: 'Cálculo', color: 'ciano' },
  { id: 'hist', name: 'História', color: 'violeta' },
];
const EXAM = {
  ...base,
  id: 'p1',
  type: 'prova',
  title: 'Prova de Cálculo',
  start: '2026-11-20T09:00:00',
  end: '2026-11-20T11:00:00',
  subjectId: 'calc',
  subtasks: [
    { id: 'c0', title: 'Limites', done: true, order: 0 },
    { id: 'c1', title: 'Derivadas', done: false, order: 1 },
  ],
};
const LIST = {
  ...base,
  id: 'lista',
  type: 'tarefa',
  title: 'Lista de exercícios',
  start: '2026-11-12T09:00:00',
  end: '2026-11-12T10:00:00',
  subjectId: 'calc',
};
const REVIEW = {
  ...base,
  id: 'revisao',
  type: 'tarefa',
  title: 'Revisão semanal',
  start: '2026-11-11T19:00:00',
  end: '2026-11-11T20:00:00',
  subjectId: 'calc',
  recurrence: { freq: 'semanal', interval: 1, weekdays: [3], end: { kind: 'nunca' } },
};
const ESSAY = {
  ...base,
  id: 'redacao',
  type: 'tarefa',
  title: 'Redação',
  start: '2026-11-13T09:00:00',
  end: '2026-11-13T10:00:00',
  subjectId: 'hist',
};

const stored = (page: Page) =>
  page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('daily:v6')!).data;
    return {
      subjects: data.subjects.map((s: { id: string }) => s.id) as string[],
      events: data.events.map((e: { id: string; subjectId: string | null }) => [
        e.id,
        e.subjectId,
      ]) as [string, string | null][],
    };
  });

test.describe('Exclusão permanente', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { subjects: SUBJECTS, events: [EXAM, LIST, REVIEW, ESSAY] });
  });

  test('prova pela página Provas: diz o que some, desfaz e exclui de vez', async ({ page }) => {
    await page.goto('/provas');
    await page.getByRole('button', { name: 'Excluir permanentemente Prova de Cálculo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a prova “Prova de Cálculo”?' });
    await expect(dialog).toContainText('os seus 2 conteúdos');
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Excluir permanentemente' }).click();
    await expect(page.getByRole('heading', { name: 'Prova de Cálculo' })).toHaveCount(0);

    await page.getByRole('status').getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByRole('heading', { name: 'Prova de Cálculo' })).toBeVisible();

    await page.getByRole('button', { name: 'Excluir permanentemente Prova de Cálculo' }).click();
    await dialog.getByRole('button', { name: 'Excluir permanentemente' }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Prova de Cálculo' })).toHaveCount(0);
    expect((await stored(page)).events.map(([id]) => id)).not.toContain('p1');
  });

  test('matéria, opção padrão: mantém provas e tarefas, só sem a matéria', async ({ page }) => {
    await page.goto('/materias');
    await page.getByRole('button', { name: 'Excluir permanentemente Cálculo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a matéria “Cálculo”?' });
    await expect(dialog).toContainText('1 prova e 2 tarefas');
    await expect(
      dialog.getByRole('radio', {
        name: 'Manter as provas e tarefas, só removê-las desta matéria',
      }),
    ).toBeChecked();
    await dialog.getByRole('button', { name: 'Excluir permanentemente' }).click();
    await expect(page.getByText('Cálculo', { exact: true })).toHaveCount(0);

    await page.reload();
    const after = await stored(page);
    expect(after.subjects).toEqual(['hist']);
    expect(after.events).toEqual([
      ['p1', null],
      ['lista', null],
      ['revisao', null],
      ['redacao', 'hist'],
    ]);
  });

  test('matéria, excluir também: pede confirmação explícita e apaga as séries', async ({
    page,
  }) => {
    await page.goto('/materias');
    await page.getByRole('button', { name: 'Excluir permanentemente Cálculo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a matéria “Cálculo”?' });
    await dialog
      .getByRole('radio', { name: 'Excluir também as 3 provas e tarefas desta matéria' })
      .check();
    const confirm = dialog.getByRole('button', { name: 'Excluir permanentemente' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('checkbox', { name: /Entendo que elas serão apagadas/ }).check();
    await confirm.click();

    await page.reload();
    const after = await stored(page);
    expect(after.subjects).toEqual(['hist']);
    expect(after.events).toEqual([['redacao', 'hist']]);

    await page.goto('/calendario?visao=mes&data=2026-11-10');
    await expect(page.getByText('Revisão semanal')).toHaveCount(0);
    await expect(page.getByText('Redação')).toBeVisible();
  });

  test('matéria sem itens ligados: confirma e exclui', async ({ page }) => {
    await page.goto('/materias');
    await page.getByRole('button', { name: 'Excluir permanentemente História' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a matéria “História”?' });
    await expect(dialog).toContainText('1 tarefa');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByText('História', { exact: true })).toBeVisible();
  });
});

test.describe('Exclusão permanente no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('o diálogo da matéria vira folha e as opções têm alvo de toque', async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { subjects: SUBJECTS, events: [EXAM, LIST, REVIEW, ESSAY] });
    await page.goto('/materias');
    await page.getByRole('button', { name: 'Excluir permanentemente Cálculo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir a matéria “Cálculo”?' });
    const option = dialog.locator('label').filter({ hasText: 'Manter as provas' });
    expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await dialog.getByRole('button', { name: 'Excluir permanentemente' }).click();
    await expect(page.getByRole('status')).toContainText('Matéria “Cálculo” excluída');
  });
});
