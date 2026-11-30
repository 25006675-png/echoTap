import hashlib
import hmac
from http.cookies import CookieError, SimpleCookie
import re
import secrets
import time

from .library import transaction

LIFETIME = 12 * 60 * 60
LOGIN_WINDOW = 15 * 60
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


def normalize_email(value):
    if isinstance(value, str):
        value = value.strip().lower()
        if len(value) <= 254 and EMAIL.fullmatch(value):
            return value
    return None


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 600_000)


def set_staff(db, email, password):
    salt = secrets.token_bytes(16)
    digest = password_hash(password, salt)
    with transaction(db, write=True):
        db.execute(
            "INSERT INTO staff(email, salt, password_hash) VALUES (?, ?, ?) "
            "ON CONFLICT(email) DO UPDATE SET salt = excluded.salt, password_hash = excluded.password_hash",
            (email, salt, digest),
        )
        db.execute("DELETE FROM sessions WHERE email = ?", (email,))


def token_hash(token):
    return hashlib.sha256(token.encode("ascii")).digest()


def read_token(header, name):
    cookies = SimpleCookie()
    try:
        cookies.load(header)
    except CookieError:
        return None
    cookie = cookies.get(name)
    return cookie.value if cookie and TOKEN.fullmatch(cookie.value) else None


def session_email(db, token):
    if token:
        row = db.execute("SELECT email FROM sessions WHERE token_hash = ? AND expires > ?",
                         (token_hash(token), int(time.time()))).fetchone()
        if row:
            return row["email"]
    return None


def sign_in(db, email, password, ip):
    now = int(time.time())
    with transaction(db, write=True):
        db.execute("DELETE FROM login_attempts WHERE created <= ?", (now - LOGIN_WINDOW,))
        from_ip = db.execute("SELECT count(*) FROM login_attempts WHERE ip = ?", (ip,)).fetchone()[0]
        from_account = db.execute("SELECT count(*) FROM login_attempts WHERE email = ?",
                                  (email,)).fetchone()[0]
        if from_ip >= 30 or from_account >= 8:
            return "limited", None
        db.execute("INSERT INTO login_attempts VALUES (?, ?, ?)", (email, ip, now))

    row = db.execute("SELECT salt, password_hash FROM staff WHERE email = ?", (email,)).fetchone()
    salt = row["salt"] if row else bytes(16)
    expected = row["password_hash"] if row else bytes(32)
    digest = password_hash(password, salt)
    if not hmac.compare_digest(expected, digest) or row is None:
        return "invalid", None

    token = secrets.token_urlsafe(32)
    with transaction(db, write=True):
        # A staff account could have been revoked or its password reset during hashing.
        current = db.execute("SELECT salt FROM staff WHERE email = ?", (email,)).fetchone()
        if not current or current["salt"] != salt:
            return "invalid", None
        db.execute("DELETE FROM sessions WHERE expires <= ?", (now,))
        db.execute("DELETE FROM login_attempts WHERE email = ?", (email,))
        db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (token_hash(token), email, now + LIFETIME))
    return "ok", token


def create_session(db, email):
    """Start a new signed-in session for an existing teacher. Call inside a write transaction."""
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions VALUES (?, ?, ?)",
               (token_hash(token), email, int(time.time()) + LIFETIME))
    return token


def valid_password(password):
    return isinstance(password, str) and 12 <= len(password) <= 256


# --- Centre registration code (lets new teachers register if everyone else is locked out) ---

CODE_KEY = "registration_code"


def set_registration_code(db, code):
    """Store a hashed centre code, or turn registration off when code is None."""
    with transaction(db, write=True):
        if code is None:
            db.execute("DELETE FROM config WHERE key = ?", (CODE_KEY,))
            return
        salt = secrets.token_bytes(16)
        db.execute("INSERT INTO config(key, value) VALUES (?, ?) "
                   "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                   (CODE_KEY, salt + password_hash(code, salt)))


def registration_enabled(db):
    return db.execute("SELECT 1 FROM config WHERE key = ?", (CODE_KEY,)).fetchone() is not None


def valid_code(code):
    return isinstance(code, str) and 8 <= len(code) <= 128


def _record_attempt(db, email, ip):
    """Shared limit for sign-in and registration attempts. Returns False when limited."""
    now = int(time.time())
    with transaction(db, write=True):
        db.execute("DELETE FROM login_attempts WHERE created <= ?", (now - LOGIN_WINDOW,))
        from_ip = db.execute("SELECT count(*) FROM login_attempts WHERE ip = ?", (ip,)).fetchone()[0]
        from_account = db.execute("SELECT count(*) FROM login_attempts WHERE email = ?",
                                  (email,)).fetchone()[0]
        if from_ip >= 30 or from_account >= 8:
            return False
        db.execute("INSERT INTO login_attempts VALUES (?, ?, ?)", (email, ip, now))
    return True


def register(db, email, password, code, ip):
    """Create a teacher account when the centre code matches. Returns (result, token)."""
    if not registration_enabled(db):
        return "disabled", None
    if not _record_attempt(db, "register:" + email, ip):
        return "limited", None
    row = db.execute("SELECT value FROM config WHERE key = ?", (CODE_KEY,)).fetchone()
    stored = bytes(row["value"]) if row else bytes(48)
    if not hmac.compare_digest(stored[16:], password_hash(code, stored[:16])) or row is None:
        return "invalid", None
    if db.execute("SELECT 1 FROM staff WHERE email = ?", (email,)).fetchone():
        return "exists", None
    set_staff(db, email, password)
    with transaction(db, write=True):
        return "ok", create_session(db, email)


def list_staff(db):
    return [row["email"] for row in db.execute("SELECT email FROM staff ORDER BY email")]


def remove_staff(db, email, current):
    """Remove another teacher. Refuses to remove yourself or the last teacher."""
    with transaction(db, write=True):
        if email == current:
            return "self"
        if not db.execute("SELECT 1 FROM staff WHERE email = ?", (email,)).fetchone():
            return "missing"
        db.execute("DELETE FROM sessions WHERE email = ?", (email,))
        db.execute("DELETE FROM staff WHERE email = ?", (email,))
        return "ok"


def sign_out(db, token):
    if token:
        db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))
