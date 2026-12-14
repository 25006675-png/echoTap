from contextlib import closing
from email import policy
from email.parser import BytesParser
from http import HTTPStatus
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
from urllib.parse import unquote, urlsplit

from . import auth, library
from .media import BACKUP_LIMIT, FIELDS, FILE_LIMIT, InvalidContent, media_file

LOCAL_ORIGIN = "http://127.0.0.1:8000"
STATIC_ROOT = Path(__file__).resolve().parent.parent / "staff-editor"
# Builder 4: the built student app (`npm run build` writes it to dist/).
STUDENT_ROOT = Path(os.environ.get("ECHOTAP_STUDENT_DIR",
                                   Path(__file__).resolve().parent.parent / "dist")).resolve()
STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    ".json": "application/json",
    ".ico": "image/x-icon",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
}
STAFF = "/api/staff"
PUBLIC = "/api/library"
DIGEST = re.compile(r"[a-f0-9]{64}")


class RequestError(Exception):
    def __init__(self, status, message, headers=()):
        self.status = status
        self.message = message
        self.headers = headers


def json_response(value, status=200, headers=()):
    return status, [("Content-Type", "application/json; charset=utf-8"),
                    ("Cache-Control", "no-store"), *headers], json.dumps(value).encode("utf-8")


def empty_response(status=204, headers=()):
    return status, list(headers), b""


def read_body(env, limit):
    try:
        size = int(env.get("CONTENT_LENGTH") or "0")
    except ValueError:
        raise RequestError(400, "Invalid request size.")
    if size <= 0:
        raise RequestError(400, "The request body is empty.")
    if size > limit:
        raise RequestError(413, "The request is too large.")
    data = env["wsgi.input"].read(size)
    if len(data) != size:
        raise RequestError(400, "The request body is incomplete.")
    return data


def parse_json(data):
    try:
        return json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):
        raise RequestError(400, "Send a valid JSON document.")


def json_body(env, limit=16 * 1024):
    if env.get("CONTENT_TYPE", "").split(";", 1)[0].strip().lower() != "application/json":
        raise RequestError(415, "Send this request as JSON.")
    return parse_json(read_body(env, limit))


def card_form(env, card_id):
    kind = env.get("CONTENT_TYPE", "")
    if kind.split(";", 1)[0].strip().lower() != "multipart/form-data":
        raise RequestError(415, "Send cards and media as multipart form data.")
    if not kind.isascii() or any(char in kind for char in "\r\n") or len(kind) > 512:
        raise RequestError(400, "Invalid multipart content type.")
    data = read_body(env, FILE_LIMIT * len(FIELDS) + 64 * 1024)
    message = BytesParser(policy=policy.default).parsebytes(
        b"Content-Type: " + kind.encode("ascii") + b"\r\n\r\n" + data
    )
    if message.defects or not message.is_multipart():
        raise RequestError(400, "Invalid card form.")
    fields = {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if (part.defects or part.is_multipart() or part.get_content_disposition() != "form-data"
                or part.get("Content-Transfer-Encoding") is not None
                or name not in ("card", *FIELDS) or name in fields):
            raise RequestError(400, "Invalid or repeated card form field.")
        payload = part.get_payload(decode=True)
        if name == "card":
            if len(payload) > 16 * 1024 or part.get_filename() is not None:
                raise RequestError(400, "Invalid card details.")
            fields[name] = library.card_fields(card_id, parse_json(payload))
        else:
            if not part.get_filename():
                raise RequestError(400, "Choose a file for each media field you upload.")
            fields[name] = media_file(name, part.get_content_type(), payload)
    if "card" not in fields:
        raise RequestError(400, "Card details are missing.")
    return fields.pop("card"), fields


def file_response(env, content_type, data, cache):
    headers = [("Content-Type", content_type), ("Cache-Control", cache), ("Accept-Ranges", "bytes")]
    value = env.get("HTTP_RANGE")
    if not value or env.get("HTTP_IF_RANGE"):
        return 200, headers, data
    size = len(data)
    match = re.fullmatch(r"bytes=([0-9]{0,16})-([0-9]{0,16})", value)
    if match and (match[1] or match[2]):
        if match[1]:
            start = int(match[1])
            end = min(int(match[2]), size - 1) if match[2] else size - 1
        else:
            start, end = max(0, size - int(match[2])), size - 1
        if 0 <= start <= end < size:
            return 206, [*headers, ("Content-Range", f"bytes {start}-{end}/{size}")], data[start:end + 1]
    raise RequestError(416, "Requested byte range is unavailable.", (("Content-Range", f"bytes */{size}"),))


def get_media(db, env, digest, *, public):
    if not DIGEST.fullmatch(digest):
        raise RequestError(404, "Media file not found.")
    query = "SELECT mime, data FROM media WHERE id = ?"
    if public:
        query += " AND published = 1"
    row = db.execute(query, (digest,)).fetchone()
    if not row:
        raise RequestError(404, "Media file not found.")
    cache = "public, max-age=31536000, immutable" if public else "private, no-store"
    return file_response(env, row["mime"], row["data"], cache)


def static_response(env, path, method):
    if method not in ("GET", "HEAD"):
        raise RequestError(405, "Use GET or HEAD.", (("Allow", "GET, HEAD"),))
    query = env.get("QUERY_STRING", "")
    student_built = (STUDENT_ROOT / "index.html").is_file()
    if path == "/staff-editor" or (path == "/" and (not student_built or "staff=1" in query.split("&"))):
        suffix = "?" + query if query and query.isascii() and not any(c in query for c in "\r\n") else ""
        return empty_response(302, (("Location", "/staff-editor/" + suffix),
                                    ("Content-Type", "text/plain; charset=utf-8")))
    if not path.startswith("/staff-editor/"):
        if not student_built:
            raise RequestError(404, "Page not found.")
        return student_response(path)
    relative = path[len("/staff-editor/"):] or "index.html"
    target = (STATIC_ROOT / relative).resolve()
    content_type = STATIC_TYPES.get(target.suffix)
    if not content_type or STATIC_ROOT not in target.parents or not target.is_file():
        raise RequestError(404, "Page not found.")
    return 200, [("Content-Type", content_type), ("Cache-Control", "no-cache")], target.read_bytes()


def student_response(path):
    """Serve the built student app from dist/, with index.html for app pages."""
    relative = path.lstrip("/") or "index.html"
    target = (STUDENT_ROOT / relative).resolve()
    if STUDENT_ROOT not in target.parents or not target.is_file():
        if "." in Path(relative).name:
            raise RequestError(404, "Page not found.")
        target = STUDENT_ROOT / "index.html"  # Unknown page paths open the app.
    content_type = STATIC_TYPES.get(target.suffix)
    if not content_type:
        raise RequestError(404, "Page not found.")
    # Built files under /assets/ have unique names, so browsers may keep them.
    # Everything else (index.html, sw.js, manifest) must be rechecked to get updates.
    hashed = target.parent == STUDENT_ROOT / "assets"
    cache = "public, max-age=31536000, immutable" if hashed else "no-cache"
    headers = [("Content-Type", content_type), ("Cache-Control", cache)]
    if target.name == "sw.js":
        headers.append(("Service-Worker-Allowed", "/"))
    return 200, headers, target.read_bytes()


def database_path():
    return Path(os.environ.get("ECHOTAP_DB", ".echotap/library.sqlite3")).resolve()


def create_app(path=None, origin=None):
    path = path or database_path()
    origin = origin or os.environ.get("ECHOTAP_ORIGIN", LOCAL_ORIGIN)
    try:
        parts = urlsplit(origin)
        secure = (
            parts.scheme == "https" and bool(parts.hostname) and parts.username is None
            and origin == f"https://{parts.netloc}" and parts.port != 443
        )
    except ValueError:
        secure = False
    if not secure and origin != LOCAL_ORIGIN:
        raise ValueError(f"ECHOTAP_ORIGIN must be the HTTPS site origin or {LOCAL_ORIGIN} for local development.")
    cookie_name = "__Host-echotap_session" if secure else "echotap_session"
    library.initialize(path)

    def cookie(token="", age=0):
        flags = "; Secure" if secure else ""
        return ("Set-Cookie", f"{cookie_name}={token}; Max-Age={age}; Path=/; HttpOnly; SameSite=Strict{flags}")

    def staff_routes(db, env, route, method):
        if method not in ("GET", "HEAD") and env.get("HTTP_ORIGIN") != origin:
            raise RequestError(403, "Open the staff editor on the EchoTap site to make changes.")
        token = auth.read_token(env.get("HTTP_COOKIE", ""), cookie_name)

        def require_staff():
            email = auth.session_email(db, token)
            if not email:
                raise RequestError(401, "Sign in to continue.")
            return email

        def mutate(operation, *values, **options):
            with library.transaction(db, write=True):
                require_staff()
                operation(db, *values, **options)
                return json_response(library.draft_view(db))

        if route == "/session":
            if method == "POST":
                payload = json_body(env)
                email = auth.normalize_email(payload.get("email")) if isinstance(payload, dict) else None
                password = payload.get("password") if isinstance(payload, dict) else None
                if not email or not isinstance(password, str) or not 1 <= len(password) <= 256:
                    raise RequestError(400, "Enter a valid email and password.")
                try:
                    password.encode("utf-8")
                    email.encode("utf-8")
                except UnicodeError:
                    raise RequestError(400, "Enter a valid email and password.")
                result, new_token = auth.sign_in(db, email, password, env.get("REMOTE_ADDR", ""))
                if result == "limited":
                    raise RequestError(429, "Too many sign-in attempts. Try again in 15 minutes.",
                                       (("Retry-After", str(auth.LOGIN_WINDOW)),))
                if result == "invalid":
                    raise RequestError(401, "The email or password is incorrect.")
                auth.sign_out(db, token)
                return json_response({"email": email}, headers=(cookie(new_token, auth.LIFETIME),))
            if method == "DELETE":
                auth.sign_out(db, token)
                return empty_response(headers=(("Cache-Control", "no-store"), cookie()))
            if method in ("GET", "HEAD"):
                return json_response({"email": require_staff()})
            raise RequestError(405, "This session method is not supported.",
                               (("Allow", "GET, HEAD, POST, DELETE"),))

        if route == "/register":
            # Fallback for when every teacher is locked out: register with the centre code.
            if method in ("GET", "HEAD"):
                return json_response({"enabled": auth.registration_enabled(db)})
            if method != "POST":
                raise RequestError(405, "Use GET or POST.", (("Allow", "GET, HEAD, POST"),))
            payload = json_body(env)
            payload = payload if isinstance(payload, dict) else {}
            email = auth.normalize_email(payload.get("email"))
            password, code = payload.get("password"), payload.get("code")
            if not email:
                raise RequestError(400, "Enter a valid email.")
            if not auth.valid_password(password):
                raise RequestError(400, "Use a password of 12 to 256 characters.")
            if not isinstance(code, str) or not 1 <= len(code) <= 128:
                raise RequestError(400, "Enter the centre registration code.")
            result, new_token = auth.register(db, email, password, code, env.get("REMOTE_ADDR", ""))
            if result == "disabled":
                raise RequestError(403, "Registration is turned off. Ask a teacher to add you.")
            if result == "limited":
                raise RequestError(429, "Too many attempts. Try again in 15 minutes.",
                                   (("Retry-After", str(auth.LOGIN_WINDOW)),))
            if result == "invalid":
                raise RequestError(401, "The registration code is incorrect.")
            if result == "exists":
                raise RequestError(409, "This email already has an account. Sign in, or ask a teacher to reset the password.")
            auth.sign_out(db, token)
            return json_response({"email": email}, headers=(cookie(new_token, auth.LIFETIME),))

        me = require_staff()

        def teachers_view():
            return json_response({"teachers": auth.list_staff(db), "me": me,
                                  "registrationEnabled": auth.registration_enabled(db)})

        if route == "/teachers":
            if method in ("GET", "HEAD"):
                return teachers_view()
            if method == "POST":
                # Add a teacher, or reset a teacher's password (also signs out their devices).
                payload = json_body(env)
                payload = payload if isinstance(payload, dict) else {}
                email = auth.normalize_email(payload.get("email"))
                password = payload.get("password")
                if not email:
                    raise RequestError(400, "Enter a valid email.")
                if not auth.valid_password(password):
                    raise RequestError(400, "Use a password of 12 to 256 characters.")
                auth.set_staff(db, email, password)
                headers = ()
                if email == me:
                    # Changing your own password keeps this device signed in.
                    with library.transaction(db, write=True):
                        headers = (cookie(auth.create_session(db, email), auth.LIFETIME),)
                status, response_headers, body = teachers_view()
                return status, [*response_headers, *headers], body
            raise RequestError(405, "Use GET or POST.", (("Allow", "GET, HEAD, POST"),))
        if route.startswith("/teachers/") and method == "DELETE":
            email = auth.normalize_email(unquote(route[len("/teachers/"):]))
            result = auth.remove_staff(db, email, me) if email else "missing"
            if result == "self":
                raise RequestError(400, "You can't remove your own account. Ask another teacher.")
            if result == "missing":
                raise RequestError(404, "That teacher was not found.")
            return teachers_view()
        if route == "/registration-code" and method == "PUT":
            payload = json_body(env)
            code = payload.get("code") if isinstance(payload, dict) else None
            if code is not None and not auth.valid_code(code):
                raise RequestError(400, "Use a registration code of 8 to 128 characters.")
            auth.set_registration_code(db, code)
            return teachers_view()

        if route.startswith("/media/") and method in ("GET", "HEAD"):
            return get_media(db, env, route[len("/media/"):], public=False)
        if route == "/draft" and method in ("GET", "HEAD"):
            with library.transaction(db):
                return json_response(library.draft_view(db))
        if route.startswith("/cards/"):
            card_id = route[len("/cards/"):]
            if not library.ID.fullmatch(card_id):
                raise RequestError(400, "Invalid card ID.")
            if method == "PUT":
                condition = env.get("HTTP_IF_NONE_MATCH")
                if condition is not None and condition.strip() != "*":
                    raise RequestError(400, "Use If-None-Match: * to import a new card.")
                return mutate(library.save_card, *card_form(env, card_id), create_only=condition is not None)
            if method == "DELETE":
                return mutate(library.delete_card, card_id)
        if route == "/settings" and method == "PUT":
            return mutate(library.save_settings, library.settings_fields(json_body(env)))
        if route == "/publish" and method == "POST":
            # Optional JSON body {"allowIncomplete": true} after the teacher ticks the confirmation box.
            options = json_body(env) if env.get("CONTENT_LENGTH", "0") not in ("", "0") else {}
            allow = isinstance(options, dict) and options.get("allowIncomplete") is True
            return mutate(library.publish, allow)
        if route == "/backup":
            if method in ("GET", "HEAD"):
                with library.transaction(db):
                    return json_response(library.export_backup(db))
            if method == "POST":
                backup = json_body(env, BACKUP_LIMIT)
                return mutate(library.restore_backup, *library.validate_backup(backup))
        raise RequestError(404, "Staff endpoint not found.")

    def dispatch(env, method):
        location = env.get("PATH_INFO", "/")
        if not location.startswith("/api/"):
            return static_response(env, location, method)
        with closing(library.connect(path)) as db:
            if location.startswith(STAFF + "/"):
                return staff_routes(db, env, location[len(STAFF):], method)
            if method in ("GET", "HEAD"):
                if location == PUBLIC + "/latest":
                    release = library.latest_release(db)
                    if release is None:
                        return empty_response(headers=(("Cache-Control", "no-store"),))
                    return json_response(release)
                if location.startswith(PUBLIC + "/media/"):
                    return get_media(db, env, location[len(PUBLIC + "/media/"):], public=True)
        raise RequestError(404, "Library endpoint not found.")

    def application(env, start_response):
        method = env["REQUEST_METHOD"]
        try:
            status, headers, body = dispatch(env, method)
        except RequestError as error:
            status, headers, body = json_response({"message": error.message}, error.status, error.headers)
        except library.CardAlreadyExists as error:
            status, headers, body = json_response({"message": str(error)}, 412)
        except library.IncompleteCards as error:
            status, headers, body = json_response({"message": str(error), "incomplete": error.cards}, 409)
        except InvalidContent as error:
            status, headers, body = json_response({"message": str(error)}, 400)
        except sqlite3.OperationalError as error:
            if "locked" in str(error).lower():
                status, headers, body = json_response(
                    {"message": "The library is busy. Try again shortly."}, 503, (("Retry-After", "2"),)
                )
            else:
                logging.exception("EchoTap database request failed")
                status, headers, body = json_response({"message": "The library is unavailable."}, 500)
        except Exception:
            logging.exception("EchoTap request failed")
            status, headers, body = json_response({"message": "The library is unavailable."}, 500)
        headers.extend([("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "same-origin")])
        if status != 204:
            headers.append(("Content-Length", str(len(body))))
        start_response(f"{status} {HTTPStatus(status).phrase}", headers)
        return [b"" if method == "HEAD" else body]

    return application
