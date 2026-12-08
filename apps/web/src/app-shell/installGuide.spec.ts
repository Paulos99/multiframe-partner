import { describe, expect, it } from 'vitest';
import {
  bannerStorageKey,
  detectBrowser,
  dismissInstallBanner,
  guideFor,
  installMode,
  isBannerDismissed,
  isInstalledDisplay,
  shouldShowInstallBanner,
  shouldShowInstallMenu,
  type BrowserKind,
  type DismissStore,
} from './installGuide';

const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IOS_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';
const IOS_YANDEX =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 YaBrowser/24.1.0.0 Mobile/15E148 Safari/604.1';
const ANDROID_YANDEX =
  'Mozilla/5.0 (Linux; Android 13; M2101K6G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 YaBrowser/24.1.1.114.00 Mobile Safari/537.36';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.230 Mobile Safari/537.36';
const ANDROID_FIREFOX = 'Mozilla/5.0 (Android 14; Mobile; rv:121.0) Gecko/121.0 Firefox/121.0';
const ANDROID_SAMSUNG =
  'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36';

function memoryStore(initial: Record<string, string> = {}): DismissStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

describe('браузер для подсказки установки', () => {
  it('отличает Safari, Chrome и Яндекс на iPhone', () => {
    expect(detectBrowser({ ua: IOS_SAFARI })).toBe('ios-safari');
    expect(detectBrowser({ ua: IOS_CHROME })).toBe('ios-chrome');
    expect(detectBrowser({ ua: IOS_YANDEX })).toBe('ios-yandex');
  });

  it('отличает Яндекс, Chrome, Firefox и Samsung на Android', () => {
    expect(detectBrowser({ ua: ANDROID_YANDEX })).toBe('android-yandex');
    expect(detectBrowser({ ua: ANDROID_CHROME })).toBe('android-chrome');
    expect(detectBrowser({ ua: ANDROID_FIREFOX })).toBe('android-firefox');
    expect(detectBrowser({ ua: ANDROID_SAMSUNG })).toBe('android-samsung');
  });

  it('iPadOS с мультитачем считает Safari, обычный Mac — нет', () => {
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
    expect(detectBrowser({ ua: mac, platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ios-safari');
    expect(detectBrowser({ ua: mac, platform: 'MacIntel', maxTouchPoints: 0 })).toBe('other');
  });
});

describe('когда прятать установку', () => {
  it('в уже установленном приложении нет ни баннера, ни пункта', () => {
    expect(isInstalledDisplay({ standalone: true })).toBe(true);
    expect(isInstalledDisplay({ navigatorStandalone: true })).toBe(true);
    expect(isInstalledDisplay({})).toBe(false);
    expect(shouldShowInstallBanner({ installed: true, dismissed: false })).toBe(false);
    expect(shouldShowInstallMenu({ installed: true })).toBe(false);
  });

  it('«Не сейчас» прячет баннер и оставляет пункт в профиле', () => {
    expect(shouldShowInstallBanner({ installed: false, dismissed: true })).toBe(false);
    expect(shouldShowInstallMenu({ installed: false })).toBe(true);
    expect(shouldShowInstallBanner({ installed: false, dismissed: false })).toBe(true);
  });

  it('закрытие запоминается отдельно для каждого пользователя на устройстве', () => {
    const store = memoryStore();
    expect(isBannerDismissed(store, 'user-a')).toBe(false);
    dismissInstallBanner(store, 'user-a');
    expect(isBannerDismissed(store, 'user-a')).toBe(true);
    expect(isBannerDismissed(store, 'user-b')).toBe(false);
    expect(store.data.get(bannerStorageKey('user-a'))).toBe('1');
    expect(store.data.has(bannerStorageKey('user-b'))).toBe(false);
  });

  it('сломанное хранилище не считается отказом', () => {
    const broken: DismissStore = {
      getItem: () => {
        throw new Error('closed');
      },
      setItem: () => {
        throw new Error('closed');
      },
    };
    expect(isBannerDismissed(broken, 'user-a')).toBe(false);
    expect(() => dismissInstallBanner(broken, 'user-a')).not.toThrow();
  });

  it('своё окно браузера — только если событие уже есть', () => {
    expect(installMode(true)).toBe('native');
    expect(installMode(false)).toBe('guide');
  });
});

describe('тексты подсказки', () => {
  it('Safari на iPhone: поделиться и экран «Домой»', () => {
    const guide = guideFor('ios-safari');
    expect(guide.steps.map((step) => step.text).join(' ')).toMatch(/Поделиться/);
    expect(guide.steps.map((step) => step.text).join(' ')).toMatch(/На экран „Домой“/);
    expect(guide.steps[0]?.icon).toBe('share');
  });

  it('Chrome на iPhone предлагает Safari, если пункта нет', () => {
    const text = guideFor('ios-chrome').steps.map((step) => step.text).join(' ');
    expect(text).toMatch(/Поделиться/);
    expect(text).toMatch(/Safari/);
  });

  it('в текстах нет прямых кавычек, шаги идут списком', () => {
    const kinds: BrowserKind[] = [
      'ios-safari',
      'ios-chrome',
      'ios-yandex',
      'ios-other',
      'android-yandex',
      'android-chrome',
      'android-firefox',
      'android-samsung',
      'other',
    ];
    for (const kind of kinds) {
      const guide = guideFor(kind);
      const text = [guide.title, guide.lead, ...guide.steps.map((step) => step.text)].join('\n');
      expect(text, kind).not.toMatch(/["→]/);
      expect(guide.steps.length).toBeGreaterThanOrEqual(2);
      expect(guide.steps.length).toBeLessThanOrEqual(3);
    }
  });

  it('Яндекс на Android и Firefox говорят своими словами', () => {
    expect(guideFor('android-yandex').steps.map((step) => step.text).join(' ')).toMatch(/Добавить ярлык/);
    expect(guideFor('android-yandex').steps.map((step) => step.text).join(' ')).toMatch(/Установить приложение/);
    expect(guideFor('android-firefox').steps[0]?.icon).toBe('bars');
    expect(guideFor('android-firefox').steps.map((step) => step.text).join(' ')).toMatch(/три полоски/);
    expect(guideFor('android-yandex').steps[0]?.icon).toBe('menu');
    expect(guideFor('other').steps.map((step) => step.text).join(' ')).toMatch(/главный экран/);
  });
});
