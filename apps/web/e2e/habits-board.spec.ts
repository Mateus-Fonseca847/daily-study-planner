import { expect, test, type Page } from '@playwright/test';
import { manualHabit, seedSnapshot } from './helpers';

/** Quarta-feira, 11/11/2026. */
const NOW = new Date('2026-11-11T10:30:00');

const habits = (n: number) =>
  Array.from({ length: n }, (_, i) => manualHabit(`h${i + 1}`, `Hábito ${i + 1}`, i));

const summary = (page: Page) => page.getByTestId('board-summary');
const board = (page: Page) => page.getByTestId('habit-board');

test.describe('Hábitos: Painel', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  test('só o Painel: mini calendário em cada cartão; mover pelo menu “…” e recarregar', async ({
    page,
  }) => {
    await seedSnapshot(page, { habits: habits(3) });
    await page.goto('/habitos');
    await expect(board(page)).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Visão' })).toHaveCount(0);
    const cards = page.locator('[data-testid="habit-board"] section[aria-label]');
    await expect(cards).toHaveCount(3);
    for (const name of ['Hábito 1', 'Hábito 2', 'Hábito 3']) {
      await expect(
        page.getByRole('region', { name, exact: true }).getByTestId('mini-heatmap'),
      ).toBeVisible();
    }

    await page.getByRole('button', { name: 'Ações de Hábito 1' }).click();
    await expect(page.getByRole('menuitem', { name: 'Mover para antes' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Mover para depois' }).click();
    const order = () => cards.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    await expect.poll(order).toEqual(['Hábito 2', 'Hábito 1', 'Hábito 3']);
    await page.reload();
    await expect.poll(order).toEqual(['Hábito 2', 'Hábito 1', 'Hábito 3']);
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

  test('desktop: sem rolagem com 8 e 12 hábitos e rolagem com 13; celular: 2 por linha, com o calendário', async ({
    page,
  }) => {
    const scrolls = () =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-page-scroll]')!;
        return el.scrollHeight > el.clientHeight + 1;
      });
    const setHabits = async (n: number) => {
      // Troca só a lista de hábitos do snapshot salvo e recarrega.
      await page.evaluate((list) => {
        const saved = JSON.parse(localStorage.getItem('daily:v6')!);
        saved.data.habits = list;
        localStorage.setItem('daily:v6', JSON.stringify(saved));
      }, habits(n));
      await page.reload();
      await expect(page.getByRole('checkbox', { name: `Hábito ${n}: feito hoje` })).toBeAttached();
    };
    await seedSnapshot(page, { habits: habits(8) });
    await page.goto('/habitos');

    await page.setViewportSize({ width: 1366, height: 768 });
    for (const n of [8, 12, 13]) {
      await setHabits(n);
      await expect(board(page)).toHaveAttribute('data-fits', n <= 12 ? 'true' : 'false');
      expect(await scrolls(), `${n} hábitos em 1366×768`).toBe(n > 12);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await setHabits(12);
    await expect(board(page)).toHaveAttribute('data-columns', '2');
    // O calendário nunca some no celular: com 12 hábitos a página rola.
    await expect(page.getByTestId('mini-heatmap')).toHaveCount(12);
    const boxes = await page
      .locator('[data-testid="habit-board"] section[aria-label]')
      .evaluateAll((els) => els.slice(0, 2).map((el) => el.getBoundingClientRect().top));
    expect(Math.abs(boxes[0]! - boxes[1]!)).toBeLessThanOrEqual(1); // lado a lado
    expect(await scrolls()).toBe(true);
  });
});
