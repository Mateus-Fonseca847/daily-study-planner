import { expect, test, type Page } from '@playwright/test';
import {
  BIA,
  CAIO,
  fakeSupabase,
  friendsState,
  inboxState,
  initialState,
  profileRow,
  rememberProfile,
  signIn,
  USER_ID,
  type FakeInvite,
  type FakeState,
} from './fake-supabase';

/** 15/11/2026, 10h. */
const NOW = new Date('2026-11-15T10:00:00');
const INVITE_ID = '0000aaaa-0000-4000-8000-000000000001';

/** Logado, com perfil social ativo e amigo de @bia. */
async function setup(page: Page, patch: Partial<FakeState> = {}) {
  await signIn(page);
  await rememberProfile(page);
  return fakeSupabase(
    page,
    initialState({
      profile: profileRow({ discoverable: true }),
      birthMonth: '2000-05-01',
      friends: friendsState({ friends: [BIA.id] }),
      ...patch,
    }),
  );
}

const fromBia = (patch: Partial<FakeInvite> = {}): FakeInvite => ({
  id: INVITE_ID,
  de: BIA.id,
  para: USER_ID,
  instantaneo: {
    titulo: 'Estudar juntos',
    data: '2026-11-20',
    hora: '14:00',
    duracao_min: 90,
    tipo: 'tarefa',
  },
  estado: 'pendente',
  materializado: false,
  ...patch,
});

/** Convida @bia pelo perfil, com um evento novo em 20/11 às 14h. */
async function inviteBia(page: Page) {
  await page.goto('/amigos');
  await page.getByRole('button', { name: 'Ver perfil de @bia' }).click();
  const profile = page.getByRole('dialog', { name: 'Perfil de @bia' });
  await expect(profile).toContainText('Amigos desde');
  await profile.getByRole('button', { name: 'Convidar para evento' }).click();

  const dialog = page.getByRole('dialog', { name: 'Convidar para evento' });
  await dialog.getByLabel('Título').fill('Revisar cálculo');
  await dialog.getByLabel('Data').fill('2026-11-20');
  await dialog.getByLabel('Hora (opcional)').fill('14:00');
  await dialog.getByRole('button', { name: 'Revisar convite' }).click();
  const summary = dialog.getByRole('region', { name: 'Resumo do convite' });
  await expect(summary).toContainText('Para @bia');
  await expect(summary).toContainText('Revisar cálculo');
  await expect(dialog).toContainText('Até 20 convites por dia');
  await dialog.getByRole('button', { name: 'Enviar convite' }).click();
  await expect(page.getByText('Convite enviado para @bia')).toBeVisible();
}

test.describe('Notificações e convites', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: NOW });
  });

  test('convidar pelo perfil do amigo: resumo, envio e “Aguardando @bia” na agenda', async ({
    page,
  }) => {
    const state = await setup(page);
    await inviteBia(page);

    expect(state.inbox.invites).toHaveLength(1);
    expect(state.inbox.invites[0]).toMatchObject({
      para: BIA.id,
      estado: 'pendente',
      instantaneo: { titulo: 'Revisar cálculo', data: '2026-11-20', hora: '14:00' },
    });

    await page.goto('/tarefas');
    await expect(page.getByText('Aguardando @bia')).toHaveCount(1);
    await page.goto('/calendario?visao=dia&data=2026-11-20');
    await expect(
      page.getByRole('button', { name: /Revisar cálculo.*evento em conjunto: Aguardando @bia/ }),
    ).toBeVisible();
  });

  test('aceitar um convite: entra na agenda uma vez só, mesmo depois de recarregar', async ({
    page,
  }) => {
    const state = await setup(page, {
      inbox: inboxState({
        invites: [fromBia()],
        notifications: [
          {
            id: 1,
            tipo: 'convite_evento',
            de: BIA.id,
            lida: false,
            convite: INVITE_ID,
            criada: '2026-11-15T09:30:00Z',
          },
        ],
      }),
    });
    await page.goto('/notificacoes');
    const today = page.getByRole('list', { name: 'Notificações: Hoje' });
    await expect(today).toContainText('convidou você para “Estudar juntos”');
    await today.getByRole('button', { name: 'Aceitar o convite de @bia' }).click();
    await expect(today.getByRole('button', { name: 'Abrir no calendário' })).toBeVisible();
    expect(state.inbox.invites[0]?.estado).toBe('aceito');
    await expect.poll(() => state.inbox.invites[0]?.materializado).toBe(true);

    // Recarregar e sincronizar de novo não duplica.
    await page.reload();
    await page.goto('/tarefas');
    await expect(page.getByText('Com @bia')).toHaveCount(1);
    await expect(page.getByText('Estudar juntos')).toHaveCount(1);
  });

  test('recusa não é revelada a quem convidou; cancelar enquanto está pendente', async ({
    page,
  }) => {
    const state = await setup(page);
    await inviteBia(page);

    // @bia recusou: para quem convidou, continua “Aguardando”.
    const sent = state.inbox.invites[0] as FakeInvite;
    sent.estado = 'recusado';
    await page.reload();
    await page.goto('/tarefas');
    await expect(page.getByText('Aguardando @bia')).toHaveCount(1);

    await page.getByRole('button', { name: /^Revisar cálculo/ }).click();
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText('Aguardando @bia');
    await panel.getByRole('button', { name: 'Cancelar convite' }).click();
    await expect(page.getByText('Convite cancelado')).toBeVisible();
    expect(sent.estado).toBe('cancelado');
    await page.keyboard.press('Escape');
    await expect(page.getByText('Aguardando @bia')).toHaveCount(0);
  });

  test('página Notificações: distintivo, marcar todas como lidas e apagar', async ({ page }) => {
    const state = await setup(page, {
      friends: friendsState({ friends: [BIA.id], incoming: [{ id: 7, from: CAIO.id }] }),
      inbox: inboxState({
        invites: [fromBia({ de: USER_ID, para: BIA.id, estado: 'aceito' })],
        notifications: [
          {
            id: 2,
            tipo: 'convite_aceito',
            de: BIA.id,
            lida: false,
            convite: INVITE_ID,
            criada: '2026-11-15T09:40:00Z',
          },
        ],
      }),
    });
    await page.goto('/notificacoes');
    const link = page.getByRole('link', { name: /Notificações/ });
    await expect(link.getByText('2 notificações não lidas')).toBeAttached();
    const today = page.getByRole('list', { name: 'Notificações: Hoje' });
    await expect(today).toContainText('aceitou seu convite para “Estudar juntos”');
    await expect(today).toContainText('quer ser seu amigo');
    await expect(today.getByText('Nova')).toHaveCount(2);

    await page.getByRole('button', { name: 'Marcar todas como lidas' }).click();
    await expect(today.getByText('Nova')).toHaveCount(0);
    await expect(link.getByText(/não lida/)).toHaveCount(0);

    await today.getByRole('button', { name: 'Apagar a notificação de @bia' }).click();
    await expect(today).not.toContainText('aceitou seu convite');
    expect(state.inbox.notifications).toHaveLength(0);
  });
});
