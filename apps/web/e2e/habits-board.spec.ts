import { expect, test, type Page } from '@playwright/test';
import { manualHabit, seedSnapshot } from './helpers';

/** Quarta-feira, 11/11/2026. */
const NOW = new Date('2026-11-11T10:30:00');

// O Painel é o padrão: este arquivo começa sem a escolha “Lista” que os outros testes fixam.
test.use({ storageState: { cookies: [], origins: [] } });

const habits = (n: number) =>
  Array.from({ length: n }, (_, i) => manualHabit(`h${i + 1}`, `Hábito ${i + 1}`, i));

const summary = (page: Page) => page.getByTestId('board-summary');
const board = (page: Page) => page.getByTestId('habit-board');

test.describe('Hábitos: Painel', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  test('Painel é o padrão; alternar para a Lista (lembrada) e voltar', async ({ page }) => {
    await seedSnapshot(page, { habits: habits(2) });
    await page.goto('/habitos');
    const view = page.getByRole('radiogroup', { name: 'Visão' });
    await expect(view.getByRole('radio', { name: 'Painel' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(board(page)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Hábito 1: feito hoje' })).toBeVisible();

    await view.getByRole('radio', { name: 'Lista' }).click();
    await expect(page.getByRole('grid', { name: 'Calendário de Hábito 1' })).toBeVisible();
    await expect(board(page)).toHaveCount(0);

    // Por dispositivo: recarregar mantém a Lista.
    await page.reload();
    await expect(page.getByRole('grid', { name: 'Calendário de Hábito 1' })).toBeVisible();

    await page
      .getByRole('radiogroup', { name: 'Visão' })
      .getByRole('radio', { name: 'Painel' })
      .click();
    await expect(board(page)).toBeVisible();
  });

  test('marcar e desmarcar vários, e marcar “Ontem” (sequência recalculada)', async ({ page }) => {
    await seedSnapshot(page, { habits: habits(3) });
    await page.goto('/habitos');
    await expect(summary(page)).toHaveText('0 de 3 feitos hoje');

    const today = (n: number) => page.getByRole('checkbox', { name: `Hábito ${n}: feito hoje` });
    await today(1).click();
    await today(2).click();
    await today(3).click();
    await expect(today(1)).toHaveAttribute('aria-checked', 'true');
    await expect(summary(page)).toHaveText('Tudo feito hoje!');

    await today(3).click();
    await expect(today(3)).toHaveAttribute('aria-checked', 'false');
    await expect(summary(page)).toHaveText('2 de 3 feitos hoje');
    // Desmarcar não mostra aviso.
    await expect(page.getByRole('button', { name: 'Desfazer' })).toHaveCount(0);

    await page
      .getByRole('radiogroup', { name: 'Dia do painel' })
      .getByRole('radio', { name: 'Ontem', exact: true })
      .click();
    await expect(summary(page)).toHaveText('0 de 3 feitos ontem');
    const yesterday = page.getByRole('checkbox', { name: 'Hábito 1: feito ontem' });
    await yesterday.click();
    await expect(yesterday).toHaveAttribute('aria-checked', 'true');
    await expect(summary(page)).toHaveText('1 de 3 feitos ontem');
    // Ontem + hoje = 2 dias de sequência.
    await expect(
      page.getByRole('region', { name: 'Hábito 1', exact: true }).getByText('Sequência: 2 dias'),
    ).toBeAttached();
  });

  test('água: soma o copo padrão até a meta', async ({ page }) => {
    await seedSnapshot(page, {
      habits: [
        {
          ...manualHabit('agua', 'Água', 0),
          icon: 'droplets',
          type: 'quantidade',
          unit: 'ml',
          source: 'agua',
          rules: [
            {
              since: '2026-11-01',
              repeat: { kind: 'dias-da-semana', days: [0, 1, 2, 3, 4, 5, 6] },
              target: 750,
              time: null,
            },
          ],
        },
      ],
    });
    await page.goto('/habitos');
    const add = page.getByRole('button', { name: /^Somar 250 ml de água hoje/ });
    await expect(add).toContainText('0 de 0,75 L');
    await add.click();
    await expect(add).toContainText('0,25 de 0,75 L');
    await add.click();
    await add.click();
    await expect(add).toContainText('0,75 de 0,75 L');
    await expect(add).toHaveAttribute('data-state', 'feito');
    await expect(summary(page)).toHaveText('Tudo feito hoje!');
  });

  test('sem rolagem com 8 e 12 hábitos; com 13 a página rola', async ({ page }) => {
    const scrolls = () =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-page-scroll]')!;
        return el.scrollHeight > el.clientHeight + 1;
      });
    await seedSnapshot(page, { habits: habits(8) });
    await page.goto('/habitos');
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1366, height: 768 },
    ]) {
      await page.setViewportSize(viewport);
      for (const n of [8, 12, 13]) {
        // Troca só a lista de hábitos do snapshot salvo e recarrega.
        await page.evaluate((list) => {
          const saved = JSON.parse(localStorage.getItem('daily:v6')!);
          saved.data.habits = list;
          localStorage.setItem('daily:v6', JSON.stringify(saved));
        }, habits(n));
        await page.reload();
        await expect(page.getByRole('checkbox', { name: `Hábito ${n}: feito hoje` })).toBeVisible();
        await expect(board(page)).toHaveAttribute('data-fits', n <= 12 ? 'true' : 'false');
        expect(await scrolls(), `${n} hábitos em ${viewport.width}×${viewport.height}`).toBe(
          n > 12,
        );
        if (viewport.width < 768) await expect(board(page)).toHaveAttribute('data-columns', '2');
      }
    }
  });
});
