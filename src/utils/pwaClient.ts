import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import type { FaqRecord, ProductCategoryRecord, ProductRecord, PublicPartnerLocation } from '../shared/ecosystem';
import {
  PUBLIC_CATALOG_SNAPSHOT_KEY,
  sanitizePublicProductForOfflineCache,
  type PublicCatalogOfflineSnapshot,
} from '../shared/pwa';
import { apiFetch } from './sessionClient';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    nav.standalone === true
  );
}

export function detectMobilePlatform(): {
  isIos: boolean;
  isAndroid: boolean;
  isSafari: boolean;
} {
  if (typeof navigator === 'undefined') {
    return { isIos: false, isAndroid: false, isSafari: false };
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS/i.test(ua);
  return { isIos, isAndroid, isSafari };
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

function notifyInstallListeners() {
  for (const fn of installListeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });

  window.addEventListener('appinstalled', () => {
    cachedDeferredPrompt = null;
    notifyInstallListeners();
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    cachedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneDisplayMode());
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      setDeferredPrompt(cachedDeferredPrompt);
      setIsInstalled(isStandaloneDisplayMode());
    };
    installListeners.add(sync);

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setIsInstalled(isStandaloneDisplayMode());
    mq?.addEventListener?.('change', onDisplayChange);

    return () => {
      installListeners.delete(sync);
      mq?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual_guide'> => {
    if (isStandaloneDisplayMode()) {
      setIsInstalled(true);
      return 'accepted';
    }
    if (!cachedDeferredPrompt) {
      setGuideOpen(true);
      return 'manual_guide';
    }
    try {
      await cachedDeferredPrompt.prompt();
      const choice = await cachedDeferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        cachedDeferredPrompt = null;
        setDeferredPrompt(null);
      }
      return choice.outcome;
    } catch {
      setGuideOpen(true);
      return 'manual_guide';
    }
  }, []);

  return {
    canNativePrompt: Boolean(deferredPrompt),
    isInstalled,
    guideOpen,
    setGuideOpen,
    promptInstall,
    platform: detectMobilePlatform(),
  };
}

let swRegistrationInitialized = false;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let needRefreshState = false;
let swActiveState = false;
const swListeners = new Set<() => void>();

function notifySwListeners() {
  for (const fn of swListeners) fn();
}

export function ensurePwaServiceWorkerRegistered() {
  if (swRegistrationInitialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swRegistrationInitialized = true;
  try {
    updateSWFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        needRefreshState = true;
        notifySwListeners();
      },
      onOfflineReady() {
        swActiveState = true;
        notifySwListeners();
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          swActiveState = true;
          notifySwListeners();
          // Check periodically (every 30 mins) when tab is visible
          window.setInterval(() => {
            if (document.visibilityState === 'visible') {
              void registration.update().catch(() => undefined);
            }
          }, 30 * 60 * 1000);
        }
      },
      onRegisterError() {
        // Non-fatal in unsupported/private browser contexts
      },
    });
  } catch {
    // Non-fatal
  }
}

export function useSWUpdate() {
  const [needRefresh, setNeedRefresh] = useState(needRefreshState);
  const [swReady, setSwReady] = useState(swActiveState);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    ensurePwaServiceWorkerRegistered();
    const sync = () => {
      setNeedRefresh(needRefreshState);
      setSwReady(swActiveState);
    };
    swListeners.add(sync);
    return () => {
      swListeners.delete(sync);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    if (!updateSWFn) return;
    setUpdating(true);
    try {
      await updateSWFn(true);
      needRefreshState = false;
      setNeedRefresh(false);
    } finally {
      setUpdating(false);
    }
  }, []);

  return {
    needRefresh: needRefresh && !dismissed,
    swReady,
    updating,
    applyUpdate,
    dismissUpdate: () => setDismissed(true),
  };
}

export function saveSafePublicCatalogSnapshot(params: {
  products: ProductRecord[];
  categories: ProductCategoryRecord[];
  locations: PublicPartnerLocation[];
  faqs: FaqRecord[];
}): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const nowIso = new Date().toISOString();
    const snapshot: PublicCatalogOfflineSnapshot = {
      lastSyncedAt: nowIso,
      products: params.products.map(sanitizePublicProductForOfflineCache),
      categories: params.categories,
      locations: params.locations,
      faqs: params.faqs,
    };
    window.localStorage.setItem(PUBLIC_CATALOG_SNAPSHOT_KEY, JSON.stringify(snapshot));
    return nowIso;
  } catch {
    return null;
  }
}

export function loadSafePublicCatalogSnapshot(): PublicCatalogOfflineSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_CATALOG_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicCatalogOfflineSnapshot>;
    if (!parsed || typeof parsed.lastSyncedAt !== 'string' || !Array.isArray(parsed.products)) {
      return null;
    }
    return {
      lastSyncedAt: parsed.lastSyncedAt,
      products: parsed.products.map(sanitizePublicProductForOfflineCache),
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      faqs: Array.isArray(parsed.faqs) ? parsed.faqs : [],
    };
  } catch {
    return null;
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getActiveBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeCurrentDeviceToWebPush(deviceLabel?: string): Promise<{
  ok: boolean;
  message: string;
  reason?: string;
}> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return {
      ok: false,
      reason: 'UNSUPPORTED',
      message: 'Browser atau perangkat ini belum mendukung Web Push API.',
    };
  }

  const cfgRes = await fetch('/api/pwa/push/config', { cache: 'no-store' });
  const cfg = (await cfgRes.json().catch(() => ({}))) as {
    configured?: boolean;
    publicKey?: string | null;
    message?: string;
  };
  if (!cfg.configured || !cfg.publicKey) {
    return {
      ok: false,
      reason: 'VAPID_NOT_CONFIGURED',
      message:
        cfg.message ||
        'Web Push belum diaktifkan pada server karena VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY belum dikonfigurasi.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      reason: 'PERMISSION_DENIED',
      message:
        'Izin notifikasi browser belum diberikan. Aktifkan izin notifikasi di pengaturan situs browser Anda.',
    };
  }

  const reg = await navigator.serviceWorker.ready;
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    const appServerKey = urlBase64ToUint8Array(cfg.publicKey);
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey.buffer as ArrayBuffer,
    });
  }

  const res = await apiFetch('/api/pwa/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      deviceLabel: deviceLabel || `${detectMobilePlatform().isAndroid ? 'Android' : 'Web'} Browser`,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      message: data.message || 'Gagal mendaftarkan perangkat untuk notifikasi Web Push.',
    };
  }

  return {
    ok: true,
    message: data.message || 'Notifikasi Web Push berhasil diaktifkan untuk perangkat ini.',
  };
}

export async function unsubscribeCurrentDeviceFromWebPush(): Promise<{
  ok: boolean;
  message: string;
}> {
  const existing = await getActiveBrowserPushSubscription();
  const endpoint = existing?.endpoint || '';
  if (existing) {
    try {
      await existing.unsubscribe();
    } catch {
      // Ignore browser unsubscribe failure; continue server revoke
    }
  }
  const res = await apiFetch('/api/pwa/push/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ endpoint: endpoint || undefined }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
  return {
    ok: Boolean(res.ok && data.ok),
    message: data.message || 'Notifikasi perangkat dinonaktifkan.',
  };
}

export async function prepareAndClearDeviceOnLogout(userId?: string | null): Promise<string | null> {
  let pushEndpoint: string | null = null;
  try {
    const sub = await getActiveBrowserPushSubscription();
    if (sub) {
      pushEndpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => undefined);
    }
  } catch {
    // Ignore push unsubscribe error
  }

  try {
    if (typeof window !== 'undefined') {
      if (userId) {
        window.localStorage.removeItem(`dgoinks_primary_workspace:${userId}`);
      }
      // Clear any user-specific workspace preferences on shared-device logout
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('dgoinks_primary_workspace:')) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage cleanup issues
  }

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      reg?.active?.postMessage({ type: 'CLEAR_USER_CACHES' });
    }
  } catch {
    // Ignore SW message error
  }

  return pushEndpoint;
}
