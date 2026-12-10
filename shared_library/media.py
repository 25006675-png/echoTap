import base64
import hashlib
import re

MIB = 1024 * 1024
FILE_LIMIT = 2 * MIB
CARD_LIMIT = 80
VISIBLE_CARD_LIMIT = 20
FIELDS = ("image", "audioMs", "audioZh")
BACKUP_LIMIT = 162 * MIB


class InvalidContent(ValueError):
    pass


def media_file(field, content_type, data):
    """Accept the editor's formats and verify that the bytes match the declared type."""
    content_type = {"audio/x-wav": "audio/wav"}.get(content_type, content_type)
    if field == "image":
        signature = {
            "image/png": data.startswith(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg": data.startswith(b"\xff\xd8\xff"),
            "image/webp": data.startswith(b"RIFF") and data[8:12] == b"WEBP",
        }
    else:
        signature = {
            "audio/mpeg": data.startswith(b"ID3") or (
                len(data) >= 4 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0
            ),
            "audio/mp4": len(data) >= 16 and data[4:8] == b"ftyp",
            "audio/wav": data.startswith(b"RIFF") and data[8:12] == b"WAVE",
            "audio/webm": data.startswith(b"\x1a\x45\xdf\xa3"),
            "audio/ogg": data.startswith(b"OggS"),
        }
    if not 0 < len(data) <= FILE_LIMIT or not signature.get(content_type):
        raise InvalidContent(f"Choose a supported {field} file up to 2 MB.")
    return content_type, data


def media_from_backup(field, value):
    if not isinstance(value, str) or len(value) > 4 * ((FILE_LIMIT + 2) // 3) + 40:
        raise InvalidContent(f"The backup contains an invalid {field} file.")
    match = re.fullmatch(r"data:([a-z0-9/.-]+);base64,([A-Za-z0-9+/=]+)", value)
    if match:
        try:
            return media_file(field, match[1], base64.b64decode(match[2], validate=True))
        except ValueError:
            pass
    raise InvalidContent(f"The backup contains an invalid {field} file.")


def store_media(db, file):
    content_type, data = file
    digest = hashlib.sha256(content_type.encode() + b"\0" + data).hexdigest()
    db.execute("INSERT OR IGNORE INTO media(id, mime, data) VALUES (?, ?, ?)",
               (digest, content_type, data))
    return digest
