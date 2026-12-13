const CACHE_NAME = 'lumen-v65';
const DATA_CACHE = 'lumen-data-v7';

const APP_SHELL = [
    './',
    './index.html',
    './subject.html',
    './mcq.html',
    './cq.html',
    './board-select.html',
    './admin.html',
    './generate.html',
    './exam.html',
    './style.css',
    './app.js',
    './subject.js',
    './mcq.js',
    './cq.js',
    './board-select.js',
    './generate.js',
    './exam.js',
    './mover.html',
    './mover.js',
    './sw-register.js',
    './manifest.json',
    './app-icon.jpeg',
    './icon-192.png',
    './icon-512.png',
    './utils.js',
    './data/meta.json'
];

const CDN_URLS = [
    'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;700&display=swap',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css',
    'https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.js',
    'https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/contrib/auto-render.min.js'
];

const CDN_PREFIXES = [
    'https://fonts.googleapis.com/',
    'https://fonts.gstatic.com/',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/',
    'https://cdn.jsdelivr.net/npm/katex@'
];

function stripQuery(urlStr) {
    try {
        return new URL(urlStr).origin + new URL(urlStr).pathname;
    } catch {
        const idx = urlStr.indexOf('?');
        return idx !== -1 ? urlStr.substring(0, idx) : urlStr;
    }
}

function isDataRequest(url) {
    return url.includes('/data/');
}

function isCDN(url) {
    return CDN_PREFIXES.some(prefix => url.startsWith(prefix));
}

self.addEventListener('message', event => {
    if (!event.data) return;
    const { type, url, urls } = event.data;
    if (type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    if (type === 'CACHE_DATA' && Array.isArray(urls)) {
        caches.open(DATA_CACHE).then(cache =>
            Promise.allSettled(urls.map(u =>
                fetch(u).then(r => { if (r.ok) cache.put(stripQuery(u), r.clone()); }).catch(() => {})
            ))
        );
    }
    if (type === 'DELETE_CACHED_DATA' && url) {
        caches.open(DATA_CACHE).then(cache => cache.delete(stripQuery(url)));
    }
});

self.addEventListener('install', event => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            return Promise.all([
                Promise.allSettled(APP_SHELL.map(u => cache.add(new Request(u, { cache: 'reload' })))),
                Promise.allSettled(CDN_URLS.map(u => cache.add(u)))
            ]).catch(err => {
                console.error('Pre-caching failed during service worker installation:', err);
            });
        })
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(names.filter(n => n !== CACHE_NAME && n !== DATA_CACHE).map(n => caches.delete(n)))
        ).then(() => self.clients.claim()).then(() => {
            self.clients.matchAll().then(clients => {
                clients.forEach(c => c.postMessage({ type: 'SW_UPDATED' }));
            });
        })
    );
});

self.addEventListener('fetch', event => {
    const reqUrl = event.request.url;

    if (isDataRequest(reqUrl)) {
        event.respondWith(
            caches.open(DATA_CACHE).then(cache =>
                cache.match(stripQuery(reqUrl)).then(cached => {
                    const fetchPromise = fetch(event.request).then(resp => {
                        if (resp.ok) {
                            cache.put(stripQuery(reqUrl), resp.clone());
                        }
                        return resp;
                    }).catch(() => cached || new Response(JSON.stringify([]), {
                        headers: { 'Content-Type': 'application/json' }
                    }));
                    if (cached) {
                        fetchPromise.catch(() => {});
                        return cached;
                    }
                    return fetchPromise;
                })
            )
        );
        return;
    }

    if (isCDN(reqUrl)) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(reqUrl).then(cached => {
                    if (cached) return cached;
                    return fetch(reqUrl).then(resp => {
                        if (resp.ok) cache.put(reqUrl, resp.clone());
                        return resp;
                    }).catch(() => new Response('', { status: 200 }));
                })
            )
        );
        return;
    }

    const clean = stripQuery(reqUrl);
    const isCodeOrDoc = event.request.mode === 'navigate' || /\.(html|css|js|json)(\?|$)/i.test(clean);

    // Network-first for HTML/CSS/JS so installed PWAs receive responsive/UI updates immediately
    if (isCodeOrDoc && event.request.method === 'GET') {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                fetch(event.request).then(resp => {
                    if (resp && resp.ok) cache.put(clean, resp.clone());
                    return resp;
                }).catch(() =>
                    cache.match(clean).then(cached => {
                        if (cached) return cached;
                        if (event.request.mode === 'navigate') return cache.match('./index.html');
                        return new Response('Offline', { status: 503 });
                    })
                )
            )
        );
        return;
    }

    event.respondWith(
        caches.open(CACHE_NAME).then(cache =>
            cache.match(clean).then(cached => {
                if (cached) return cached;
                return fetch(event.request).then(resp => {
                    if (resp.ok && event.request.method === 'GET') cache.put(clean, resp.clone());
                    return resp;
                }).catch(() => {
                    if (event.request.mode === 'navigate') return cache.match('./index.html');
                    return new Response('Offline', { status: 503 });
                });
            })
        )
    );
});
