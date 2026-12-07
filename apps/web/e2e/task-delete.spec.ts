import { expect, test } from '@playwright/test';
import { seedSnapshot } from './helpers';

/** Terça, 10/11/2026, 10h30. */
const NOW = new Date('2026-11-10T10:30:00');

const base = {
  type: 'tarefa',
  subjectId: null,
  status: 'pendente',
  notes: '',
  subtasks: [],
  createdAt: '2026-11-01T08:00:00',
};
const READ = {
  ...base,
  id: 'ler',
  title: 'Ler capítulo',
  start: '2026-11-12T09:00:00',
  end: '2026-11-12T10:00:00',
};
const TRAINING = {
  ...base,
  id: 'treino',
  title: 'Treino',
  start: '2026-11-11T19:00:00',
  end: '2026-11-11T20:00:00',
  recurrence: { freq: 'semanal', interval: 1, weekdays: [1, 3], end: { kind: 'nunca' } },
};
const cell = (page: import('@playwright/test').Page, date: string) =>
  page.locator(`[role="gridcell"][data-drop-date="${date}"]`);

test.describe('Lixeira no painel da tarefa', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [READ, TRAINING] });
    await page.goto('/calendario?visao=mes&data=2026-11-10');
  });

  test('botão visível abaixo da Descrição: confirma, exclui e desfaz', async ({ page }) => {
    await cell(page, '2026-11-12')
      .getByRole('button', { name: /^Tarefa: Ler capítulo/ })
      .click();
    const panel = page.getByRole('dialog', { name: 'Ler capítulo' });
    const trash = panel.getByRole('button', { name: 'Excluir tarefa “Ler capítulo”' });
    await expect(trash).toBeVisible();
    // Abaixo da Descrição.
    const notes = (await panel.getByLabel('Descrição').boundingBox())!;
    expect((await trash.boundingBox())!.y).toBeGreaterThan(notes.y + notes.height);
    // Alvo de toque: pelo menos a altura de controle do projeto.
    expect((await trash.boundingBox())!.height).toBeGreaterThanOrEqual(32);

    await trash.click();
    const confirm = page.getByRole('dialog', { name: 'Excluir “Ler capítulo”?' });
    await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await confirm.getByRole('button', { name: 'Cancelar' }).click();
    await expect(panel).toBeVisible();

    await trash.click();
    await page
      .getByRole('dialog', { name: 'Excluir “Ler capítulo”?' })
      .getByRole('button', { name: 'Excluir' })
      .click();
    await expect(cell(page, '2026-11-12').getByText('Ler capítulo')).toHaveCount(0);
    const toast = page.getByRole('status').filter({ hasText: 'excluído' });
    await toast.getByRole('button', { name: 'Desfazer' }).click();
    await expect(cell(page, '2026-11-12').getByText('Ler capítulo')).toBeVisible();
  });

  test('numa série pergunta o escopo (a lixeira e o menu usam o mesmo fluxo)', async ({ page }) => {
    await cell(page, '2026-11-16')
      .getByRole('button', { name: /^Tarefa: Treino/ })
      .click();
    const panel = page.getByRole('dialog', { name: 'Treino' });
    await panel.getByRole('button', { name: 'Ações de Treino' }).click();
    await page.getByRole('menuitem', { name: 'Excluir' }).click();
    await expect(page.getByRole('dialog', { name: 'Excluir…' })).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Excluir…' })
      .getByRole('button', { name: 'Voltar' })
      .click();

    await panel.getByRole('button', { name: 'Excluir tarefa “Treino”' }).click();
    const scope = page.getByRole('dialog', { name: 'Excluir…' });
    await scope.getByRole('radio', { name: /Esta e as próximas/ }).check();
    await scope.getByRole('button', { name: 'Excluir' }).click();
    await expect(cell(page, '2026-11-11').getByText('Treino')).toBeVisible();
    await expect(cell(page, '2026-11-16').getByText('Treino')).toHaveCount(0);
    await expect(cell(page, '2026-11-18').getByText('Treino')).toHaveCount(0);
    await page.getByRole('status').getByRole('button', { name: 'Desfazer' }).click();
    await expect(cell(page, '2026-11-18').getByText('Treino')).toBeVisible();
  });
});

test.describe('Lixeira no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('o painel em tela cheia mostra a lixeira com alvo de 44 px', async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [READ] });
    await page.goto('/calendario?visao=dia&data=2026-11-12');
    await page.getByRole('button', { name: /^Tarefa: Ler capítulo/ }).click();
    const trash = page.getByRole('button', { name: 'Excluir tarefa “Ler capítulo”' });
    await trash.scrollIntoViewIfNeeded();
    expect((await trash.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await trash.click();
    await page
      .getByRole('dialog', { name: 'Excluir “Ler capítulo”?' })
      .getByRole('button', { name: 'Excluir' })
      .click();
    await expect(page.getByRole('status')).toContainText('excluído');
  });
});
