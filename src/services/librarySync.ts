/**
 * Builder 4 — offline card library on each device.
 *
 * Downloads the published card set (manifest + every picture and recording) from
 * the shared library into IndexedDB, and switches to a new version only after every
 * file has arrived. If a download fails part-way, the previous complete version stays
 * active, so a device that goes offline keeps playing its last complete card set.
 */

const MANIFEST_URL = '/api/library/latest';
const DB_NAME = 'echotap-offline';
const DB_VERSION = 1;
const MEDIA_STORE = 'media';
const META_STORE = 'meta';
const ACTIVE_KEY = 'active';
const MEDIA_FIELDS = ['image', 'audioMs', 'audioZh'] as const;

export interface PublishedCard {
  id: string;
  mode: 'learn' | 'express';
  labelMs: string;
  labelZh: string;
  order: number;
  visible: boolean;
  image?: string;
  audioMs?: string;
  audioZh?: string;
  [key: string]: unknown;
}

export interface PublishedSettings {
  defaultLanguage?: 'ms' | 'zh';
  visibleCardLimit?: number;
  volume?: number;
  supportContact?: string;
}

export interface Release {
  version: number;
  publishedAt: string;
  settings: PublishedSettings;
  cards: PublishedCard[];
}

export type SyncState =
  | 'loading'      // reading the saved copy
  | 'checking'     // asking the shared library for a newer version
  | 'downloading'  // fetching a new version's pictures and recordings
  | 'up-to-date'   // the saved copy matches the latest published version
  | 'offline'      // could not reach the shared library; using the saved copy
  | 'empty';       // nothing saved yet and nothing could be downloaded

export interface SyncStatus {
  state: SyncState;
  /** Version currently saved on this device, if any. */
  version: number | null;
  /** Files downloaded so far / needed, while downloading. */
  progress?: { done: number; total: number };
  /** Short reason when the last update attempt failed. */
  error?: string;
}

/** A release whose media fields point at object URLs held on this device. */
export interface LocalRelease extends Release {
  savedAt: string;
}

type Listener = (status: SyncStatus, release: LocalRelease | null) => void;

let dbPromise: Promise<IDBDatabase> | null = null;
let active: LocalRelease | null = null;
let objectUrls: string[] = [];
let status: SyncStatus = { state: 'loading', version: null };
let inFlight: Promise<void> | null = null;
const listeners = new Set<Listener>();

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) db.createObjectStore(MEDIA_STORE);
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage transaction aborted'));
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readSaved(): Promise<{ release: Release; savedAt: string } | null> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, 'readonly');
  return (await result(tx.objectStore(META_STORE).get(ACTIVE_KEY))) ?? null;
}

async function storedMediaKeys(): Promise<Set<string>> {
  const db = await openDb();
  const tx = db.transaction(MEDIA_STORE, 'readonly');
  const keys = await result(tx.objectStore(MEDIA_STORE).getAllKeys());
  return new Set(keys.map(String));
}

function mediaRefs(release: Release): string[] {
  const refs = new Set<string>();
  for (const card of release.cards) {
    for (const field of MEDIA_FIELDS) {
      const value = card[field];
      if (typeof value === 'string' && value) refs.add(value);
    }
  }
  return [...refs];
}

function emit() {
  for (const listener of listeners) listener(status, active);
}

function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  if (next.state && next.state !== 'downloading') delete status.progress;
  emit();
}

/** Turn the saved release into one whose media fields are playable object URLs. */
async function activate(saved: { release: Release; savedAt: string }) {
  const db = await openDb();
  const tx = db.transaction(MEDIA_STORE, 'readonly');
  const store = tx.objectStore(MEDIA_STORE);
  const blobs = new Map<string, Blob>();
  await Promise.all(mediaRefs(saved.release).map(async (ref) => {
    const blob = await result(store.get(ref));
    if (blob instanceof Blob) blobs.set(ref, blob);
  }));

  const urls: string[] = [];
  const toUrl = new Map<string, string>();
  for (const [ref, blob] of blobs) {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    toUrl.set(ref, url);
  }
  const cards = saved.release.cards.map((card) => {
    const copy: PublishedCard = { ...card };
    for (const field of MEDIA_FIELDS) {
      const ref = card[field];
      // A file missing from storage is dropped rather than pointing at the network.
      if (typeof ref === 'string' && ref) copy[field] = toUrl.get(ref) ?? '';
    }
    return copy;
  });

  const previous = objectUrls;
  objectUrls = urls;
  active = { ...saved.release, cards, savedAt: saved.savedAt };
  // Release the old files after the screens have switched to the new ones.
  setTimeout(() => previous.forEach((url) => URL.revokeObjectURL(url)), 5000);
}

async function fetchManifest(): Promise<Release | null> {
  const response = await fetch(MANIFEST_URL, { credentials: 'omit', cache: 'no-store' });
  if (response.status === 204) return null;
  if (!response.ok) throw new Error(`Library returned ${response.status}`);
  const release = (await response.json()) as Release;
  if (!Number.isInteger(release?.version) || !Array.isArray(release.cards)) {
    throw new Error('Library sent an unexpected card list');
  }
  return release;
}

async function downloadAndSwitch(manifest: Release) {
  const refs = mediaRefs(manifest);
  const have = await storedMediaKeys();
  const needed = refs.filter((ref) => !have.has(ref));
  let doneCount = 0;
  setStatus({ state: 'downloading', progress: { done: 0, total: needed.length } });

  // Each file is saved as soon as it arrives. Media files never change once
  // published, so a half-finished download can resume later without redoing them,
  // and the active version is untouched until every file is present.
  const db = await openDb();
  const queue = [...needed];
  const worker = async () => {
    for (let ref = queue.shift(); ref !== undefined; ref = queue.shift()) {
      const response = await fetch(new URL(ref, location.origin), { credentials: 'omit' });
      if (!response.ok) throw new Error(`Could not download a card file (${response.status})`);
      const blob = await response.blob();
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).put(blob, ref);
      await done(tx);
      doneCount += 1;
      setStatus({ state: 'downloading', progress: { done: doneCount, total: needed.length } });
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // Every file is present: switch the active version in one step.
  const saved = { release: manifest, savedAt: new Date().toISOString() };
  const tx = db.transaction(META_STORE, 'readwrite');
  tx.objectStore(META_STORE).put(saved, ACTIVE_KEY);
  await done(tx);
  await activate(saved);
  await removeUnused(new Set(refs));
}

async function removeUnused(keep: Set<string>) {
  const db = await openDb();
  const tx = db.transaction(MEDIA_STORE, 'readwrite');
  const store = tx.objectStore(MEDIA_STORE);
  const keys = await result(store.getAllKeys());
  for (const key of keys) if (!keep.has(String(key))) store.delete(key);
  await done(tx);
}

/**
 * Ask the shared library for the latest published version and download it if it
 * differs from the saved one. Any different version counts as new, so a library
 * restored to an older version still reaches the devices.
 */
export function checkForUpdate(): Promise<void> {
  inFlight ??= (async () => {
    // Quick background checks stay silent when a saved copy is already showing.
    if (!active) setStatus({ state: 'checking', error: undefined });
    try {
      const manifest = await fetchManifest();
      if (!manifest) {
        // Reached the library, but teachers have not published anything yet.
        setStatus({ state: 'up-to-date', version: active?.version ?? null });
        return;
      }
      if (active?.version !== manifest.version) await downloadAndSwitch(manifest);
      setStatus({ state: 'up-to-date', version: active?.version ?? null });
    } catch (error) {
      setStatus({
        state: active ? 'offline' : 'empty',
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

let started = false;

/**
 * Load the saved card set immediately, then check for updates now, whenever the
 * device reconnects, and whenever the app comes back to the foreground.
 * Returns an unsubscribe function.
 */
export function startLibrarySync(listener: Listener): () => void {
  listeners.add(listener);
  listener(status, active);
  if (!started) {
    started = true;
    void (async () => {
      // Ask the browser not to clear the saved cards when space runs low.
      try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
      try {
        const saved = await readSaved();
        if (saved) {
          await activate(saved);
          setStatus({ state: 'up-to-date', version: saved.release.version });
        }
      } catch (error) {
        setStatus({ error: error instanceof Error ? error.message : String(error) });
      }
      await checkForUpdate();
    })();
    window.addEventListener('online', () => void checkForUpdate());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void checkForUpdate();
    });
  }
  return () => listeners.delete(listener);
}
