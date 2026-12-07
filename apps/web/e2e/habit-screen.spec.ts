import { expect, test, type Page } from '@playwright/test';
import { manualHabit, seedSnapshot } from './helpers';

/** Terça-feira, 10/11/2026. */
const NOW = new Date('2026-11-10T10:30:00');
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('daily:v6') ?? '{}').data);

/** Quadros de todas as animações da tela (para saber se houve expansão por `transform`). */
const screenFrames = (page: Page) =>
  page.getByTestId('habit-screen').evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .map((k) =>
        Object.keys(k).filter(
          (p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p),
        ),
      )
      .flat(),
  );

test.describe('tela do hábito', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { habits: [manualHabit('ler', 'Leitura', 0)] });
  });

  test('o cartão abre a tela (expandindo), Esc volta o foco; com alteração, X pede confirmação', async ({
    page,
  }) => {
    await page.goto('/habitos');
    const body = page.getByRole('button', { name: 'Editar Leitura' });
    await body.click();
    const screen = page.getByRole('dialog', { name: 'Leitura' });
    await expect(screen).toBeVisible();
    expect(await screenFrames(page)).toContain('transform');
    await expect(screen.getByRole('button', { name: 'Fechar' })).toBeFocused();
    await expect(screen.getByTestId('habit-preview')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(screen).toBeHidden();
    await expect(body).toBeFocused();

    await body.click();
    await screen.getByLabel('Nome', { exact: true }).fill('Leitura 20 min');
    await screen.getByRole('button', { name: 'Fechar' }).click();
    const discard = page.getByRole('dialog', { name: 'Descartar alterações?' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: 'Continuar editando' }).click();
    await expect(screen.getByLabel('Nome', { exact: true })).toHaveValue('Leitura 20 min');
    await screen.getByRole('button', { name: 'Fechar' }).click();
    await page.getByRole('button', { name: 'Descartar' }).click();
    await expect(screen).toBeHidden();
    expect((await stored(page)).habits[0].name).toBe('Leitura');
  });

  test('criar pelo + e editar nome, ícone e cor; tudo persiste ao recarregar', async ({ page }) => {
    await page.goto('/habitos');
    await page.getByRole('button', { name: 'Novo hábito' }).click();
    const create = page.getByRole('dialog', { name: 'Novo hábito' });
    const name = create.getByLabel('Nome', { exact: true });
    await expect(name).toBeFocused();
    await create.getByRole('button', { name: 'Criar hábito' }).click();
    await expect(create.getByText('Informe o nome do hábito.')).toBeVisible();
    await name.fill('Meditar');
    await name.press('Enter');
    await expect(create).toBeHidden();
    await expect(page.getByRole('region', { name: 'Meditar', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Editar Leitura' }).click();
    const edit = page.getByRole('dialog', { name: 'Leitura' });
    await edit.getByLabel('Nome', { exact: true }).fill('Leitura noturna');
    await edit.getByRole('button', { name: /^Ícone: / }).click();
    await page.getByRole('radiogroup', { name: 'Ícone' }).getByRole('radio').nth(2).click();
    const colors = edit.getByRole('radiogroup', { name: 'Cor do hábito' });
    await colors.getByRole('radio', { name: 'Azul', exact: true }).click();
    await expect(edit.getByTestId('habit-preview')).toHaveClass(/habit-azul\b/);
    await edit.getByRole('button', { name: 'Salvar' }).click();
    await expect(edit).toBeHidden();

    await page.reload();
    const card = page.getByRole('region', { name: 'Leitura noturna', exact: true });
    await expect(card).toHaveClass(/habit-azul\b/);
    const habits = (await stored(page)).habits as { name: string; color: string; icon: string }[];
    const saved = habits.find((h) => h.name === 'Leitura noturna')!;
    expect(saved.color).toBe('azul');
    expect(saved.icon).not.toBe(manualHabit('x', 'x', 0).icon);
    expect(habits.map((h) => h.name)).toContain('Meditar');
  });

  test.describe('movimento reduzido', () => {
    test.use({ reducedMotion: 'reduce' });

    test('abre e fecha só com fade, sem expansão', async ({ page }) => {
      await page.goto('/habitos');
      const body = page.getByRole('button', { name: 'Editar Leitura' });
      await body.click();
      const screen = page.getByRole('dialog', { name: 'Leitura' });
      await expect(screen).toBeVisible();
      const props = await screenFrames(page);
      expect(props).not.toContain('transform');
      await expect(page.getByRole('region', { name: 'Leitura', exact: true })).toBeVisible();
      await screen.getByRole('button', { name: 'Fechar' }).click();
      await expect(screen).toBeHidden();
      await expect(body).toBeFocused();
    });
  });
});
