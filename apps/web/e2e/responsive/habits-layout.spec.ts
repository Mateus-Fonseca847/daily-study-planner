import { expect, test, type Page } from '@playwright/test';

/** Terça-feira, 10/11/2026. */
const NOW = new Date('2026-11-10T10:30:00');
const HABITS = '/habitos?fixture=habits';
const WIDTHS = [320, 340, 360, 375, 390, 412, 480, 600, 768, 844, 900, 1023];

test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

/** Larguras que a página ocupa a mais que a janela, e o que passa da borda direita. */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const width = window.innerWidth;
    const scroller = document.querySelector<HTMLElement>('main .overflow-y-auto')!;
    const beyond: string[] = [];
    for (const el of scroller.querySelectorAll('*')) {
      if (el.closest('[data-scroll-x], .sr-only')) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.right > width + 1) {
        beyond.push(
          `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 20)}" r=${Math.round(r.right)}`,
        );
      }
    }
    return {
      document: document.documentElement.scrollWidth - width,
      page: scroller.scrollWidth - scroller.clientWidth,
      beyond: beyond.slice(0, 5),
    };
  });
}

test.describe('/habitos em celular e tablet', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  for (const width of WIDTHS) {
    test(`sem rolagem horizontal em ${width} px (e com texto 150 %)`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 740 : 900 });
      await page.goto(HABITS);
      await expect(page.getByRole('region', { name: 'Musculação', exact: true })).toBeVisible();

      expect(await overflow(page), `${width} px`).toEqual({ document: 0, page: 0, beyond: [] });

      // Android com fonte grande: a página não pode passar da largura nem assim.
      await page.addStyleTag({ content: 'html{font-size:150%}' });
      await page.waitForTimeout(150);
      expect(await overflow(page), `${width} px, fonte 150 %`).toEqual({
        document: 0,
        page: 0,
        beyond: [],
      });
    });
  }

  test('cabeçalho: resumo e o dia do Painel dividem a linha sem estourar', async ({ page }) => {
    await page.setViewportSize({ width: 340, height: 740 });
    await page.goto(HABITS);
    const day = page.getByRole('combobox', { name: 'Dia do painel' });
    const summary = page.getByTestId('board-summary');
    await expect(day.locator('option').first()).toHaveText('Hoje');
    const a = (await summary.boundingBox())!;
    const b = (await day.boundingBox())!;
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    expect(b.x + b.width).toBeLessThanOrEqual(340 - 16);
    expect(b.height).toBeGreaterThanOrEqual(44);
  });

  test('cartão: nome, chama, mini calendário e check de 44 px na largura toda', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 340, height: 740 });
    await page.goto(HABITS);
    const card = page.getByRole('region', { name: 'Luta', exact: true });
    const box = (await card.boundingBox())!;
    const check = (await card.getByRole('checkbox', { name: 'Luta: feito hoje' }).boundingBox())!;
    const menu = (await card.getByRole('button', { name: 'Ações de Luta' }).boundingBox())!;
    expect(check.height).toBeGreaterThanOrEqual(44);
    expect(check.width).toBeGreaterThan(box.width * 0.8); // largura toda (menos o respiro)
    expect(menu.width).toBeGreaterThanOrEqual(24); // denso, com a edição pelo corpo do cartão
    expect(menu.y + menu.height).toBeLessThanOrEqual(check.y); // o menu fica no topo
    await expect(card.getByRole('img', { name: /^Sequência: / })).toBeVisible();
    await expect(card.getByTestId('mini-heatmap')).toBeVisible();
  });

  test('celular: 2 cartões por linha, todos com o mini calendário', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(HABITS);
    await expect(page.getByTestId('habit-board')).toHaveAttribute('data-columns', '2');
    const cards = page.locator('main section[aria-label]');
    const count = await cards.count();
    await expect(page.getByTestId('mini-heatmap')).toHaveCount(count);
    const a = (await cards.nth(0).boundingBox())!;
    const b = (await cards.nth(1).boundingBox())!;
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1); // lado a lado
    const cell = (await cards.first().locator('[data-date]').first().boundingBox())!;
    expect(cell.width).toBeGreaterThanOrEqual(6);
  });

  test('o + e a barra inferior não cobrem o último cartão', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(HABITS);
    await page.locator('main .overflow-y-auto').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(150);
    const cards = page.locator('main section[aria-label]');
    const last = (await cards.last().boundingBox())!;
    const fab = (await page.getByRole('button', { name: 'Criar', exact: true }).boundingBox())!;
    const bar = (await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(fab.y); // o + fica abaixo do fim do último cartão
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
  });

  test('tablet: vários cartões por linha, com o mini calendário', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(HABITS);
    // Com poucos hábitos, o tablet prefere cartões maiores: ao menos 2 por linha, sem rolar.
    const board = page.getByTestId('habit-board');
    expect(Number(await board.getAttribute('data-columns'))).toBeGreaterThanOrEqual(2);
    await expect(board).toHaveAttribute('data-fits', 'true');
    const cards = page.locator('main section[aria-label]');
    const a = (await cards.nth(0).boundingBox())!;
    const b = (await cards.nth(1).boundingBox())!;
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
    await expect(cards.first().getByTestId('mini-heatmap')).toBeVisible();
  });
});
