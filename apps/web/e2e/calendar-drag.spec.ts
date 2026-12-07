import { expect, test, type Locator, type Page } from '@playwright/test';
import { seedSnapshot } from './helpers';

/** Terça, 10/11/2026, 10h30. */
const NOW = new Date('2026-11-10T10:30:00');

const task = (id: string, title: string, start: string, end = start) => ({
  id,
  type: 'tarefa',
  title,
  start,
  end,
  subjectId: null,
  status: 'pendente',
  notes: '',
  subtasks: [],
  createdAt: '2026-11-01T08:00:00',
});

/** Treino toda segunda e quarta às 19h, desde quarta 11/11. */
const TRAINING = {
  ...task('treino', 'Treino', '2026-11-11T19:00:00', '2026-11-11T20:00:00'),
  recurrence: { freq: 'semanal', interval: 1, weekdays: [1, 3], end: { kind: 'nunca' } },
};

const READ = task('ler', 'Ler capítulo', '2026-11-12T09:00:00', '2026-11-12T10:00:00');

const chip = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^Tarefa: ${title},`) }).first();
const cell = (page: Page, date: string) =>
  page.locator(`[role="gridcell"][data-drop-date="${date}"]`);

/** Arrasta com o mouse em passos (o arraste começa depois de 5 px), sem soltar. */
async function dragTo(page: Page, from: Locator, to: { x: number; y: number }) {
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 4, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
}
const centerOf = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.75 };
};

test.describe('Arrastar no calendário', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [READ, TRAINING] });
  });

  test('Mês: arrastar muda o dia e mantém o horário; Desfazer volta; recarregar mantém', async ({
    page,
  }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    await dragTo(page, chip(page, 'Ler capítulo'), await centerOf(cell(page, '2026-11-20')));
    await expect(cell(page, '2026-11-20')).toHaveClass(/drop-target/);
    await page.mouse.up();
    const toast = page.getByRole('status');
    await expect(toast).toContainText('Tarefa movida para 20 de novembro');
    await expect(cell(page, '2026-11-20').getByText('Ler capítulo')).toBeVisible();
    await expect(cell(page, '2026-11-20').getByText('09:00 – 10:00')).toBeVisible();
    // O clique depois de soltar não abre o painel.
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await toast.getByRole('button', { name: 'Desfazer' }).click();
    await expect(cell(page, '2026-11-12').getByText('Ler capítulo')).toBeVisible();

    await dragTo(page, chip(page, 'Ler capítulo'), await centerOf(cell(page, '2026-11-25')));
    await page.mouse.up();
    await page.reload();
    await expect(cell(page, '2026-11-25').getByText('Ler capítulo')).toBeVisible();
  });

  test('Esc cancela e soltar fora do calendário cancela', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    await dragTo(page, chip(page, 'Ler capítulo'), await centerOf(cell(page, '2026-11-20')));
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(cell(page, '2026-11-12').getByText('Ler capítulo')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const topbar = await centerOf(page.getByRole('button', { name: 'Nova tarefa' }));
    await dragTo(page, chip(page, 'Ler capítulo'), topbar);
    await page.mouse.up();
    await expect(cell(page, '2026-11-12').getByText('Ler capítulo')).toBeVisible();
    await expect(page.getByRole('status')).not.toContainText('movida');
  });

  test('Semana: soltar na grade muda o dia e a hora (encaixe de 15 min)', async ({ page }) => {
    await page.goto('/calendario?visao=semana&data=2026-11-10');
    const column = page.getByRole('gridcell', { name: '2026-11-13' });
    const box = (await column.boundingBox())!;
    // Grade de 06h a 24h: 13h15 fica em (7h15 / 18h) da altura; o topo do bloco é que conta.
    const block = chip(page, 'Ler capítulo');
    const blockBox = (await block.boundingBox())!;
    const grab = blockBox.height / 2;
    const y = box.y + (box.height * (7.25 * 60)) / (18 * 60) + grab;
    await dragTo(page, block, { x: box.x + box.width / 2, y });
    await expect(column.locator('[data-drop-preview]')).toHaveText('13:15');
    await page.mouse.up();
    await expect(page.getByRole('status')).toContainText(
      'Tarefa movida para 13 de novembro, 13:15',
    );
  });

  test('passar o chip pela borda troca de período', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    const grid = (await page.getByRole('grid', { name: 'Calendário mensal' }).boundingBox())!;
    await dragTo(page, chip(page, 'Ler capítulo'), {
      x: grid.x + grid.width - 4,
      y: grid.y + grid.height / 2,
    });
    await page.clock.runFor(800);
    await expect(page).toHaveURL(/data=2026-12-10/);
    await page.mouse.move(
      ...(Object.values(await centerOf(cell(page, '2026-12-16'))) as [number, number]),
      {
        steps: 6,
      },
    );
    await page.mouse.up();
    await expect(page.getByRole('status')).toContainText('Tarefa movida para 16 de dezembro');
  });

  for (const [scope, expected] of [
    ['Somente esta', { moved: ['2026-11-19'], kept: ['2026-11-18', '2026-11-23'] }],
    ['Esta e as próximas', { moved: ['2026-11-19', '2026-11-24'], kept: ['2026-11-11'] }],
    ['Todas', { moved: ['2026-11-12', '2026-11-19'], kept: [] }],
  ] as const) {
    test(`ocorrência recorrente pergunta o escopo: ${scope}`, async ({ page }) => {
      await page.goto('/calendario?visao=mes&data=2026-11-10');
      const from = cell(page, '2026-11-16').getByRole('button', { name: /^Tarefa: Treino,/ });
      await dragTo(page, from, await centerOf(cell(page, '2026-11-17')));
      await page.mouse.up();
      const dialog = page.getByRole('dialog', { name: 'Mover…' });
      await expect(dialog.getByRole('radio', { name: /Somente esta/ })).toBeFocused();
      await dialog.getByRole('radio', { name: new RegExp(scope) }).check();
      await dialog.getByRole('button', { name: 'Mover' }).click();
      await expect(page.getByRole('status')).toContainText('Tarefa movida para 17 de novembro');
      await expect(cell(page, '2026-11-17').getByText('Treino')).toBeVisible();
      await expect(cell(page, '2026-11-16').getByText('Treino')).toHaveCount(0);
      for (const day of expected.moved) {
        // seg/qua deslocadas um dia → ter/qui (somente esta: só o 17).
        if (scope === 'Somente esta') continue;
        await expect(cell(page, day).getByText('Treino')).toBeVisible();
      }
      for (const day of expected.kept) {
        await expect(cell(page, day).getByText('Treino')).toBeVisible();
      }
    });
  }

  test('“Mover para…” pelo teclado, a partir do painel', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    await chip(page, 'Ler capítulo').click();
    const panel = page.getByRole('dialog', { name: 'Ler capítulo' });
    await panel.getByRole('button', { name: 'Ações de Ler capítulo' }).press('Enter');
    await page.getByRole('menuitem', { name: 'Mover para…' }).press('Enter');
    const dialog = page.getByRole('dialog', { name: /^Mover “Ler capítulo” para/ });
    await expect(dialog.getByLabel('Data')).toBeFocused();
    await dialog.getByLabel('Data').fill('2026-12-12');
    await page.keyboard.press('Tab');
    await dialog.getByLabel('Hora').fill('14:00');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText(
      'Tarefa movida para 12 de dezembro, 14:00',
    );
  });
});

test.describe('Arrastar por toque', () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });

  test('pressionar e segurar inicia o arrastar; toque simples rola', async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [READ] });
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    const from = await centerOf(chip(page, 'Ler capítulo'));
    const to = await centerOf(cell(page, '2026-11-19'));
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
    await touch('touchStart', from.x, from.y);
    await page.clock.runFor(400);
    for (let i = 1; i <= 8; i += 1) {
      await touch(
        'touchMove',
        from.x + ((to.x - from.x) * i) / 8,
        from.y + ((to.y - from.y) * i) / 8,
      );
    }
    await expect(cell(page, '2026-11-19')).toHaveClass(/drop-target/);
    await touch('touchEnd', to.x, to.y);
    await expect(page.getByRole('status')).toContainText('Tarefa movida para 19 de novembro');
  });
});
