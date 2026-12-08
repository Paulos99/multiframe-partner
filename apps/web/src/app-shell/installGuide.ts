/** Как поставить кабинет, если браузер не показывает своё окно установки. */

export type BrowserKind =
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-yandex'
  | 'ios-other'
  | 'android-yandex'
  | 'android-chrome'
  | 'android-firefox'
  | 'android-samsung'
  | 'other';

export type InstallEnv = {
  ua: string;
  platform?: string;
  maxTouchPoints?: number;
};

export type GuideIcon = 'share' | 'menu' | 'bars' | 'plus' | 'check';

export type GuideStep = { icon: GuideIcon; text: string };

export type InstallGuide = { title: string; lead: string; steps: GuideStep[] };

const BANNER_PREFIX = 'mf_install_banner_dismissed_v1';

export type DismissStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function bannerStorageKey(userId?: string | null): string {
  const id = (userId || '').trim();
  return id ? `${BANNER_PREFIX}:${id}` : BANNER_PREFIX;
}

export function isBannerDismissed(store: DismissStore | null | undefined, userId?: string | null): boolean {
  try {
    return store?.getItem(bannerStorageKey(userId)) === '1';
  } catch {
    return false;
  }
}

export function dismissInstallBanner(store: DismissStore | null | undefined, userId?: string | null): void {
  try {
    store?.setItem(bannerStorageKey(userId), '1');
  } catch {
    /* приватный режим: баннер скроется до перезагрузки */
  }
}

/** Уже открыто как установленное приложение. */
export function isInstalledDisplay(flags: { standalone?: boolean; navigatorStandalone?: boolean }): boolean {
  return Boolean(flags.standalone || flags.navigatorStandalone);
}

export function shouldShowInstallBanner(input: { installed: boolean; dismissed: boolean }): boolean {
  return !input.installed && !input.dismissed;
}

export function shouldShowInstallMenu(input: { installed: boolean }): boolean {
  return !input.installed;
}

/** Своё окно браузера, если событие beforeinstallprompt уже пришло. */
export function installMode(hasNativePrompt: boolean): 'native' | 'guide' {
  return hasNativePrompt ? 'native' : 'guide';
}

function isIos(env: InstallEnv): boolean {
  const ua = env.ua || '';
  const touch = env.maxTouchPoints ?? 0;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  // iPadOS 13+ представляется Macintosh. Отличить можно только по мультитачу.
  return touch > 1 && ((env.platform || '') === 'MacIntel' || /macintosh/i.test(ua));
}

export function detectBrowser(env: InstallEnv): BrowserKind {
  const ua = env.ua || '';
  if (isIos(env)) {
    if (/yabrowser/i.test(ua)) return 'ios-yandex';
    if (/crios/i.test(ua)) return 'ios-chrome';
    if (/fxios|edgios|opios|opt\//i.test(ua)) return 'ios-other';
    if (/safari/i.test(ua)) return 'ios-safari';
    return 'ios-other';
  }
  const android = /android/i.test(ua);
  if (android && /firefox|fxios/i.test(ua)) return 'android-firefox';
  if (android && /yabrowser/i.test(ua)) return 'android-yandex';
  if (/samsungbrowser/i.test(ua)) return 'android-samsung';
  if (android && /chrome|chromium/i.test(ua) && !/edg\/|edga|opr\/|opera/i.test(ua)) return 'android-chrome';
  return 'other';
}

export function readInstallEnv(): InstallEnv {
  if (typeof navigator === 'undefined') return { ua: '' };
  return {
    ua: navigator.userAgent || '',
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  };
}

export function readInstalled(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  let standalone = false;
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    standalone = false;
  }
  const navStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isInstalledDisplay({ standalone, navigatorStandalone: navStandalone });
}

export function guideFor(kind: BrowserKind): InstallGuide {
  if (kind === 'ios-safari') {
    return {
      title: 'Как установить',
      lead: 'В Safari на iPhone:',
      steps: [
        { icon: 'share', text: 'Нажмите «Поделиться» внизу.' },
        { icon: 'plus', text: 'Выберите «На экран „Домой“».' },
        { icon: 'check', text: 'Нажмите «Добавить».' },
      ],
    };
  }
  if (kind === 'ios-chrome' || kind === 'ios-yandex' || kind === 'ios-other') {
    return {
      title: 'Как установить',
      lead: 'На iPhone:',
      steps: [
        { icon: 'share', text: 'Нажмите «Поделиться» или откройте меню браузера.' },
        { icon: 'plus', text: 'Выберите «На экран „Домой“».' },
        { icon: 'share', text: 'Если такого пункта нет — откройте страницу в Safari.' },
      ],
    };
  }
  if (kind === 'android-yandex') {
    return {
      title: 'Как установить',
      lead: 'В Яндекс Браузере:',
      steps: [
        { icon: 'menu', text: 'Откройте меню (три точки) справа вверху.' },
        { icon: 'plus', text: 'Нажмите «Добавить ярлык» или «Установить приложение».' },
      ],
    };
  }
  if (kind === 'android-firefox') {
    return {
      title: 'Как установить',
      lead: 'В Firefox:',
      steps: [
        { icon: 'bars', text: 'Откройте меню браузера (три полоски).' },
        { icon: 'plus', text: 'Нажмите «Установить».' },
      ],
    };
  }
  if (kind === 'android-samsung') {
    return {
      title: 'Как установить',
      lead: 'В Samsung Internet:',
      steps: [
        { icon: 'menu', text: 'Откройте меню браузера.' },
        { icon: 'plus', text: 'Нажмите «Добавить на главный экран» или «Установить».' },
      ],
    };
  }
  return {
    title: 'Как установить',
    lead: kind === 'android-chrome' ? 'В Chrome:' : 'В этом браузере:',
    steps: [
      { icon: 'menu', text: 'Откройте меню браузера.' },
      { icon: 'plus', text: 'Выберите «Добавить на главный экран» или «Установить приложение».' },
    ],
  };
}
