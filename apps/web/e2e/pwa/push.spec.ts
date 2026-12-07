import { expect, test, type Page } from '@playwright/test';

/** Espera o service worker ativar e passar a controlar a página (recarrega se preciso). */
async function waitControlled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
    await page.reload();
  }
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

// O “headless shell” do Chromium (padrão do Playwright) não mostra notificações: este teste usa o
// Chromium completo no modo headless novo (o mesmo navegador que `playwright install chromium`
// baixa), que entrega o push ao service worker como o Chrome de verdade.
test.use({ channel: 'chromium' });

test.describe('Push no service worker próprio', () => {
  test('o service worker próprio mostra o push validado (tag, ícone e destino interno)', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.grantPermissions(['notifications'], { origin: baseURL! });
    await page.goto('/calendario');
    await waitControlled(page);
    expect(await page.evaluate(() => Notification.permission)).toBe('granted');

    // Entrega um push de verdade ao service worker pelo protocolo do Chromium.
    const cdp = await context.newCDPSession(page);
    const registrationId = new Promise<string>((resolve) => {
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        const own = registrations.find((r) => r.scopeURL.startsWith(baseURL!) && !r.isDeleted);
        if (own) resolve(own.registrationId);
      });
    });
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(baseURL!).origin,
      registrationId: await registrationId,
      data: JSON.stringify({
        v: 1,
        titulo: 'Lembrete',
        corpo: 'Lista de cálculo em 15 min',
        tag: 'tarefa:e1@2026-12-07:15',
        url: 'https://evil.example/roubo',
      }),
    });

    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.ready;
          return (await registration.getNotifications()).map((n) => ({
            title: n.title,
            body: n.body,
            tag: n.tag,
            icon: new URL(n.icon).pathname,
            url: (n.data as { url: string }).url,
          }));
        }),
      )
      .toEqual([
        {
          title: 'Lembrete',
          body: 'Lista de cálculo em 15 min',
          tag: 'tarefa:e1@2026-12-07:15',
          icon: '/icons/daily-192.png',
          url: '/calendario', // destino externo trocado pelo padrão
        },
      ]);
  });
});
