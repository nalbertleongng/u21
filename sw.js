/* 更新21 PWA — Service Worker v10（2026-12-15，倒數每日小禮物 15 張插畫彈出卡片）
   平台規則：裸靜態資源 403，所有同源資源必須帶 sharecode；本 SW 會自動補上。
   離線外殼：App 主檔 + S1 共享設定 + 封面 + Day1 兩圖卡 + favicon + icons + manifest。
   策略（v58 起改為「第一次重開就見新版」）：
     - 導航／首頁 index.html：network-first — 先抓網絡新版並更新快取，
       慢網／離線 1.5s 逾時即回快取保持秒開；首次造訪／快取未建立仍走網絡。
       （舊版 SWR 要重開兩次先換殼，已廢除。）
     - daily.json（共享設定）：維持 network-first，確保同工改嘅直播設定即時生效（檔案得 784B）。
     - 其餘同源靜態：cache-first，miss 時網絡回填。
   跨域（123health mp3 / Google Fonts / YouTube / FB）一律不攔截。
   注意：sharecode 寫死兩處（本檔 SHARE 常數 + manifest.webmanifest），將來換碼要同步改。 */
const SHARE = 'W6AZEGXQPG';
const CACHE = 'u21-v104-20261231';
const BASE = self.location.href;
const BASE_DIR = new URL('./', BASE).pathname;

const abs = (p) => new URL(p, BASE).href;
const SHELL = [
  './?sharecode=' + SHARE,
  './index.html?sharecode=' + SHARE,
  './assets/guide.html?sharecode=' + SHARE,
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
  './assets/gifts/gift-13-bonus.webp?sharecode=' + SHARE,
  /* Day 1 動態教練打氣貼圖預快取；其餘 10 張動態貼圖（每張 ~400KB）隨需快取，避免拖慢 SW 安裝 */
  './assets/stickers/coach-01.webp?v=sprite2&sharecode=' + SHARE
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
      .then((cache) => Promise.allSettled(
        SHELL.map((u) => {
          const isCore = u === NAV_KEY || u === DAILY_KEY || u === abs('./?sharecode=' + SHARE);
          return fetch(u, isCore ? { cache: 'no-store' } : undefined)
            .then((res) => (res && res.ok ? cache.put(u, res) : null));
        })
      ))
      .then(() => self.skipWaiting())
  );
});

/* 用戶撳「立即更新」時，讓 waiting 中新 SW 即刻接管 */
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }) : [])
      .then((clients) => {
        clients.forEach((c) => { try { c.postMessage({ type: 'SW_UPDATED', cache: CACHE }); } catch (err) {} });
      })
  );
});

/* Cloudflare Workers Assets 會將 /index.html 307 重導至 /；Safari/Chrome SW 禁止直接回傳 redirected Response 給 navigate，須去殼 */
function cleanNavResponse(res) {
  if (!res || !res.redirected) return res;
  return res.blob().then((body) => new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  }));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = normalize(req);
  if (!url) return;

  const reqPath = new URL(url).pathname;
  const isIndexPath = reqPath === BASE_DIR || reqPath === BASE_DIR + 'index.html' || reqPath === '/' || reqPath.endsWith('/index.html');
  const isNav = req.mode === 'navigate' && isIndexPath;
  const isDaily = reqPath.replace(/\/$/, '') === new URL(DAILY_KEY).pathname.replace(/\/$/, '');

  /* 非首頁 HTML（如使用指南、測試頁或文件頁）交還瀏覽器原生處理，避免 307 重導被 SW 攔截 */
  if (req.mode === 'navigate' && !isIndexPath) {
    return;
  }

  /* 導航／首頁：network-first（1.5s 逾時回落快取）
     目的：上線後第一次重開就見到新版，唔使好似 SWR 咁等第二次；
     慢網／離線 1.5s 內回快取保持秒開，網絡其後仍會靜默更新快取。
     無快取（首次）→ 等網絡；失敗則交還瀏覽器。 */
  if (isNav) {
    e.respondWith(
      caches.match(NAV_KEY).then((cached) => {
        const network = fetch(url, { cache: 'no-store' })
          .then((res) => cleanNavResponse(res))
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(NAV_KEY, copy));
            }
            return res;
          })
          .catch(() => cached || fetch(url).then((res) => cleanNavResponse(res)));
        if (!cached) return network;
        let timer;
        const fallback = new Promise((resolve) => {
          timer = setTimeout(() => resolve(cached), 1500);
        });
        return Promise.race([network, fallback])
          .then((res) => { clearTimeout(timer); return res; });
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
