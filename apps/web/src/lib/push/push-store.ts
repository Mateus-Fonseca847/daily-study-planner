import { create } from 'zustand';
import { useAuth } from '../auth/auth-store';
import { getSupabase } from '../cloud/client';
import { publishNow } from '../reminders/publisher';
import { deviceTimeZone } from '../reminders/zone';
import {
  createPushApi,
  DEFAULT_PREFS,
  PushError,
  toPushError,
  type NotificationPrefs,
  type PushApi,
  type PushDevice,
} from './api';
import {
  currentAvailability,
  currentPermission,
  requestPermission,
  subscribeBrowser,
  unsubscribeBrowser,
  type PermissionState,
} from './browser';
import { patchLocalPush, readLocalPush, writeLocalPush } from './local';
import type { PushAvailability } from './support';

/**
 * Estado da seção “Notificações”. Nada aqui faz requisição antes de a pessoa abrir a seção
 * (`load`) ou tocar em “Ativar”; sem login, sem suporte ou sem a infraestrutura, só mostra o
 * aviso certo.
 */

export interface PushState {
  availability: PushAvailability;
  permission: PermissionState;
  /** Este aparelho está ativado (tem o dispositivo registrado nesta conta). */
  enabled: boolean;
  deviceId: string | null;
  devices: PushDevice[];
  prefs: NotificationPrefs;
  loading: boolean;
  busy: boolean;
  error: string | null;
  /** Mensagem curta de sucesso (teste enviado etc.). */
  notice: string | null;
}

interface PushActions {
  load(): Promise<void>;
  enable(): Promise<void>;
  disable(): Promise<void>;
  removeDevice(id: string): Promise<void>;
  sendTest(id: string): Promise<void>;
  savePrefs(patch: Partial<NotificationPrefs>): Promise<void>;
  clearMessages(): void;
}

let apiOverride: PushApi | null = null;
/** Para testes: troca a API do Supabase. */
export function setPushApi(api: PushApi | null): void {
  apiOverride = api;
}
const api = (): PushApi | null => {
  if (apiOverride) return apiOverride;
  const client = getSupabase();
  return client ? createPushApi(client) : null;
};

const userId = (): string | null => {
  const auth = useAuth.getState();
  return auth.status === 'signed-in' ? auth.user.id : null;
};

const initial = (): PushState => ({
  availability: 'indisponivel',
  permission: 'sem-suporte',
  enabled: false,
  deviceId: null,
  devices: [],
  prefs: { ...DEFAULT_PREFS },
  loading: false,
  busy: false,
  error: null,
  notice: null,
});

export const usePush = create<PushState & PushActions>()((set, get) => {
  /** Roda uma ação com `busy` e erro em pt-BR. */
  async function guarded(task: () => Promise<void>): Promise<void> {
    set({ busy: true, error: null, notice: null });
    try {
      await task();
    } catch (error) {
      const e = toPushError(error);
      // Sem a infraestrutura, o aviso fixo da seção já diz tudo (sem repetir num erro).
      if (e.kind === 'indisponivel') set({ availability: 'indisponivel' });
      else set({ error: e.message });
    } finally {
      set({ busy: false });
    }
  }

  return {
    ...initial(),

    async load() {
      const availability = currentAvailability();
      const uid = userId();
      const local = uid ? readLocalPush(uid) : null;
      set({
        availability,
        permission: currentPermission(),
        enabled: local !== null,
        deviceId: local?.deviceId ?? null,
        prefs: local?.prefs ?? get().prefs,
        error: null,
      });
      const target = api();
      // Quem não ativou neste aparelho não faz nenhuma requisição ao abrir a seção.
      if (!uid || !local || !target || availability === 'indisponivel') return;
      set({ loading: true });
      try {
        const [devices, prefs] = await Promise.all([target.listDevices(), target.loadPrefs()]);
        // Removido em outro aparelho: este deixa de estar ativado.
        const stillHere = devices.some((d) => d.id === local.deviceId);
        if (!stillHere) writeLocalPush(uid, null);
        else patchLocalPush(uid, { prefs });
        set({
          devices,
          prefs,
          enabled: stillHere,
          deviceId: stillHere ? local.deviceId : null,
        });
      } catch (error) {
        const e = toPushError(error);
        if (e.kind === 'indisponivel') set({ availability: 'indisponivel' });
        else set({ error: e.message });
      } finally {
        set({ loading: false });
      }
    },

    async enable() {
      // A permissão sai do gesto: é a primeira coisa, antes de qualquer `await`.
      const asked =
        typeof Notification !== 'undefined' && Notification.permission === 'default'
          ? requestPermission()
          : Promise.resolve(currentPermission());
      await guarded(async () => {
        const permission = await asked;
        set({ permission });
        if (permission !== 'granted') throw new PushError('negada');
        const uid = userId();
        const target = api();
        if (!uid) throw new PushError('sem_login');
        if (!target) throw new PushError('indisponivel');
        const sub = await subscribeBrowser();
        const deviceId = await target.registerDevice(sub);
        const prefs = await target.loadPrefs();
        // O fuso do aparelho vai junto (o silêncio é avaliado nele no servidor).
        await target.savePrefs({ timeZone: deviceTimeZone() });
        writeLocalPush(uid, {
          deviceId,
          endpoint: sub.endpoint,
          prefs,
          published: null,
          dirty: true,
        });
        set({ enabled: true, deviceId, prefs, devices: await target.listDevices() });
        await publishNow(true);
        set({ notice: 'Notificações ativadas neste dispositivo.' });
      });
    },

    async disable() {
      const uid = userId();
      const id = get().deviceId;
      await guarded(async () => {
        const target = api();
        if (target && id) await target.removeDevice(id);
        await unsubscribeBrowser();
        if (uid) writeLocalPush(uid, null);
        set({
          enabled: false,
          deviceId: null,
          devices: target ? await target.listDevices() : [],
          notice: 'Notificações desativadas neste dispositivo.',
        });
      });
    },

    async removeDevice(id) {
      if (id === get().deviceId) return get().disable();
      await guarded(async () => {
        const target = api();
        if (!target) throw new PushError('indisponivel');
        await target.removeDevice(id);
        set({ devices: await target.listDevices(), notice: 'Dispositivo removido.' });
      });
    },

    async sendTest(id) {
      await guarded(async () => {
        const target = api();
        if (!target) throw new PushError('indisponivel');
        await target.sendTest(id);
        set({ notice: 'Notificação de teste enviada. Ela chega em até 1 minuto.' });
      });
    },

    async savePrefs(patch) {
      const before = get().prefs;
      const next = { ...before, ...patch };
      set({ prefs: next });
      await guarded(async () => {
        const target = api();
        if (!target) throw new PushError('indisponivel');
        try {
          await target.savePrefs({ ...patch, timeZone: deviceTimeZone() });
        } catch (error) {
          set({ prefs: before });
          throw error;
        }
        const uid = userId();
        if (uid) patchLocalPush(uid, { prefs: next, dirty: true });
        if (get().enabled) await publishNow(true);
      });
    },

    clearMessages() {
      set({ error: null, notice: null });
    },
  };
});

/**
 * Ao sair ou excluir a conta: remove este dispositivo no servidor (melhor esforço, ainda com a
 * sessão), cancela a assinatura do navegador e apaga o estado local. Nunca lança.
 */
export async function forgetPush(uid: string | null): Promise<void> {
  if (!uid) return;
  const local = readLocalPush(uid);
  if (local) {
    const target = api();
    try {
      await target?.removeDevice(local.deviceId);
    } catch {
      /* sem rede ou sem tabela: o servidor apaga a assinatura no 1º envio que falhar (410) */
    }
    await unsubscribeBrowser();
  }
  writeLocalPush(uid, null);
  usePush.setState(initial());
}
