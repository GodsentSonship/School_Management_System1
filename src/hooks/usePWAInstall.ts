import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALLED_SCHOOL_PORTAL_KEY = 'edugap_installed_school_portal_v1';

// Module-level singleton state so beforeinstallprompt is captured immediately at boot
// and preserved if the user navigates between routes.
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalInstalledEventFired = false;
let globalListenerInitialized = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function detectDeviceEnvironment() {
  if (typeof window === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isInAppBrowser: false,
      isChromiumLike: false,
      isSafari: false,
    };
  }
  const ua = window.navigator.userAgent || '';
  const lower = ua.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(lower) || (lower.includes('macintosh') && navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(lower);
  const isInAppBrowser = /(fban|fbav|instagram|whatsapp|tiktok|snapchat|line\/|twitter|wv\)|; wv)/i.test(ua);
  const isChromiumLike = /chrome|chromium|edg|crios|samsungbrowser|opr\//i.test(lower) && !isIOS;
  const isSafari = /safari/.test(lower) && !/chrome|chromium|edg|crios|fxios|android/.test(lower);
  return { isIOS, isAndroid, isInAppBrowser, isChromiumLike, isSafari };
}

export function saveInstalledSchoolSlug(slug: string): void {
  if (typeof window === 'undefined' || !slug) return;
  try {
    window.localStorage.setItem(INSTALLED_SCHOOL_PORTAL_KEY, slug.trim().toLowerCase());
  } catch {
    // ignore storage errors
  }
}

export function readInstalledSchoolSlug(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(INSTALLED_SCHOOL_PORTAL_KEY) || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function clearInstalledSchoolSlug(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(INSTALLED_SCHOOL_PORTAL_KEY);
  } catch {
    // ignore storage errors
  }
}

export function initPWAInstallListener(): void {
  if (typeof window === 'undefined' || globalListenerInitialized) return;
  globalListenerInitialized = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    // Prevent browsers from showing automatic mini-infobars on any page (including the main landing site)
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalInstalledEventFired = true;
    globalDeferredPrompt = null;
    notifyListeners();
  });
}

/**
 * Dynamically attaches a school-specific Web App Manifest while on /school/:slug,
 * and removes it when leaving so the main public landing page stays non-installable.
 */
export function setActiveSchoolManifest(params: {
  slug: string;
  schoolName: string;
  primaryColor?: string;
  inviteCode?: string;
  joinToken?: string;
  logoUrl?: string;
  logoVersion?: string;
  hasCustomPwaIcons?: boolean;
}): () => void {
  if (typeof document === 'undefined') return () => {};

  const prevTitle = document.title;
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const prevThemeColor = themeMeta?.getAttribute('content') || '#064e3b';
  const appleTitleMeta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  const prevAppleTitle = appleTitleMeta?.getAttribute('content') || 'EDUGAP';
  const appleIconLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  const prevAppleIconHref = appleIconLink?.getAttribute('href') || '/apple-touch-icon.png';
  const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const prevFaviconHref = faviconLink?.getAttribute('href') || '/icon.svg';
  const prevFaviconType = faviconLink?.getAttribute('type') || 'image/svg+xml';

  // Remove any previously injected manifest links
  document.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());

  const safeColor = /^#[0-9a-fA-F]{6}$/.test(params.primaryColor || '')
    ? String(params.primaryColor)
    : '#064e3b';
  const sp = new URLSearchParams();
  if (params.joinToken) sp.set('join', params.joinToken);
  else if (params.inviteCode) sp.set('invite', params.inviteCode);
  if (params.logoVersion) sp.set('v', params.logoVersion);
  const query = sp.toString() ? `?${sp.toString()}` : '';
  const manifestUrl = `/api/public/school-manifest/${encodeURIComponent(params.slug)}${query}`;

  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = manifestUrl;
  link.setAttribute('data-school-manifest', 'true');
  document.head.appendChild(link);

  // Swap iOS apple-touch-icon and browser tab favicon to the school logo when available
  let cancelled = false;
  const vQuery = params.logoVersion ? `&v=${encodeURIComponent(params.logoVersion)}` : '';
  const serverAppleIcon = `/api/public/school-icon/${encodeURIComponent(params.slug)}?variant=180${vQuery}`;
  const serverFavicon = `/api/public/school-icon/${encodeURIComponent(params.slug)}?variant=192${vQuery}`;

  if (params.hasCustomPwaIcons || params.logoUrl) {
    if (appleIconLink) appleIconLink.setAttribute('href', serverAppleIcon);
    if (faviconLink) {
      faviconLink.setAttribute('href', serverFavicon);
      faviconLink.setAttribute('type', 'image/png');
    }
    // For schools whose logo has not yet been synced as a 180px square PNG on the server,
    // immediately generate a crisp square white-padded 180x180 PNG for iOS Safari & tab icon.
    if (!params.hasCustomPwaIcons && params.logoUrl) {
      import('../lib/schoolIconGenerator')
        .then(({ renderSquareIconDataUrl }) => renderSquareIconDataUrl(params.logoUrl!, 180, 0.1, '#ffffff'))
        .then((dataUrl) => {
          if (cancelled || !dataUrl) return;
          if (appleIconLink) appleIconLink.setAttribute('href', dataUrl);
          if (faviconLink) {
            faviconLink.setAttribute('href', dataUrl);
            faviconLink.setAttribute('type', 'image/png');
          }
        })
        .catch(() => {
          // Keep server icon URL fallback
        });
    }
  }

  const fullSchoolName = String(params.schoolName || '').trim() || 'EDUGAP School';
  const appNameMetaExisting = document.querySelector<HTMLMetaElement>('meta[name="application-name"]');
  const createdAppNameMeta = !appNameMetaExisting;
  const appNameMeta = appNameMetaExisting || document.createElement('meta');
  const prevAppName = appNameMeta.getAttribute('content') || '';
  if (createdAppNameMeta) {
    appNameMeta.setAttribute('name', 'application-name');
    document.head.appendChild(appNameMeta);
  }
  const ogTitleMeta = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  const prevOgTitle = ogTitleMeta?.getAttribute('content') || '';

  document.title = fullSchoolName;
  if (themeMeta) themeMeta.setAttribute('content', safeColor);
  if (appleTitleMeta) appleTitleMeta.setAttribute('content', fullSchoolName);
  appNameMeta.setAttribute('content', fullSchoolName);
  if (ogTitleMeta) ogTitleMeta.setAttribute('content', fullSchoolName);

  return () => {
    cancelled = true;
    link.remove();
    globalDeferredPrompt = null;
    globalInstalledEventFired = false;
    document.title = prevTitle;
    if (themeMeta) themeMeta.setAttribute('content', prevThemeColor);
    if (appleTitleMeta) appleTitleMeta.setAttribute('content', prevAppleTitle);
    if (createdAppNameMeta) {
      appNameMeta.remove();
    } else {
      appNameMeta.setAttribute('content', prevAppName);
    }
    if (ogTitleMeta) ogTitleMeta.setAttribute('content', prevOgTitle);
    if (appleIconLink) appleIconLink.setAttribute('href', prevAppleIconHref);
    if (faviconLink) {
      faviconLink.setAttribute('href', prevFaviconHref);
      faviconLink.setAttribute('type', prevFaviconType);
    }
    notifyListeners();
  };
}

/**
 * Dynamically attaches the EDUGAP Owner / Platform Web App Manifest for signed-in owners
 * (Platform Owner, Platform Team, or newly signed-up school owners in onboarding) and
 * removes it on cleanup so the signed-out public landing page stays non-installable.
 */
export function setActivePlatformManifest(): () => void {
  if (typeof document === 'undefined') return () => {};

  const prevTitle = document.title;
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const prevThemeColor = themeMeta?.getAttribute('content') || '#064e3b';
  const appleTitleMeta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  const prevAppleTitle = appleTitleMeta?.getAttribute('content') || 'EDUGAP';

  document.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());

  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = '/api/public/platform-manifest';
  link.setAttribute('data-platform-manifest', 'true');
  document.head.appendChild(link);

  if (themeMeta) themeMeta.setAttribute('content', '#064e3b');
  if (appleTitleMeta) appleTitleMeta.setAttribute('content', 'EDUGAP');

  return () => {
    link.remove();
    globalDeferredPrompt = null;
    globalInstalledEventFired = false;
    document.title = prevTitle;
    if (themeMeta) themeMeta.setAttribute('content', prevThemeColor);
    if (appleTitleMeta) appleTitleMeta.setAttribute('content', prevAppleTitle);
    notifyListeners();
  };
}

export function usePWAInstall() {
  const [, forceRender] = useState(0);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectIsStandalone());
  const [device] = useState(() => detectDeviceEnvironment());

  useEffect(() => {
    initPWAInstallListener();
    const rerender = () => forceRender((n) => n + 1);
    listeners.add(rerender);

    const mq = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => setIsStandalone(detectIsStandalone());
    handleDisplayChange();

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleDisplayChange);
    }

    return () => {
      listeners.delete(rerender);
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', handleDisplayChange);
      }
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!globalDeferredPrompt) return 'unavailable';
    try {
      await globalDeferredPrompt.prompt();
      const { outcome } = await globalDeferredPrompt.userChoice;
      if (outcome === 'accepted') {
        globalInstalledEventFired = true;
        globalDeferredPrompt = null;
        notifyListeners();
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  };

  return {
    isInstallable: Boolean(globalDeferredPrompt),
    isInstalled: isStandalone || globalInstalledEventFired,
    isStandalone,
    justInstalledInBrowser: globalInstalledEventFired && !isStandalone,
    isIOS: device.isIOS,
    isAndroid: device.isAndroid,
    isInAppBrowser: device.isInAppBrowser,
    isChromiumLike: device.isChromiumLike,
    isSafari: device.isSafari,
    install,
  };
}
