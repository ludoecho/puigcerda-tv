const SHELL_CACHE = "ptv-shell-v2"; // v2 : diapositiva previsió de nevades (2026-12-18)
const META_CACHE = "ptv-meta-v1";
const DATA_CACHE_PREFIX = "ptv-data-";
const BOOTSTRAP_DATA_CACHE = "ptv-data-bootstrap-v1";
const DATA_FILES = ["dades.js", "dades-fra.js", "dades-cas.js"];

const scopeUrl = self.registration.scope;
const indexUrl = new URL("index.html", scopeUrl).href;
const metaKey = new URL("__ptv_active_data_cache__", scopeUrl).href;

function canonicalDataUrl(file) {
  return new URL(file, scopeUrl).href;
}

async function activeDataCacheName() {
  const meta = await caches.open(META_CACHE);
  const response = await meta.match(metaKey);
  return response ? response.text() : "";
}

async function setActiveDataCacheName(name) {
  const meta = await caches.open(META_CACHE);
  await meta.put(metaKey, new Response(name, {
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  }));
}

async function installShell() {
  const response = await fetch(indexUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("index download failed");
  const shell = await caches.open(SHELL_CACHE);
  await Promise.all([
    shell.put(indexUrl, response.clone()),
    shell.put(scopeUrl, response.clone())
  ]);
}

async function installBootstrapData() {
  if (await activeDataCacheName()) return;
  const responses = await Promise.all(DATA_FILES.map(async function (file) {
    const response = await fetch(canonicalDataUrl(file), { cache: "no-store" });
    if (!response.ok) throw new Error("data download failed");
    return { file: file, response: response };
  }));
  const dataCache = await caches.open(BOOTSTRAP_DATA_CACHE);
  await Promise.all(responses.map(function (entry) {
    return dataCache.put(canonicalDataUrl(entry.file), entry.response);
  }));
  await setActiveDataCacheName(BOOTSTRAP_DATA_CACHE);
}

self.addEventListener("install", function (event) {
  event.waitUntil(Promise.all([installShell(), installBootstrapData()]).then(function () {
    return self.skipWaiting();
  }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (name) {
      return name.indexOf("ptv-shell-") === 0 && name !== SHELL_CACHE;
    }).map(function (name) { return caches.delete(name); }));
  }).then(function () { return self.clients.claim(); }));
});

async function cachedIndex() {
  const shell = await caches.open(SHELL_CACHE);
  return (await shell.match(indexUrl)) || (await shell.match(scopeUrl));
}

async function cachedData(file) {
  const cacheName = await activeDataCacheName();
  if (!cacheName) return null;
  const dataCache = await caches.open(cacheName);
  return dataCache.match(canonicalDataUrl(file));
}

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;

  if (url.searchParams.has("ptv_daily")) {
    event.respondWith(fetch(event.request));
    return;
  }

  if (event.request.mode === "navigate" || url.href === indexUrl || url.href === scopeUrl) {
    event.respondWith(cachedIndex().then(function (response) {
      return response || fetch(event.request);
    }));
    return;
  }

  const dataFile = DATA_FILES.find(function (file) { return url.pathname.endsWith("/" + file); });
  if (dataFile) {
    event.respondWith(cachedData(dataFile).then(function (response) {
      return response || fetch(event.request);
    }));
  }
});
