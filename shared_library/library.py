import base64
from contextlib import closing, contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3

from .media import (BACKUP_LIMIT, CARD_LIMIT, FIELDS, VISIBLE_CARD_LIMIT, InvalidContent,
                    media_from_backup, store_media)

ID = re.compile(r"[A-Za-z0-9_-]{1,80}")
EXPRESS_CATEGORIES = ("quick", "needs", "feelings", "actions")
DEFAULT_SETTINGS = {
    "defaultLanguage": "ms",
    "visibleCardLimit": 4,
    "volume": 100,
    "supportContact": "",
}

DEFAULT_CARDS = [
    # Learn (4 cards)
    {"id": "apple", "mode": "learn", "visible": True, "order": 1, "labelMs": "Epal", "labelZh": "苹果"},
    {"id": "air", "mode": "learn", "visible": True, "order": 2, "labelMs": "Air", "labelZh": "水"},
    {"id": "pisang", "mode": "learn", "visible": True, "order": 3, "labelMs": "Pisang", "labelZh": "香蕉"},
    {"id": "bola", "mode": "learn", "visible": True, "order": 4, "labelMs": "Bola", "labelZh": "球"},
    # Express (8 cards)
    {"id": "hungry", "mode": "express", "visible": True, "order": 1, "labelMs": "Lapar", "labelZh": "饿了"},
    {"id": "drink", "mode": "express", "visible": True, "order": 2, "labelMs": "Minum", "labelZh": "喝水"},
    {"id": "toilet", "mode": "express", "visible": True, "order": 3, "labelMs": "Tandas", "labelZh": "厕所"},
    {"id": "help", "mode": "express", "visible": True, "order": 4, "labelMs": "Tolong", "labelZh": "帮忙"},
    {"id": "tired", "mode": "express", "visible": True, "order": 5, "labelMs": "Penat", "labelZh": "累了"},
    {"id": "sad", "mode": "express", "visible": True, "order": 6, "labelMs": "Sedih", "labelZh": "伤心"},
    {"id": "angry", "mode": "express", "visible": True, "order": 7, "labelMs": "Marah", "labelZh": "生气"},
    {"id": "scared", "mode": "express", "visible": True, "order": 8, "labelMs": "Takut", "labelZh": "害怕"},
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS staff (
    email TEXT PRIMARY KEY,
    salt BLOB NOT NULL,
    password_hash BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash BLOB PRIMARY KEY,
    email TEXT NOT NULL REFERENCES staff(email) ON DELETE CASCADE,
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
    email TEXT NOT NULL,
    ip TEXT NOT NULL,
    created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draft (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    cards TEXT NOT NULL,
    settings TEXT NOT NULL,
    dirty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS releases (
    version INTEGER PRIMARY KEY,
    published_at TEXT NOT NULL,
    cards TEXT NOT NULL,
    settings TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    published INTEGER NOT NULL DEFAULT 0
);
"""


def initialize(path):
    Path(path).parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
    with closing(connect(path)) as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript(SCHEMA)
        db.execute(
            "INSERT OR IGNORE INTO draft VALUES (1, ?, ?, 1)",
            (json.dumps(DEFAULT_CARDS), json.dumps(DEFAULT_SETTINGS)),
        )


def connect(path):
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


@contextmanager
def transaction(db, *, write=False):
    db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
    with db:
        yield


def card_fields(card_id, value):
    if not isinstance(value, dict) or value.get("id") != card_id or not ID.fullmatch(card_id):
        raise InvalidContent("Invalid card ID.")
    if value.get("mode") not in ("learn", "express"):
        raise InvalidContent("Choose Learn or Express.")
    if type(value.get("visible")) is not bool:
        raise InvalidContent("Choose whether to show this card.")
    if type(value.get("order")) is not int or not 1 <= value["order"] <= 999:
        raise InvalidContent("Display order must be a whole number from 1 to 999.")
    result = {key: value[key] for key in ("id", "mode", "visible", "order")}
    category = value.get("category")
    if value["mode"] == "express" and category is not None:
        if category not in EXPRESS_CATEGORIES:
            raise InvalidContent("Choose a picture group for this Express card.")
        result["category"] = category
    for key in ("labelMs", "labelZh"):
        label = value.get(key)
        if not isinstance(label, str) or not 1 <= len(label.strip()) <= 80:
            raise InvalidContent("Enter both labels using 1 to 80 characters each.")
        result[key] = label.strip()
    return result


def settings_fields(value):
    if not isinstance(value, dict) or value.get("defaultLanguage") not in ("ms", "zh"):
        raise InvalidContent("Choose Malay or Chinese as the default language.")
    limit, volume, contact = (value.get(key) for key in
                              ("visibleCardLimit", "volume", "supportContact"))
    if type(limit) is not int or not 1 <= limit <= VISIBLE_CARD_LIMIT:
        raise InvalidContent(f"The visible card limit must be from 1 to {VISIBLE_CARD_LIMIT}.")
    if type(volume) not in (int, float) or not 0 <= volume <= 100:
        raise InvalidContent("Volume must be from 0 to 100.")
    if not isinstance(contact, str) or len(contact) > 200:
        raise InvalidContent("Use up to 200 characters for the support contact.")
    return {
        "defaultLanguage": value["defaultLanguage"], "visibleCardLimit": limit,
        "volume": volume, "supportContact": contact.strip(),
    }


def read_draft(db):
    row = db.execute("SELECT cards, settings, dirty FROM draft WHERE id = 1").fetchone()
    return json.loads(row["cards"]), json.loads(row["settings"]), bool(row["dirty"])


def release_row(db):
    return db.execute("SELECT * FROM releases ORDER BY version DESC LIMIT 1").fetchone()


def release_summary(row):
    return {"version": row["version"], "publishedAt": row["published_at"]} if row else None


def media_urls(cards, prefix):
    return [
        {key: prefix + value if key in FIELDS else value for key, value in card.items()}
        for card in cards
    ]


def draft_view(db):
    cards, settings, dirty = read_draft(db)
    return {
        "cards": media_urls(cards, "/api/staff/media/"),
        "settings": settings, "latestRelease": release_summary(release_row(db)), "dirty": dirty,
    }


def latest_release(db):
    row = release_row(db)
    if row is None:
        return None
    return {
        **release_summary(row),
        "cards": media_urls(json.loads(row["cards"]), "/api/library/media/"),
        "settings": json.loads(row["settings"]),
    }


def write_cards(db, cards):
    references = [card[key] for card in cards for key in FIELDS if key in card]
    retained = set(references)
    if retained:
        placeholders = ", ".join("?" for _ in retained)
        sizes = dict(db.execute(f"SELECT id, length(data) FROM media WHERE id IN ({placeholders})",
                                tuple(retained)))
        # An export encodes every reference, including duplicate files. Leave room for JSON metadata.
        encoded_size = sum(4 * ((sizes[ref] + 2) // 3) for ref in references)
        if encoded_size > BACKUP_LIMIT - 256 * 1024:
            raise InvalidContent("The library has too much media to restore from a backup. Use smaller files.")
    db.execute("UPDATE draft SET cards = ?, dirty = 1 WHERE id = 1", (json.dumps(cards),))
    if not retained:
        db.execute("DELETE FROM media WHERE published = 0")
        return
    placeholders = ", ".join("?" for _ in retained)
    db.execute(f"DELETE FROM media WHERE published = 0 AND id NOT IN ({placeholders})",
               tuple(retained))


class CardAlreadyExists(InvalidContent):
    """An import tried to create a card already present in the shared draft."""


def save_card(db, card, files, *, create_only=False):
    cards, _, _ = read_draft(db)
    index = next((i for i, old in enumerate(cards) if old["id"] == card["id"]), None)
    # The caller holds the write transaction through this check and the save.
    if create_only and index is not None:
        raise CardAlreadyExists("This card is already in the draft. Its current edits were kept.")
    if index is None and len(cards) >= CARD_LIMIT:
        raise InvalidContent(f"The library can hold up to {CARD_LIMIT} cards.")
    if index is not None:
        card.update({key: cards[index][key] for key in FIELDS if key in cards[index]})
    for key, file in files.items():
        card[key] = store_media(db, file)
    if index is None:
        cards.append(card)
    else:
        cards[index] = card
    write_cards(db, cards)


def delete_card(db, card_id):
    cards, _, _ = read_draft(db)
    remaining = [card for card in cards if card["id"] != card_id]
    if remaining != cards:
        write_cards(db, remaining)


def save_settings(db, settings):
    _, previous, _ = read_draft(db)
    if previous != settings:
        db.execute("UPDATE draft SET settings = ?, dirty = 1 WHERE id = 1",
                   (json.dumps(settings),))


class IncompleteCards(InvalidContent):
    """Visible cards lack a picture or recording and the teacher has not agreed to publish anyway."""

    def __init__(self, cards):
        super().__init__("Some cards are missing a picture or recording. Add them, or tick the box to publish anyway.")
        self.cards = cards


def missing_media(cards):
    return [{"id": card["id"], "labelMs": card.get("labelMs", ""), "labelZh": card.get("labelZh", ""),
             "missing": [key for key in FIELDS if not card.get(key)]}
            for card in cards if any(not card.get(key) for key in FIELDS)]


def publish(db, allow_incomplete=False):
    cards, settings, dirty = read_draft(db)
    if not dirty:
        return
    visible = sorted((card for card in cards if card["visible"]),
                     key=lambda card: (card["order"], card["id"]))
    if not visible:
        raise InvalidContent("Make at least one card visible before publishing.")
    # Teachers are reminded about cards without a picture or recording and must
    # explicitly confirm before such cards are published.
    incomplete = missing_media(visible)
    if incomplete and not allow_incomplete:
        raise IncompleteCards(incomplete)
    db.executemany("UPDATE media SET published = 1 WHERE id = ?",
                   ((card[key],) for card in visible for key in FIELDS if key in card))
    db.execute("INSERT INTO releases(published_at, cards, settings) VALUES (?, ?, ?)",
               (datetime.now(timezone.utc).isoformat(), json.dumps(visible), json.dumps(settings)))
    db.execute("UPDATE draft SET dirty = 0 WHERE id = 1")


def export_backup(db):
    cards, settings, _ = read_draft(db)

    # Inline every file into its card so the backup can be moved to a new server.
    for card in cards:
        for key in FIELDS:
            if key in card:
                row = db.execute("SELECT mime, data FROM media WHERE id = ?", (card[key],)).fetchone()
                card[key] = f"data:{row['mime']};base64," + base64.b64encode(row["data"]).decode("ascii")
    return {"schemaVersion": 1, "cards": cards, "settings": settings}


def validate_backup(value):
    if not isinstance(value, dict) or type(value.get("schemaVersion")) is not int or value["schemaVersion"] != 1:
        raise InvalidContent("Choose an EchoTap backup with schema version 1.")
    originals = value.get("cards")
    if not isinstance(originals, list) or len(originals) > CARD_LIMIT:
        raise InvalidContent(f"An EchoTap backup can contain up to {CARD_LIMIT} cards.")
    settings = settings_fields(value.get("settings"))
    cards = []
    seen = set()
    for original in originals:
        card_id = original.get("id") if isinstance(original, dict) else None
        if not isinstance(card_id, str) or card_id in seen:
            raise InvalidContent("Each card in a backup needs a unique ID.")
        seen.add(card_id)
        card = card_fields(card_id, original)
        files = {key: media_from_backup(key, original[key]) for key in FIELDS
                 if key in original and original[key] not in (None, "")}
        cards.append((card, files))
    return cards, settings


def restore_backup(db, cards, settings):
    restored = []
    for card, files in cards:
        restored.append({**card, **{key: store_media(db, file) for key, file in files.items()}})
    write_cards(db, restored)
    save_settings(db, settings)
