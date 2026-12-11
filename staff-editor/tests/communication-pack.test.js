import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { EXPRESS_GROUPS, importCommunicationPack } from "../src/communication-pack.js";

const assets = new URL("../assets/communication-cards/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("cards.json", assets), "utf8"));
const recordings = JSON.parse(await readFile(new URL("recordings.json", assets), "utf8"));
const priorities = ["toilet", "water", "yes", "no", "happy", "thanks", "welcome"];

test("the complete pack contains distinct illustrations and two valid recordings per card", async () => {
  assert.equal(manifest.length, 50);
  assert.deepEqual(manifest.slice(0, 7).map(entry => entry.id), priorities);
  assert.ok(manifest.slice(0, 7).every(entry => entry.category === "quick"));
  assert.equal(new Set(manifest.map(entry => entry.id)).size, manifest.length);
  const pictures = new Set();
  for (const { id, picture, category, labelMs, labelZh } of manifest) {
    assert.ok(EXPRESS_GROUPS.some(([value]) => value === category));
    assert.ok(labelMs.trim() && labelZh.trim());
    const bytes = await readFile(new URL(picture ?? id + ".webp", assets));
    const fingerprint = createHash("sha256").update(bytes).digest("hex");
    assert.ok(!pictures.has(fingerprint), id + " reuses an illustration");
    pictures.add(fingerprint);
    for (const field of ["audioMs", "audioZh"]) {
      const audio = Buffer.from(recordings[id][field], "base64");
      assert.equal(audio.toString("ascii", 4, 8), "ftyp");
      assert.ok(audio.length > 3000 && audio.length < 2 * 1024 * 1024);
    }
  }
});

test("import resumes after interrupted writes and keeps existing customizations", async t => {
  t.mock.method(globalThis, "fetch", async url => new Response(await readFile(url)));
  const edited = { id: "supplied-toilet", labelMs: "Ke bilik air", visible: false, order: 65 };
  const cards = [edited];
  let failOnce = true;
  let writes = 0;
  const getDraft = async () => ({ cards: structuredClone(cards) });
  const api = {
    getDraft,
    async saveCard(card, files, options) {
      assert.deepEqual(options, { createOnly: true });
      assert.ok(files.image.size && files.audioMs.size && files.audioZh.size);
      if (card.id === "supplied-yes" && failOnce) {
        failOnce = false;
        throw new Error("Connection dropped");
      }
      if (card.id === "supplied-happy") {
        cards.push({ ...card, labelMs: "Saya gembira" });
        throw Object.assign(new Error("Card already exists"), { status: 412 });
      }
      assert.ok(!cards.some(item => item.id === card.id));
      cards.push(card);
      writes += 1;
      return getDraft();
    },
  };

  await assert.rejects(importCommunicationPack(api), /Connection dropped/);
  assert.equal(writes, 1);
  const result = await importCommunicationPack(api);
  assert.equal(result.draft.cards.length, 50);
  assert.equal(result.added, 47);
  assert.deepEqual(result.draft.cards[0], edited);
  assert.equal(result.draft.cards.find(item => item.id === "supplied-happy").labelMs, "Saya gembira");
  assert.equal((await importCommunicationPack(api)).added, 0);
  assert.equal(writes, 48);
});
