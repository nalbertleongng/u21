/* 更新21 PWA — Service Worker v10（2026-12-15，倒數每日小禮物 15 張插畫彈出卡片）
   平台規則：裸靜態資源 403，所有同源資源必須帶 sharecode；本 SW 會自動補上。
   離線外殼：App 主檔 + S1 共享設定 + 封面 + Day1 兩圖卡 + favicon + icons + manifest。
   策略（v4 加速首次之後的載入）：
     - 導航／首頁 index.html：stale-while-revalidate — 有快取即刻顯示（第 2 次起秒開，
       唔使再等 368KB 從網絡慢慢落），同時背景靜默抓新版更新快取；下次開就用新版。
       首次造訪／快取未建立仍走網絡（呢次躲唔到，但只會發生一次）。
     - daily.json（共享設定）：維持 network-first，確保同工改嘅直播設定即時生效（檔案得 784B）。
     - 其餘同源靜態：cache-first，miss 時網絡回填。
   跨域（123health mp3 / Google Fonts / YouTube / FB）一律不攔截。
   注意：sharecode 寫死兩處（本檔 SHARE 常數 + manifest.webmanifest），將來換碼要同步改。 */
const SHARE = 'W6AZEGXQPG';
const CACHE = 'u21-v57-20261223';
const BASE = self.location.href;

const abs = (p) => new URL(p, BASE).href;
const SHELL = [
  './?sharecode=' + SHARE,
  './index.html?sharecode=' + SHARE,
  './daily.json?sharecode=' + SHARE,
  './manifest.webmanifest?sharecode=' + SHARE,
  './assets/rcc-icon.png?sharecode=' + SHARE,
  './assets/cover-2027-v4.jpg?sharecode=' + SHARE,
  './assets/cards/day-01-a.webp?sharecode=' + SHARE,
  './assets/cards/day-01-b.webp?sharecode=' + SHARE,
  './icons/icon-192.png?sharecode=' + SHARE,
  './icons/icon-512.png?sharecode=' + SHARE,
  './icons/icon-maskable-512.png?sharecode=' + SHARE,
  /* 15 張每日小禮物插圖＋節日加碼插圖（冬至／平安夜／聖誕／新年）：預緩存後點開即秒出 */
  ...Array.from({ length: 15 }, (_, i) => './assets/gifts/gift-' + String(i + 1).padStart(2, '0') + '.webp?sharecode=' + SHARE),
  './assets/gifts/gift-03-bonus.webp?sharecode=' + SHARE,
  './assets/gifts/gift-05-bonus.webp?sharecode=' + SHARE,
  './assets/gifts/gift-06-bonus.webp?sharecode=' + SHARE,
  './assets/gifts/gift-13-bonus.webp?sharecode=' + SHARE
].map(abs);

const NAV_KEY = abs('./index.html?sharecode=' + SHARE);
const DAILY_KEY = abs('./daily.json?sharecode=' + SHARE);

/* 同源請求補 sharecode；跨域回 null 交還瀏覽器 */
function normalize(req) {
  let u;
  try { u = new URL(req.url); } catch (e) { return null; }
  if (u.origin !== self.location.origin) return null;
  if (!u.searchParams.has('sharecode')) u.searchParams.set('sharecode', SHARE);
  return u.href;
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = normalize(req);
  if (!url) return;

  const reqPath = new URL(url).pathname;
  const isIndexPath = reqPath === '/' || reqPath.endsWith('/index.html');
  const isNav = req.mode === 'navigate' && isIndexPath;
  const isDaily = reqPath.replace(/\/$/, '') === new URL(DAILY_KEY).pathname.replace(/\/$/, '');

  /* 非首頁 HTML（如測試頁或文件頁）直接走網絡，唔覆寫 NAV_KEY */
  if (req.mode === 'navigate' && !isIndexPath) {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  /* 導航／首頁：stale-while-revalidate
     有快取 → 即刻回快取（秒開，唔使等 368KB），背景靜默抓新版存快取；
     無快取（首次）→ 等網絡，離線則回落快取（如有）。 */
  if (isNav) {
    e.respondWith(
      caches.match(NAV_KEY).then((cached) => {
        const network = fetch(url, { cache: 'no-store' })
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(NAV_KEY, copy));
            }
            return res;
          });
        /* 有快取：即刻顯示，背景更新（更新失敗就算，唔影響顯示） */
        if (cached) {
          e.waitUntil(network.catch(() => null));
          return cached;
        }
        /* 無快取：首次，等網絡；離線則空手而回交瀏覽器 */
        return network.catch(() => caches.match(NAV_KEY));
      })
    );
    return;
  }

  /* S1 共享設定（daily.json）：network-first，確保同工改設定即時生效 */
  if (isDaily) {
    e.respondWith(
      fetch(url, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(DAILY_KEY, copy));
          }
          return res;
        })
        .catch(() => caches.match(DAILY_KEY))
    );
    return;
  }

  /* 其餘同源靜態資源：cache-first，miss 時網路回填 */
  e.respondWith(
    caches.match(url).then((cached) => {
      if (cached) return cached;
      return fetch(url).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(url, copy));
        }
        return res;
      });
    })
  );
});
