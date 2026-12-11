import { expect, test, type Locator } from '@playwright/test';
import { seedSnapshot } from './helpers';

const duration = (locator: Locator) =>
  locator.evaluate((el) => getComputedStyle(el).animationDuration);

/** Prompt 23: transições por tokens; com menos movimento, troca de rota e diálogo são instantâneas. */
test('troca de rota e diálogo animam por tokens e ficam instantâneos com reducedMotion', async ({
  page,
}) => {
  await seedSnapshot(page, {});
  await page.goto('/calendario');
  const nav = page.getByRole('navigation', { name: 'Menus' });

  // Movimento normal: fade com deslize curto na rota (180 ms) e fade no diálogo.
  await nav.getByRole('link', { name: /Tarefas/ }).click();
  await expect(page).toHaveURL(/\/tarefas/);
  expect(await duration(page.locator('.route-enter'))).toBe('0.18s');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nav.getByRole('link', { name: /Hábitos/ }).click();
  await expect(page).toHaveURL(/\/habitos/);
  const route = page.locator('.route-enter');
  expect(Number.parseFloat(await duration(route))).toBeLessThan(0.001);
  // Visível em menos de 100 ms (com movimento, o fade leva 180 ms).
  await expect
    .poll(() => route.evaluate((el) => getComputedStyle(el).opacity), {
      timeout: 100,
      intervals: [16],
    })
    .toBe('1');

  await page.getByRole('button', { name: 'Criar', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Tarefa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova tarefa' });
  await expect(dialog).toBeVisible();
  const overlay = page.locator('.fade-in').filter({ has: dialog });
  expect(Number.parseFloat(await duration(overlay))).toBeLessThan(0.001);
  // O foco vai para o diálogo na hora, sem esperar animação.
  await expect(dialog.locator(':focus')).toHaveCount(1);
});
