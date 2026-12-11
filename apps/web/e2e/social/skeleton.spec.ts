import { expect, test } from '@playwright/test';
import {
  BIA,
  CLOUD,
  fakeSupabase,
  friendsState,
  initialState,
  profileRow,
  rememberProfile,
  signIn,
} from './fake-supabase';

/** Prompt 23: com a rede lenta, o skeleton aparece no lugar do conteúdo e some sem salto. */
test('Amigos com rede lenta: skeleton com aria-busy e sem salto de layout', async ({ page }) => {
  await signIn(page);
  await rememberProfile(page);
  await fakeSupabase(
    page,
    initialState({
      profile: profileRow({ discoverable: true }),
      birthMonth: '2000-05-01',
      friends: friendsState({ friends: [BIA.id] }),
    }),
  );
  // Rede lenta simulada: as funções sociais demoram 1,2 s (a rota mais nova vale primeiro).
  await page.route(`${CLOUD}/rest/v1/rpc/**`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.fallback();
  });

  await page.goto('/amigos');
  const heading = page.getByRole('heading', { level: 1 });
  const skeleton = page.locator('[data-skeleton]').first();
  await expect(skeleton).toHaveAttribute('aria-busy', 'true');
  await expect(skeleton.getByText('Carregando', { exact: false })).toBeAttached();
  await expect(skeleton.locator('.skeleton').first()).toBeVisible(); // passou dos 150 ms
  await page.waitForTimeout(300); // a troca de rota (fade com deslize curto) já terminou
  const before = (await heading.boundingBox())!;

  await expect(page.getByText(BIA.nome).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);
  const after = (await heading.boundingBox())!;
  expect(after.y).toBe(before.y);
  expect(after.x).toBe(before.x);
});
