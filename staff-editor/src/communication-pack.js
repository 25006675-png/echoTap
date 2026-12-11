const packAssets = new URL("../assets/communication-cards/", import.meta.url);

export const EXPRESS_GROUPS = [
  ["quick", "Quick words"],
  ["needs", "Needs"],
  ["feelings", "Feelings"],
  ["actions", "Actions"],
];

function asset(filename) {
  return new URL(filename, packAssets);
}

async function download(filename) {
  const response = await fetch(asset(filename));
  if (!response.ok) throw new Error("A communication pack file could not be loaded. Try again.");
  return response;
}

function recording(base64, filename) {
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  return new File([bytes], filename, { type: "audio/mp4" });
}

export async function importCommunicationPack(api, onProgress = () => {}) {
  const run = async () => {
    const manifest = await (await download("cards.json")).json();
    const cardId = entry => "supplied-" + entry.id;
    let draft = await api.getDraft();
    const existing = new Set(draft.cards.map(card => card.id));
    const missing = manifest.filter(entry => !existing.has(cardId(entry)));
    if (!missing.length) return { draft, added: 0 };

    const recordings = await (await download("recordings.json")).json();
    // Load all assets before changing the draft. If a write fails, retry skips completed cards.
    const additions = await Promise.all(missing.map(async entry => {
      const filename = entry.picture ?? entry.id + ".webp";
      const image = await (await download(filename)).blob();
      return {
        card: {
          id: cardId(entry),
          mode: "express",
          category: entry.category,
          labelMs: entry.labelMs,
          labelZh: entry.labelZh,
          order: manifest.indexOf(entry) + 1,
          visible: true,
        },
        files: {
          image: new File([image], filename, { type: filename.endsWith(".png") ? "image/png" : "image/webp" }),
          audioMs: recording(recordings[entry.id].audioMs, entry.id + ".ms.m4a"),
          audioZh: recording(recordings[entry.id].audioZh, entry.id + ".zh.m4a"),
        },
      };
    }));

    draft = await api.getDraft();
    let added = 0;
    for (const { card, files } of additions) {
      if (draft.cards.some(item => item.id === card.id)) continue;
      onProgress(added + 1, additions.length);
      try {
        draft = await api.saveCard(card, files, { createOnly: true });
        added += 1;
      } catch (error) {
        if (error.status !== 412) throw error;
        draft = await api.getDraft();
      }
    }
    return { draft, added };
  };

  // Coordinate imports in tabs on the same origin. The API precondition covers other devices.
  return globalThis.navigator?.locks
    ? navigator.locks.request("echotap-communication-pack", run)
    : run();
}
