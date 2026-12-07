import { withoutAutoWater } from '../helpers';
import { expect, test, type Page } from '@playwright/test';

/** Quarta-feira, 11/11/2026. */
const NOW = new Date('2026-11-11T10:30:00');
const MIN_TOUCH = 44;

test.use({
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  viewport: { width: 390, height: 844 },
});

const sections = (page: Page) =>
  page
    .locator('section[aria-label]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));

async function createHabit(page: Page, name: string) {
  await page.getByRole('button', { name: 'Novo hábito' }).first().tap();
  const dialog = page.getByRole('dialog', { name: 'Novo hábito' });
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Criar hábito' }).tap();
  await expect(dialog).toHaveCount(0);
}

test.describe('Celular: água e reordenação', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  test('a água abre numa folha inferior, com alvos de toque ≥ 44 px, e salva', async ({ page }) => {
    // O hábito “Água” já existe (criado sozinho no primeiro uso).
    await page.goto('/perfil');
    await page.getByRole('button', { name: /^Água de hoje: .*Editar/ }).tap();

    const sheet = page.getByRole('dialog', { name: 'Água de hoje' });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box!.y + box!.height).toBeGreaterThan(800); // encostada embaixo
    expect(box!.width).toBeGreaterThan(380);

    await sheet.getByLabel('Quantidade personalizada').fill('500 ml');
    await sheet.getByRole('button', { name: 'Adicionar' }).tap();
    await expect(sheet.getByRole('status')).toHaveText('Total hoje: 0,5 L');

    for (const target of [
      sheet.getByRole('button', { name: /^Copo/ }),
      sheet.getByRole('button', { name: 'Adicionar' }),
      sheet.getByRole('button', { name: /^Editar registro/ }).first(),
      sheet.getByRole('button', { name: /^Excluir registro/ }).first(),
    ]) {
      const b = await target.boundingBox();
      expect(b!.height).toBeGreaterThanOrEqual(MIN_TOUCH - 0.5);
      expect(b!.width).toBeGreaterThanOrEqual(MIN_TOUCH - 0.5);
    }
    // Sem rolagem horizontal dentro da folha.
    expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('Painel: 2 por linha, check de 44 px e mover pelo menu “…” com toque', async ({ page }) => {
    await withoutAutoWater(page);
    await page.goto('/habitos');
    for (const name of ['Alfa', 'Beta', 'Gama']) await createHabit(page, name);

    const check = (await page.getByRole('checkbox', { name: 'Gama: feito hoje' }).boundingBox())!;
    expect(check.height).toBeGreaterThanOrEqual(MIN_TOUCH - 0.5);
    const [alfa, beta] = await page
      .locator('section[aria-label]')
      .evaluateAll((els) => els.slice(0, 2).map((el) => el.getBoundingClientRect().top));
    expect(Math.abs(alfa! - beta!)).toBeLessThanOrEqual(1); // lado a lado

    await page.getByRole('button', { name: 'Ações de Gama' }).tap();
    await page.getByRole('menuitem', { name: 'Mover para antes' }).tap();
    await expect.poll(() => sections(page)).toEqual(['Alfa', 'Gama', 'Beta']);

    await page.reload();
    await expect.poll(() => sections(page)).toEqual(['Alfa', 'Gama', 'Beta']);
  });
});
