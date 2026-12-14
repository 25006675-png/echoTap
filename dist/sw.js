/* EchoTap service worker (Builder 4). Generated into dist/sw.js at build time.
 *
 * Saves the student app's own files so it opens without internet.
 * Card pictures and recordings are NOT handled here: src/services/librarySync.ts
 * keeps them in IndexedDB so versions switch only after a complete download.
 */
const CACHE = "echotap-app-04cbc4d58587";
const PRECACHE = [
  "/",
  "/assets/index-Dsr58L19.js",
  "/assets/index-C30tFbpj.css",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons.svg",
  "/img/apple.png",
  "/img/books.png",
  "/img/cat.png",
  "/img/drink.png",
  "/img/express.png",
  "/img/kids_cut.png",
  "/img/logo.png",
  "/img/teacher_cut.png",
  "/img/toilet.png",
  "/manifest.webmanifest",
  "/stories/asking-for-help.jpg",
  "/stories/canteen-snack.webp",
  "/stories/going-to-the-toilet.webp",
  "/stories/shopping-for-groceries.jpg",
  "/stories/taking-the-bus.jpg",
  "/stories/teacher-portrait.webp",
  "/stories/train-journey.png",
  "/voice-test.html"
];
const FONT_CACHE = "echotap-fonts";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("echotap-app-") && key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Google Fonts: use the saved copy, refresh it in the background when online.
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(caches.open(FONT_CACHE).then(async (cache) => {
      const saved = await cache.match(request);
      const fresh = fetch(request).then((response) => {
        if (response.ok || response.type === "opaque") cache.put(request, response.clone());
        return response;
      }).catch(() => saved);
      return saved ?? fresh;
    }));
    return;
  }

  if (url.origin !== self.location.origin) return;
  // The shared library and the teacher editor always need the network.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/staff-editor")) return;

  // Pages: try the network for the newest app, fall back to the saved app offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/index.html")) ?? (await caches.match("/"))),
    );
    return;
  }

  // App files have unique names per build, so the saved copy is always correct.
  event.respondWith(
    caches.match(request).then((saved) => saved ?? fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    })),
  );
});
