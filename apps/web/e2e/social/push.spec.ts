import { expect, test, type Page } from '@playwright/test';
import { seedSnapshot } from '../helpers';
import { fakeSupabase, signIn, USER_ID } from './fake-supabase';
import { fakePush, fakePushBrowser, pushState, UNSUBSCRIBED_KEY } from './fake-push';

/** Domingo, 15/11/2026, 10h (São Paulo, UTC−3). */
const NOW = new Date('2026-11-15T10:00:00');

/** Amanhã às 14h, com lembrete 15 min antes. */
const STUDY = {
  id: 'estudar',
  type: 'tarefa',
  title: 'Estudar álgebra',
  start: '2026-11-16T14:00:00',
  end: '2026-11-16T15:00:00',
  subjectId: null,
  status: 'pendente',
  notes: '',
  subtasks: [],
  createdAt: '2026-11-01T08:00:00',
  reminders: [{ beforeMin: 15 }],
};
const STUDY_REMINDER = 'tarefa:estudar@2026-11-16:15';

const section = (page: Page) => page.locator('#notificacoes');

async function activate(page: Page) {
  await page.goto('/preferencias?secao=notificacoes');
  await section(page).getByRole('button', { name: 'Ativar neste dispositivo' }).click();
  await expect(section(page).getByTestId('push-status')).toHaveText('Ativadas neste dispositivo.');
}

test.describe('Lembretes push', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
    await seedSnapshot(page, { events: [STUDY] });
  });

  test('ativar pede a permissão, registra o dispositivo e publica a lista sem o título', async ({
    page,
  }) => {
    await signIn(page);
    await fakeSupabase(page);
    const push = await fakePush(page);
    await fakePushBrowser(page);

    await activate(page);
    await expect(section(page).getByRole('list', { name: 'Dispositivos ativados' })).toContainText(
      'Chrome no',
    );
    expect(push.devices).toHaveLength(1);
    await expect.poll(() => [...push.reminders.keys()]).toEqual([STUDY_REMINDER]);
    const item = push.reminders.get(STUDY_REMINDER)!;
    expect(item.quando).toBe('2026-11-16T16:45:00.000Z');
    expect(item.titulo).toBeUndefined();
    expect(item.detalhe).toBe('Tarefa às 14:00');
    expect(push.prefs.fuso).toBe('America/Sao_Paulo');

    await section(page).getByRole('button', { name: 'Enviar notificação de teste' }).click();
    await expect(section(page).getByRole('status')).toContainText('Notificação de teste enviada');
    expect(push.tests).toEqual(['dispositivo-1']);
  });

  test('concluir a tarefa cancela o lembrete; desativar limpa o servidor e o aparelho', async ({
    page,
  }) => {
    await signIn(page);
    await fakeSupabase(page);
    const push = await fakePush(page);
    await fakePushBrowser(page);
    await activate(page);
    await expect.poll(() => push.reminders.size).toBe(1);

    await page.goto('/calendario?visao=dia&data=2026-11-16');
    await page.getByRole('button', { name: 'Concluir “Estudar álgebra”' }).click();
    // Debounce de 2 s; a chamada final sem itens apaga o que sobrou da geração anterior.
    await expect.poll(() => push.reminders.size, { timeout: 10_000 }).toBe(0);

    await page.goto('/preferencias?secao=notificacoes');
    await section(page).getByRole('button', { name: 'Desativar neste dispositivo' }).click();
    await expect(
      section(page).getByRole('button', { name: 'Ativar neste dispositivo' }),
    ).toBeVisible();
    expect(push.devices).toEqual([]);
    expect(await page.evaluate((key) => localStorage.getItem(key), UNSUBSCRIBED_KEY)).toBe('1');
    expect(
      await page.evaluate((key) => localStorage.getItem(key), `daily:push:${USER_ID}`),
    ).toBeNull();
  });

  test('sem login ou sem as tabelas do push, o app segue normal', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await fakeSupabase(page);
    const push = await fakePush(page, pushState({ migrated: false }));
    await fakePushBrowser(page);

    // Visitante: o aviso de entrar, nenhuma requisição do push.
    await page.goto('/preferencias?secao=notificacoes');
    await expect(section(page).getByTestId('push-blocked')).toHaveText(
      'Entre com sua conta Google para receber notificações.',
    );
    await page.goto('/calendario?visao=dia&data=2026-11-16');
    await expect(page.getByRole('button', { name: /^Tarefa: Estudar álgebra,/ })).toBeVisible();
    expect(push.requests).toEqual([]);

    // Com login, mas sem a migração: “ainda não disponível” e o resto funciona.
    await signIn(page);
    await page.goto('/preferencias?secao=notificacoes');
    await section(page).getByRole('button', { name: 'Ativar neste dispositivo' }).click();
    await expect(section(page).getByTestId('push-blocked')).toContainText(
      'ainda não estão disponíveis',
    );
    await page.goto('/calendario?visao=dia&data=2026-11-16');
    await page.getByRole('button', { name: 'Concluir “Estudar álgebra”' }).click();
    await expect(page.getByRole('button', { name: 'Reabrir “Estudar álgebra”' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
