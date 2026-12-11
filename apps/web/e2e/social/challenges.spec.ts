import { expect, test, type Page } from '@playwright/test';
import { manualHabit, seedSnapshot } from '../helpers';
import { challengesState, type FakeChallenge } from './fake-challenges';
import {
  BIA,
  CAIO,
  DUDA,
  fakeSupabase,
  friendsState,
  initialState,
  profileRow,
  rememberProfile,
  signIn,
  USER_ID,
} from './fake-supabase';

/** 11/12/2026, 10h. */
const NOW = new Date('2026-12-11T10:00:00');
const CID = '0000c0de-0000-4000-8000-000000000001';

const people = [
  { id: USER_ID, username: 'ana.lima', nome: 'Ana Lima', amigo: false },
  { id: BIA.id, username: 'bia', nome: 'Bia Souza', amigo: true },
  { id: CAIO.id, username: 'caio', nome: 'Caio Lima', amigo: true },
  { id: DUDA.id, username: 'duda', nome: 'Duda Reis', amigo: false },
];

const checkins = (user: string, days: string[]) =>
  days.map((d) => ({ user, dia: d, criado: `${d}T09:00:00Z` }));

/** Desafio criado por @bia: Bia 3 dias, Ana 2, Caio 1, Duda 0. */
const running = (): FakeChallenge => ({
  id: CID,
  nome: 'Correr 5 km',
  descricao: 'Quem corre mais em dezembro?',
  habito: 'Correr',
  inicio: '2026-12-01',
  fim: '2026-12-23',
  encerrado: false,
  criador: BIA.id,
  members: [BIA.id, USER_ID, CAIO.id, DUDA.id].map((id) => ({
    id,
    estado: 'ativo' as const,
    habito: 'Correr',
  })),
  checkins: [
    ...checkins(BIA.id, ['2026-12-01', '2026-12-02', '2026-12-03']),
    ...checkins(USER_ID, ['2026-12-05', '2026-12-06']),
    ...checkins(CAIO.id, ['2026-12-04']),
  ],
  posts: [{ id: 50, user: BIA.id, dia: '2026-12-03', foto: null, legenda: 'Bora, galera!' }],
});

/** Logado, perfil social ativo, amigo de @bia e @caio, com o hábito “Correr” no aparelho. */
async function setup(page: Page, items: FakeChallenge[] = [running()]) {
  await page.clock.install({ time: NOW });
  await signIn(page);
  await rememberProfile(page);
  await seedSnapshot(page, { habits: [manualHabit('h1', 'Correr', 0)] });
  return fakeSupabase(
    page,
    initialState({
      profile: profileRow({ discoverable: true }),
      birthMonth: '2000-05-01',
      friends: friendsState({ friends: [BIA.id, CAIO.id] }),
      challenges: challengesState({ people, items }),
    }),
  );
}

/** Uma imagem PNG real (64×48) gerada no próprio navegador. */
async function pngFile(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 48;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgb(200, 90, 40)';
    ctx.fillRect(0, 0, 64, 48);
    return c.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1]!, 'base64');
}

test.describe('Desafios em grupo', () => {
  test('grade: cartão quadrado com o top 3 e o nome', async ({ page }) => {
    await setup(page);
    await page.goto('/desafios');
    const card = page.getByTestId('challenge-card');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('Correr 5 km');
    await expect(card).toContainText('faltam 12 dias');
    await expect(card).toHaveAttribute(
      'aria-label',
      /1º Bia Souza, 3 dias; 2º Ana Lima, 2 dias; 3º Caio Lima, 1 dia/,
    );
    await expect(card.locator('text=1º')).toBeVisible();
    const box = await card.boundingBox();
    expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(2);
    await expect(page.getByRole('button', { name: 'Novo desafio' }).last()).toBeVisible();
  });

  test('abrir com a transição e alternar Ranking/Registros por toque e por arrasto', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await setup(page);
    await page.goto('/desafios');
    await page.getByTestId('challenge-card').click();
    const screen = page.getByRole('dialog', { name: 'Correr 5 km' });
    await expect(screen).toBeVisible();
    await expect(screen).toContainText('Quem corre mais em dezembro?');

    const ranking = screen.getByRole('tab', { name: 'Ranking' });
    const posts = screen.getByRole('tab', { name: 'Registros' });
    await expect(ranking).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByTestId('challenge-ranking')).toContainText('(você)');

    await posts.click();
    await expect(posts).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByText('Bora, galera!')).toBeInViewport();

    // Arrastar com o mouse para a direita volta ao Ranking.
    const tabs = screen.getByTestId('challenge-tabs');
    const b = (await tabs.boundingBox())!;
    const y = b.y + b.height - 40;
    await page.mouse.move(b.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(b.x + 350, y, { steps: 6 });
    await page.mouse.move(b.x + 500, y, { steps: 6 });
    await page.mouse.up();
    await expect(ranking).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByTestId('challenge-ranking')).toBeInViewport();

    await screen.getByRole('button', { name: 'Fechar' }).click();
    await expect(screen).toBeHidden();
    await expect(page.getByTestId('challenge-card')).toBeFocused();
  });

  test('criar um desafio e convidar amigos', async ({ page }) => {
    const state = await setup(page, []);
    await page.goto('/desafios');
    await page.getByRole('button', { name: 'Novo desafio' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Novo desafio' });
    await dialog.getByLabel('Nome').fill('Ler 20 páginas');
    await dialog.getByLabel('Fim').fill('2026-12-24');
    await expect(dialog).toContainText('14 dias');
    await dialog.getByText('Bia Souza (@bia)').click();
    await dialog.getByRole('button', { name: 'Criar desafio' }).click();
    await expect(page.getByText('Desafio criado e convites enviados')).toBeVisible();

    const created = state.challenges.items[0]!;
    expect(created).toMatchObject({
      nome: 'Ler 20 páginas',
      habito: 'Correr',
      inicio: '2026-12-11',
      fim: '2026-12-24',
    });
    expect(created.members.map((m) => [m.id, m.estado])).toEqual([
      [USER_ID, 'ativo'],
      [BIA.id, 'convidado'],
    ]);
    await expect(page.getByTestId('challenge-card')).toContainText('Ler 20 páginas');
  });

  test('marcar o hábito publica o registro; foto no feed e denúncia de um post', async ({
    page,
  }) => {
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      `daily:challenges:${USER_ID}`,
      JSON.stringify({
        links: { [CID]: { habitId: 'h1', start: '2026-12-01', end: '2026-12-23', ended: false } },
        sent: {},
      }),
    ] as const);
    const state = await setup(page);
    await page.goto('/habitos');
    await page.getByRole('checkbox', { name: 'Correr: feito hoje' }).click();
    await expect
      .poll(() =>
        state.challenges.items[0]!.checkins.some(
          (k) => k.user === USER_ID && k.dia === '2026-12-11',
        ),
      )
      .toBe(true);
    expect(state.challenges.calls.filter((c) => c.fn === 'desafio_checkin')).toHaveLength(1);

    await page.goto('/desafios');
    await page.getByTestId('challenge-card').click();
    const screen = page.getByRole('dialog', { name: 'Correr 5 km' });
    // Desktop largo: Ranking e Registros lado a lado, sem abas.
    await expect(screen.getByRole('tablist')).toBeHidden();
    await expect(screen.getByTestId('challenge-ranking')).toBeInViewport();
    await expect(screen.getByTestId('challenge-feed')).toBeInViewport();
    await screen.getByRole('button', { name: 'Publicar o registro de hoje' }).click();
    const composer = page.getByRole('dialog', { name: 'Publicar registro' });
    await composer
      .getByLabel('Foto (opcional)')
      .setInputFiles({ name: 'corrida.png', mimeType: 'image/png', buffer: await pngFile(page) });
    await expect(composer.getByRole('img', { name: 'Prévia da foto' })).toBeVisible();
    await composer.getByLabel('Legenda').fill('5 km hoje!');
    await composer.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText('Registro publicado')).toBeVisible();

    const photo = `${CID}/${USER_ID}/2026-12-11.webp`;
    expect(state.challenges.media.get(photo)?.subarray(8, 12).toString()).toBe('WEBP');
    await expect(screen.getByRole('img', { name: 'Foto: 5 km hoje!' })).toBeVisible();

    // Denunciar o post de @bia.
    await screen.getByRole('button', { name: 'Ações do registro de @bia' }).click();
    await page.getByRole('menuitem', { name: 'Denunciar' }).click();
    const report = page.getByRole('dialog', { name: 'Denunciar registro' });
    await report.getByLabel('Assédio ou ameaça').check();
    await report.getByRole('button', { name: 'Enviar denúncia' }).click();
    await expect(page.getByText(/Denúncia enviada/)).toBeVisible();
    expect(state.challenges.reports).toEqual([{ post: 50, motivo: 'assedio', detalhe: null }]);
  });
});
