import { expect, test, type Page } from '@playwright/test';
import { manualHabit, seedSnapshot } from './helpers';

/** Sexta-feira, 20/11/2026. */
const NOW = new Date('2026-11-20T10:30:00');

/** “Leitura” todo dia desde 01/08, feita todo dia de 01/09 a 19/11 (hoje ainda pendente). */
async function seedReading(page: Page) {
  const habit = manualHabit('ler', 'Leitura', 0);
  habit.rules[0]!.since = '2026-08-01';
  habit.createdAt = '2026-08-01T08:00:00';
  const habitLogs: object[] = [];
  for (let d = new Date(2026, 8, 1); d < new Date(2026, 10, 20); d.setDate(d.getDate() + 1)) {
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    habitLogs.push({
      id: `ler:${date}`,
      habitId: 'ler',
      date,
      value: 1,
      updatedAt: `${date}T09:00:00`,
    });
  }
  await seedSnapshot(page, { habits: [habit], habitLogs });
}

async function openShare(page: Page) {
  await page.goto('/habitos');
  await page.getByRole('button', { name: 'Estatísticas de Leitura' }).click();
  await page
    .getByRole('dialog', { name: 'Estatísticas de Leitura' })
    .getByRole('button', { name: 'Compartilhar o mês' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Compartilhar o mês' });
  await expect(dialog.getByTestId('share-preview')).toBeVisible();
  return dialog;
}

test.describe('estatísticas do hábito', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedReading(page);
  });

  test('abre do cartão: barras por dia da semana, anel X/Y e troca de período', async ({
    page,
  }) => {
    await page.goto('/habitos');
    const button = page.getByRole('button', { name: 'Estatísticas de Leitura' });
    await button.click();
    const screen = page.getByRole('dialog', { name: 'Estatísticas de Leitura' });
    await expect(screen).toBeVisible();
    await expect(screen.getByTestId('weekday-bars').locator('[data-weekday]')).toHaveCount(7);
    // 90 dias (padrão): 23/08 a 19/11 previstos (89), feitos de 01/09 a 19/11 (80).
    await expect(screen.getByTestId('ring-days')).toHaveText('80/89 dias');
    await expect(screen.getByRole('img', { name: /Constância: 90%/ })).toBeVisible();
    await screen.getByRole('radio', { name: '30 dias' }).click();
    await expect(screen.getByTestId('ring-days')).toHaveText('29/29 dias');
    await expect(screen.getByTestId('insights-milestone')).toContainText('Constância');
    await page.keyboard.press('Escape');
    await expect(screen).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('compartilhar sem Web Share: pré-visualização e “Salvar imagem” (PNG transparente)', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true });
    });
    const dialog = await openShare(page);
    await expect(dialog.getByRole('button', { name: 'Compartilhar' })).toHaveCount(0);
    await expect(dialog.getByTestId('share-preview')).toHaveAttribute('data-format', 'adesivo');
    await dialog.getByRole('checkbox', { name: 'Fundo transparente' }).check();
    await expect(dialog.getByTestId('share-preview')).toHaveAttribute(
      'data-format',
      'transparente',
    );
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Salvar imagem' }).click(),
    ]);
    expect(file.suggestedFilename()).toBe('daily-leitura-2026-11.png');
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const png = Buffer.concat(chunks);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    // largura e altura no cabeçalho IHDR: 1080 × 1332; tipo de cor 6 = RGBA (com transparência)
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1332]);
    expect(png[25]).toBe(6);
    await expect(dialog.getByRole('button', { name: /SVG/ })).toHaveCount(0);
  });

  test('com Web Share: envia um arquivo PNG', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __shared?: { name: string; type: string; size: number }[] };
      Object.defineProperty(Navigator.prototype, 'canShare', {
        value: () => true,
        configurable: true,
      });
      Object.defineProperty(Navigator.prototype, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          w.__shared = (data.files ?? []).map((f) => ({
            name: f.name,
            type: f.type,
            size: f.size,
          }));
        },
      });
    });
    const dialog = await openShare(page);
    await dialog.getByRole('button', { name: 'Compartilhar' }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __shared?: unknown[] }).__shared?.length),
      )
      .toBe(1);
    const shared = await page.evaluate(
      () =>
        (window as unknown as { __shared: { name: string; type: string; size: number }[] })
          .__shared[0],
    );
    expect(shared?.type).toBe('image/png');
    expect(shared?.name).toBe('daily-leitura-2026-11.png');
    expect(shared?.size ?? 0).toBeGreaterThan(1000);
  });
});
