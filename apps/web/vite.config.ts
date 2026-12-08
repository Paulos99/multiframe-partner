import { defineConfig, type Plugin } from 'vite';
import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { ICON_FILES, MANIFEST_ICONS } from './src/pwa/icons';
import { calculatorCacheKey, isCabinetPageNavigate, isCalculatorAsset, isCalculatorPath } from './src/pwa/offlineShell';

/** Базовый путь сайта: '/cabinet' и 'cabinet/' приводятся к '/cabinet/'. */
export function normalizeBase(raw: string | undefined): string {
  const text = String(raw || '/').trim();
  if (!text || text === '/') return '/';
  return `/${text.replace(/^\/+|\/+$/g, '')}/`;
}

const base = normalizeBase(process.env.VITE_BASE);

/** Один номер на сборку: в бандле (__BUILD_ID__) и в version.json рядом с сайтом. */
const BUILD_ID =
  (process.env.BUILD_ID || '').trim().slice(0, 40) ||
  (process.env.GITHUB_SHA || '').slice(0, 12) ||
  `local-${Date.now().toString(36)}`;

/**
 * Стенд на GitHub Pages (рабочий процесс «Deploy to GitHub Pages») скрывается от поисковиков:
 * `<meta name="robots" content="noindex,nofollow">` в index.html и 404.html и файл robots.txt.
 * В боевых сборках (метка выпуска, Docker, локальная сборка) этого нет. Принудительно: NOINDEX=1 / NOINDEX=0.
 */
const PAGES_WORKFLOW = 'Deploy to GitHub Pages';
export function isStandBuild(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NOINDEX === '1') return true;
  if (env.NOINDEX === '0') return false;
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_WORKFLOW === PAGES_WORKFLOW;
}

const NOINDEX_META = '<meta name="robots" content="noindex,nofollow" />';

export function addNoindexMeta(html: string): string {
  if (/name=["']robots["']/.test(html)) return html;
  return html.replace(/<head>/, `<head>\n    ${NOINDEX_META}`);
}

function standNoindex(): Plugin {
  let outDir = 'dist';
  return {
    name: 'mf-stand-noindex',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html) {
      return isStandBuild() ? addNoindexMeta(html) : html;
    },
    generateBundle() {
      if (!isStandBuild()) return;
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: 'User-agent: *\nDisallow: /\n' });
    },
    closeBundle() {
      if (!isStandBuild()) return;
      const file = join(outDir, '404.html');
      if (existsSync(file)) writeFileSync(file, addNoindexMeta(readFileSync(file, 'utf8')));
    },
  };
}

function buildVersionFile(): Plugin {
  return {
    name: 'mf-build-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ id: BUILD_ID }),
      });
    },
  };
}

/**
 * Ресурсы pdf.js (CMap, стандартные шрифты, wasm-декодеры, ICC) рядом с сайтом в /pdfjs/.
 * Без них PDF с невстроенными шрифтами или JPEG2000-картинками рисуется с ошибками.
 * В кэш PWA не попадают (globIgnores) — грузятся по требованию.
 */
/**
 * Уже установленный Workbox переживает Ctrl+Shift+R и в dev отдаёт старый precache.
 * В vite dev по /sw.js и /dev-sw.js отдаём worker, который сам снимает регистрацию.
 */
function devServiceWorkerKiller(): Plugin {
  const script = `self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (key) { return caches.delete(key); }));
    await self.registration.unregister();
    var clients = await self.clients.matchAll({ type: 'window' });
    await Promise.all(clients.map(function (client) { return client.navigate(client.url); }));
  })());
});
`;
  return {
    name: 'mf-dev-sw-killer',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url || '').split('?')[0] || '');
        if (path !== '/sw.js' && path !== '/dev-sw.js') return next();
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(script);
      });
    },
  };
}

function pdfjsAssets(): Plugin {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), 'node_modules/pdfjs-dist');
  const dirs = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
  const skip = (src: string) => /quickjs/i.test(src);
  let outDir = 'dist';
  return {
    name: 'mf-pdfjs-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url || '').split('?')[0] || '');
        const at = path.indexOf('/pdfjs/');
        if (at < 0) return next();
        const rel = normalize(path.slice(at + '/pdfjs/'.length));
        const top = rel.split(/[\\/]/)[0] || '';
        const file = join(root, rel);
        if (!dirs.includes(top) || rel.includes('..') || skip(file) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    closeBundle() {
      for (const dir of dirs) {
        cpSync(join(root, dir), join(outDir, 'pdfjs', dir), { recursive: true, filter: (src) => !skip(src) });
      }
    },
  };
}

/**
 * Переключатель кабинетов собирается только при VITE_CABINET_SWITCH=true.
 * Иначе модуль подменяется пустышкой: строк меню в бандле нет.
 */
function stripCabinetSwitch(): Plugin {
  const on = process.env.VITE_CABINET_SWITCH === 'true';
  return {
    name: 'mf-strip-cabinet-switch',
    enforce: 'pre',
    load(id) {
      if (on) return null;
      const path = id.split('\\').join('/');
      if (!path.includes('/cabinetSwitch/CabinetSwitcher')) return null;
      return 'export function CabinetSwitcher(){return null}\nexport default CabinetSwitcher\n';
    },
  };
}

export default defineConfig(({ command }) => ({
  base,
  define: { __BUILD_ID__: JSON.stringify(command === 'build' ? BUILD_ID : 'dev') },
  plugins: [
    stripCabinetSwitch(),
    react(),
    standNoindex(),
    buildVersionFile(),
    pdfjsAssets(),
    devServiceWorkerKiller(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      selfDestroying: process.env.VITE_DEMO_MODE === 'true',
      devOptions: { enabled: false },
      includeAssets: [
        'logo-stp.png',
        'logo-multiframe.png',
        ...Object.keys(ICON_FILES),
        'sw-sync.js',
      ],
      manifest: {
        name: 'MultiFrame · Кабинет партнёра',
        short_name: 'MF Партнёр',
        description: 'Партнёрская сеть StP MultiFrame',
        theme_color: '#01644f',
        background_color: '#f4f7f6',
        display: 'standalone',
        lang: 'ru',
        start_url: base,
        scope: base,
        icons: MANIFEST_ICONS,
      },
      workbox: {
        // Новая версия включается сразу: без ожидания закрытия вкладок и без вопросов.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Страницы (index.html) — «сеть сначала» ниже, а не из предкэша: после выкладки открывается свежая.
        navigateFallback: null,
        // Ответы API (вход, /auth/me, материалы) service worker не кэширует: он не трогает запросы чужого origin.
        globPatterns: ['**/*.{js,css,ico,png,svg,jpg,jpeg,webp,woff2,mp3}'],
        // pdf.js: воркер и декодеры большие и нужны только при открытии PDF.
        // Обучающие ролики и афиши (videos/) тоже не в предкэше: грузятся при просмотре.
        // media/ — ролик и афиша для письма партнёрам (ссылки /cabinet/media/…): тоже не в предкэше.
        globIgnores: ['videos/**', 'media/**', 'pdfjs/**', '**/pdf.worker*.mjs', '**/pdf.worker*.js'],
        importScripts: ['sw-sync.js'],
        // pdf.js (воркер, шрифты, wasm) не в precache — кладём в кэш при первом использовании,
        // чтобы PDF из офлайн-копий открывались без сети. Только свой сайт: файлы из бакета
        // (видео с Range) service worker не трогает.
        runtimeCaching: [
          {
            // Переходы по страницам кабинета: сеть первой (до 4 с), офлайн — последняя удачная копия.
            // Калькулятор кэшируется отдельно ниже: у него свой адрес и свои параметры комнаты.
            // Файлы (ролик из письма /cabinet/media/onboarding.mp4, ролики videos/) открываются напрямую из сети:
            // иначе worker положил бы видео в кэш под ключом приложения и мешал запросам Range.
            urlPattern: ({ request, url, sameOrigin }) =>
              request.mode === 'navigate' && sameOrigin && isCabinetPageNavigate(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'mf-pages-v1',
              networkTimeoutSeconds: 4,
              plugins: [
                {
                  // Один ключ на все адреса приложения (?demo=1, ?_v=…, #-маршруты): офлайн открывается эта копия.
                  cacheKeyWillBeUsed: async () => (globalThis as unknown as { registration: { scope: string } }).registration.scope,
                },
              ],
            },
          },
          {
            // Калькулятор — та же страница для любых параметров комнаты. Без сети открывается эта копия.
            urlPattern: ({ request, url, sameOrigin }) =>
              request.mode === 'navigate' && sameOrigin && isCalculatorPath(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'mf-calculator-v1',
              networkTimeoutSeconds: 4,
              plugins: [
                {
                  cacheKeyWillBeUsed: async ({ request }: { request: { url: string } }) =>
                    calculatorCacheKey(new URL(request.url)),
                },
              ],
            },
          },
          {
            // Скрипты схемы и раскладки: после первого открытия считаются без сети.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && isCalculatorAsset(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'mf-calculator-assets-v1', expiration: { maxEntries: 120 } },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && (url.pathname.includes('/pdfjs/') || /\/assets\/pdf\.worker[^/]*\.m?js$/.test(url.pathname)),
            handler: 'CacheFirst',
            options: { cacheName: 'mf-pdfjs-v1', expiration: { maxEntries: 400 } },
          },
        ],
      },
    }),
  ],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
  server: {
    port: 5174,
  },
}));
