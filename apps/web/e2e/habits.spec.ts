import { expect, test, type Page } from '@playwright/test';
import { seedSnapshot, withoutAutoWater } from './helpers';

/** Quarta-feira: dia agendado da “Musculação” (seg, qua e sex). */
const NOW = new Date('2026-11-11T10:30:00');

const habitCard = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
/** Célula do mini calendário do cartão (o estado do dia fica em `data-state`). */
const cell = (page: Page, name: string, date: string) =>
  habitCard(page, name).locator(`[data-date="${date}"]`);
/** Escolhe o dia do Painel: “Ontem”, “Anteontem” ou um dia da lista “Outro dia”. */
async function pickDay(page: Page, label: string) {
  if (label === 'Ontem' || label === 'Anteontem') {
    await page
      .getByRole('radiogroup', { name: 'Dia do painel' })
      .getByRole('radio', { name: label, exact: true })
      .click();
  } else {
    await page.getByRole('combobox', { name: 'Outro dia' }).selectOption({ label });
  }
}

/** Cria a “Musculação” (seg, qua e sex) com início em 01/11/2026, pelo formulário. */
async function createGym(page: Page) {
  await page.getByRole('button', { name: 'Novo hábito' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Novo hábito' });
  await dialog.getByLabel('Nome').fill('Musculação');
  await dialog.getByLabel('Repetição').selectOption('dias');
  for (const day of ['dom', 'ter', 'qui', 'sáb']) {
    await dialog.getByRole('button', { name: day, exact: true }).click();
  }
  await dialog.getByRole('button', { name: 'Mais opções' }).click();
  await dialog.getByLabel('Início', { exact: true }).fill('2026-11-01');
  await dialog.getByRole('button', { name: 'Criar hábito' }).click();
  await expect(dialog).toHaveCount(0);
}

/** Chama de sequência ao lado do nome (o cartão não mostra mais Sequência, Melhor e Taxa). */
const streak = (page: Page, name: string) =>
  habitCard(page, name).getByRole('img', { name: /^Sequência: / });

test.describe('Hábitos', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  test('criar “Musculação” (seg, qua e sex): cartão e mini calendário', async ({ page }) => {
    await withoutAutoWater(page);
    await page.goto('/habitos');
    await expect(page.getByText('Nenhum hábito ainda')).toBeVisible();
    await createGym(page);

    const card = habitCard(page, 'Musculação');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('mini-heatmap')).toBeVisible();
    // Segunda 09/11 estava agendada e não foi feita; terça 10/11 não era agendada.
    await expect(cell(page, 'Musculação', '2026-11-09')).toHaveAttribute('data-state', 'perdido');
    await expect(cell(page, 'Musculação', '2026-11-10')).toHaveAttribute(
      'data-state',
      'nao-agendado',
    );
    await expect(cell(page, 'Musculação', '2026-11-11')).toHaveAttribute('data-state', 'pendente');
    await expect(page.getByRole('link', { name: /Hábitos/ })).toContainText('1'); // pendente hoje
  });

  test('marcar hoje, corrigir um dia passado e recarregar: a sequência muda e persiste', async ({
    page,
  }) => {
    await page.goto('/habitos');
    await createGym(page);
    await expect(streak(page, 'Musculação')).toHaveAccessibleName('Sequência: 0 dias');

    // Hoje (quarta): feito → 1 dia.
    await page.getByRole('checkbox', { name: 'Musculação: feito hoje' }).click();
    await expect(streak(page, 'Musculação')).toHaveAccessibleName('Sequência: 1 dia');

    // Corrige a segunda 09/11 (anteontem) pelo seletor de dia: a terça não agendada não quebra.
    await pickDay(page, 'Anteontem');
    await page.getByRole('checkbox', { name: 'Musculação: feito anteontem' }).click();
    await expect(cell(page, 'Musculação', '2026-11-09')).toHaveAttribute('data-state', 'feito');
    await expect(streak(page, 'Musculação')).toHaveAccessibleName('Sequência: 2 dias');

    await page.reload();
    await expect(streak(page, 'Musculação')).toHaveAccessibleName('Sequência: 2 dias');
    await expect(page.getByRole('checkbox', { name: 'Musculação: feito hoje' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('o hábito “Água” é criado sozinho e reflete o copo adicionado', async ({ page }) => {
    await page.goto('/habitos');
    const add = habitCard(page, 'Água').getByRole('button', { name: /^Somar 250 ml de água hoje/ });
    await expect(add).toContainText('0 de 2 L');
    await expect(cell(page, 'Água', '2026-11-11')).toHaveAttribute('data-state', 'pendente');

    await page.goto('/perfil');
    await page.getByRole('button', { name: /^Adicionar um copo/ }).click();

    await page.goto('/habitos');
    await expect(add).toContainText('0,25 de 2 L');
    // No Perfil o hábito aparece em “Hábitos de hoje”.
    await page.goto('/perfil');
    await expect(page.getByRole('heading', { name: 'Hábitos de hoje' })).toBeVisible();
    await expect(page.getByText('Água', { exact: true }).first()).toBeVisible();
  });

  test('metas salvas no formato v2 viram hábitos, sem perder registros', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem('daily:v6')) return;
      const goal = (id: string, title: string, kind: string, order: number) => ({
        id,
        title,
        icon: 'moon',
        kind,
        order,
        createdAt: '2026-10-01T08:00:00',
        archivedAt: null,
      });
      localStorage.setItem(
        'daily:v2',
        JSON.stringify({
          app: 'daily',
          version: 2,
          savedAt: '2026-11-10T00:00:00.000Z',
          data: {
            subjects: [],
            events: [],
            preferences: {
              name: '',
              waterGoalMl: 2000,
              cupMl: 250,
              focusDurationSec: 1500,
              lockByDefault: false,
            },
            goals: [goal('g1', 'Dormir 7h', 'manual', 0), goal('g2', 'Beber água', 'auto-agua', 1)],
            goalLogs: [{ id: 'g1:2026-11-09', goalId: 'g1', date: '2026-11-09', done: true }],
            waterLogs: [],
            focusSessions: [],
          },
        }),
      );
    });
    await page.goto('/habitos');
    await expect(habitCard(page, 'Dormir 7h')).toBeVisible();
    await expect(habitCard(page, 'Beber água')).toContainText('0 de 2 L');
    await expect(cell(page, 'Dormir 7h', '2026-11-09')).toHaveAttribute('data-state', 'feito');

    const keys = await page.evaluate(() => ({
      v6: localStorage.getItem('daily:v6') !== null,
      backup: localStorage.getItem('daily:v2:pre-v3') !== null,
    }));
    expect(keys).toEqual({ v6: true, backup: true });
    // Conta que já tinha dados: o hábito de água automático não é criado.
    await expect(habitCard(page, 'Água')).toHaveCount(0);
  });

  test('marcar um dia de descanso não quebra a sequência e pode ser desfeito', async ({ page }) => {
    // Leitura todo dia desde 01/11; feita de 01 a 10, exceto 05 (hoje é 11/11).
    const days = ['01', '02', '03', '04', '06', '07', '08', '09', '10'].map((d) => `2026-11-${d}`);
    await seedSnapshot(page, {
      habits: [
        {
          id: 'leitura',
          name: 'Leitura',
          icon: 'book-open',
          color: 'ciano',
          type: 'check',
          unit: '',
          source: 'manual',
          rules: [
            {
              since: '2026-11-01',
              repeat: { kind: 'dias-da-semana', days: [0, 1, 2, 3, 4, 5, 6] },
              target: null,
              time: null,
            },
          ],
          createdAt: '2026-11-01T08:00:00',
          archivedAt: null,
          endsOn: null,
          order: 0,
        },
      ],
      habitLogs: days.map((date) => ({
        id: `leitura:${date}`,
        habitId: 'leitura',
        date,
        value: 1,
        updatedAt: `${date}T09:00:00`,
      })),
    });
    await page.goto('/habitos');
    const card = habitCard(page, 'Leitura');
    await expect(streak(page, 'Leitura')).toHaveAccessibleName('Sequência: 5 dias');
    await expect(card.getByRole('img', { name: 'Sequência: 5 dias' })).toBeVisible();

    // 05/11 (6 dias atrás) pelo “Outro dia” e “Marcar descanso” no menu do cartão.
    await pickDay(page, 'qui., 5 de nov.');
    await page.getByRole('button', { name: 'Ações de Leitura' }).click();
    await page.getByRole('menuitem', { name: 'Marcar descanso' }).click();

    await expect(cell(page, 'Leitura', '2026-11-05')).toHaveAttribute('data-state', 'descanso');
    await expect(streak(page, 'Leitura')).toHaveAccessibleName('Sequência: 9 dias');
    await expect(card.getByRole('img', { name: 'Sequência: 9 dias' })).toBeVisible();

    // Persiste ao recarregar…
    await page.reload();
    await expect(streak(page, 'Leitura')).toHaveAccessibleName('Sequência: 9 dias');
    // …e dá para desfazer pelo mesmo menu, no mesmo dia.
    await pickDay(page, 'qui., 5 de nov.');
    await page.getByRole('button', { name: 'Ações de Leitura' }).click();
    await page.getByRole('menuitem', { name: 'Desfazer descanso' }).click();
    await expect(streak(page, 'Leitura')).toHaveAccessibleName('Sequência: 5 dias');
  });

  test('água: “Marcar descanso” no dia, sequência intacta e desfazer', async ({ page }) => {
    // Meta de 2000 ml batida de 01 a 10/11, exceto 05 (hoje é 11/11).
    const days = ['01', '02', '03', '04', '06', '07', '08', '09', '10'].map((d) => `2026-11-${d}`);
    await seedSnapshot(page, {
      habits: [
        {
          id: 'agua',
          name: 'Água',
          icon: 'droplets',
          color: 'ciano',
          type: 'quantidade',
          unit: 'ml',
          source: 'agua',
          rules: [
            {
              since: '2026-11-01',
              repeat: { kind: 'dias-da-semana', days: [0, 1, 2, 3, 4, 5, 6] },
              target: 2000,
              time: null,
            },
          ],
          createdAt: '2026-11-01T08:00:00',
          archivedAt: null,
          endsOn: null,
          order: 0,
        },
      ],
      waterLogs: days.map((date) => ({ id: `w-${date}`, date, ml: 2000, time: '10:00' })),
    });
    await page.goto('/habitos');
    await expect(streak(page, 'Água')).toHaveAccessibleName('Sequência: 5 dias');

    await pickDay(page, 'qui., 5 de nov.');
    await page.getByRole('button', { name: 'Ações de Água' }).click();
    await page.getByRole('menuitem', { name: 'Marcar descanso' }).click();
    await expect(page.getByText('Descanso marcado (dia, este hábito)')).toBeVisible();

    await expect(cell(page, 'Água', '2026-11-05')).toHaveAttribute('data-state', 'descanso');
    await expect(streak(page, 'Água')).toHaveAccessibleName('Sequência: 9 dias');
    await page.reload();
    await expect(streak(page, 'Água')).toHaveAccessibleName('Sequência: 9 dias');

    await pickDay(page, 'qui., 5 de nov.');
    await page.getByRole('button', { name: 'Ações de Água' }).click();
    await page.getByRole('menuitem', { name: 'Desfazer descanso' }).click();
    await expect(streak(page, 'Água')).toHaveAccessibleName('Sequência: 5 dias');
  });

  test('teclado: Espaço marca pelo check e Enter no corpo abre a edição', async ({ page }) => {
    await page.goto('/habitos');
    await createGym(page);
    const check = page.getByRole('checkbox', { name: 'Musculação: feito hoje' });
    await check.focus();
    await page.keyboard.press('Space');
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Editar Musculação' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /Editar hábito/ })).toBeVisible();
  });
});
