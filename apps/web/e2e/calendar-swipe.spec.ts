import { expect, test, type Page } from '@playwright/test';
import { seedSnapshot } from './helpers';

/** Terça, 10/11/2026, 10h30. */
const NOW = new Date('2026-11-10T10:30:00');

const READ = {
  id: 'ler',
  type: 'tarefa',
  title: 'Ler capítulo',
  start: '2026-11-12T09:00:00',
  end: '2026-11-12T10:00:00',
  subjectId: null,
  status: 'pendente',
  notes: '',
  subtasks: [],
  createdAt: '2026-11-01T08:00:00',
};

const period = (page: Page) => page.locator('[data-period]');

/** Arrasta o mouse na horizontal sobre o calendário, a partir de um ponto vazio. */
async function mouseSwipe(page: Page, dx: number, at?: { x: number; y: number }) {
  const box = (await period(page).boundingBox())!;
  const start = at ?? { x: box.x + box.width / 2, y: box.y + box.height - 40 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + 6, { steps: 6 });
  await page.mouse.up();
}

test.describe('Deslizar entre períodos', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [READ] });
  });

  for (const [view, next, prev] of [
    ['mes', '2026-12-10', '2026-10-10'],
    ['semana', '2026-11-17', '2026-11-03'],
    ['dia', '2026-11-11', '2026-11-09'],
    ['ano', '2027-11-10', '2025-11-10'],
  ] as const) {
    test(`${view}: arrastar o mouse para a esquerda avança e para a direita volta`, async ({
      page,
    }) => {
      await page.goto(`/calendario?visao=${view}&data=2026-11-10`);
      await mouseSwipe(page, -240);
      await expect(page).toHaveURL(new RegExp(`data=${next}`));
      // O clique depois do deslize não cria evento.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.goto(`/calendario?visao=${view}&data=2026-11-10`);
      await mouseSwipe(page, 240);
      await expect(page).toHaveURL(new RegExp(`data=${prev}`));
    });
  }

  test('começar sobre um chip arrasta o chip, não troca de período', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    const chip = page.getByRole('button', { name: /^Tarefa: Ler capítulo,/ });
    const box = (await chip.boundingBox())!;
    await mouseSwipe(page, 300, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(page).toHaveURL(/data=2026-11-10/);
    await expect(page.getByRole('status')).toContainText('Tarefa movida');
  });

  test('trackpad: rolar para os lados troca uma vez por gesto', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    const box = (await period(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 6; i += 1) await page.mouse.wheel(40, 0);
    await expect(page).toHaveURL(/data=2026-12-10/);
    // A mesma rajada (sem pausa) não pula outro mês.
    await expect(page).not.toHaveURL(/data=2027-01-10/);
    await page.clock.runFor(400);
    await page.waitForTimeout(300);
    for (let i = 0; i < 3; i += 1) await page.mouse.wheel(-40, 0);
    await expect(page).toHaveURL(/data=2026-11-10/);
  });

  test('teclado e botões seguem funcionando', async ({ page }) => {
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(page).toHaveURL(/data=2026-12-10/);
  });
});

// Sem relógio falso: a rolagem da roda é animada pelo navegador.
test.describe('Rolagem vertical', () => {
  test('um movimento curto ou vertical não troca (rolagem continua normal)', async ({ page }) => {
    await seedSnapshot(page, { events: [READ] });
    await page.goto('/calendario?visao=semana&data=2026-11-10');
    // Curto demais para deslizar: é um clique (na grade, abre “Nova tarefa”); fecha com Esc.
    await mouseSwipe(page, -20);
    await expect(page).toHaveURL(/data=2026-11-10/);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const scroller = page.locator('[data-scroll-x]');
    const before = await scroller.evaluate((el) => el.scrollTop);
    const box = (await scroller.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    await expect(page).toHaveURL(/data=2026-11-10/);
    // No toque, a grade deixa a rolagem vertical com o navegador.
    await expect(scroller).toHaveCSS('touch-action', 'pan-y');
  });
});

test.describe('Deslizar com movimento reduzido', () => {
  test.use({ reducedMotion: 'reduce' });

  test('troca sem deslizar o conteúdo (só um fade curto)', async ({ page }) => {
    await page.clock.install({ time: NOW });
    await page.goto('/calendario?visao=mes&data=2026-11-10');
    const animations = page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const el = document.querySelector('[data-period]')!;
          const seen: string[] = [];
          const original = el.animate.bind(el);
          el.animate = (keyframes, options) => {
            seen.push(JSON.stringify(keyframes));
            resolve(seen);
            return original(keyframes, options);
          };
        }),
    );
    await mouseSwipe(page, -240);
    const frames = await animations;
    expect(frames.join()).not.toContain('translateX');
    expect(frames.join()).toContain('opacity');
  });
});
