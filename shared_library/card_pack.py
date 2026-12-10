import json
from pathlib import Path

from . import library
from .media import CARD_LIMIT, InvalidContent, media_file, store_media


PACK = Path(__file__).with_name("card_packs") / "supplied_express"
QUICK_FIRST = ("want", "dont-want", "help", "more", "stop", "yes", "no",
               "wait", "again", "finished", "please", "thanks")
PACK_MEDIA = (("image", ".webp", "image/webp"),
              ("audioMs", ".ms.mp3", "audio/mpeg"),
              ("audioZh", ".zh.mp3", "audio/mpeg"))


def add_supplied_express(db):
    """Add missing pack cards to the draft, preserving existing teacher edits."""
    cards, _, _ = library.read_draft(db)
    existing = {card["id"] for card in cards}
    entries = json.loads((PACK / "cards.json").read_text(encoding="utf-8"))
    priority = {name: index for index, name in enumerate(QUICK_FIRST)}
    entries.sort(key=lambda entry: priority.get(entry["id"], len(priority)))
    additions = []
    group_order = dict.fromkeys(library.EXPRESS_CATEGORIES, 0)
    for entry in entries:
        source = entry["id"]
        category = entry["category"]
        group_order[category] += 1
        card_id = f"supplied-{source}"
        if card_id not in existing:
            card = library.card_fields(card_id, {
                **entry, "id": card_id, "mode": "express",
                "visible": True, "order": group_order[category],
            })
            additions.append((source, card))
    if not additions:
        return 0
    if len(cards) + len(additions) > CARD_LIMIT:
        raise InvalidContent(
            f"The library can hold {CARD_LIMIT} cards. Remove some cards before adding this pack."
        )
    for source, card in additions:
        for field, suffix, mime in PACK_MEDIA:
            data = (PACK / f"{source}{suffix}").read_bytes()
            card[field] = store_media(db, media_file(field, mime, data))
        cards.append(card)
    library.write_cards(db, cards)
    return len(additions)
