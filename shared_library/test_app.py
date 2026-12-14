import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
import wave
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

from . import auth, library
from .app import LOCAL_ORIGIN, create_app

EMAIL = "teacher@example.test"
PASSWORD = "local fixture passphrase"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a++8AAAAASUVORK5CYII="
)
CARD = {"id": "apple", "mode": "learn", "labelMs": "Epal", "labelZh": "苹果",
        "visible": True, "order": 1}


def recording(sample):
    output = BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 1, 8000, 0, "NONE", "not compressed"))
        wav.writeframes(bytes([sample]) * 800)
    return output.getvalue()


def multipart(card, files):
    boundary = "EchoTapTestsBoundary"
    parts = [b'Content-Disposition: form-data; name="card"\r\n\r\n' + json.dumps(card).encode()]
    for name, (mime, data) in files.items():
        header = f'Content-Disposition: form-data; name="{name}"; filename="upload"\r\nContent-Type: {mime}\r\n\r\n'
        parts.append(header.encode() + data)
    body = b"".join(b"--" + boundary.encode() + b"\r\n" + part + b"\r\n" for part in parts)
    return body + b"--" + boundary.encode() + b"--\r\n", f"multipart/form-data; boundary={boundary}"


class EchoTapFlowTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / "library.sqlite3"
        self.app = validator(create_app(self.path))
        with closing(library.connect(self.path)) as db:
            auth.set_staff(db, EMAIL, PASSWORD)

    def request(self, path, method="GET", *, body=None, cookie=None, origin=LOCAL_ORIGIN,
                files=None, byte_range=None, client_ip="192.0.2.1", if_none_match=None):
        env = {}
        setup_testing_defaults(env)
        env.update(REQUEST_METHOD=method, PATH_INFO=path, QUERY_STRING="", REMOTE_ADDR=client_ip)
        env["wsgi.errors"] = StringIO()
        if files is not None:
            payload, env["CONTENT_TYPE"] = multipart(body, files)
        elif body is not None:
            payload = json.dumps(body).encode("utf-8")
            env["CONTENT_TYPE"] = "application/json"
        else:
            payload = b""
        env["CONTENT_LENGTH"] = str(len(payload))
        env["wsgi.input"] = BytesIO(payload)
        if cookie:
            env["HTTP_COOKIE"] = cookie
        if origin:
            env["HTTP_ORIGIN"] = origin
        if byte_range:
            env["HTTP_RANGE"] = byte_range
        if if_none_match is not None:
            env["HTTP_IF_NONE_MATCH"] = if_none_match
        result = {}

        def start_response(status, headers):
            result.update(status=int(status.split()[0]), headers=dict(headers))

        response = self.app(env, start_response)
        try:
            payload = b"".join(response)
        finally:
            response.close()
        if result["headers"].get("Content-Type", "").startswith("application/json") and payload:
            payload = json.loads(payload)
        return result["status"], result["headers"], payload

    def sign_in(self, origin=LOCAL_ORIGIN):
        status, headers, body = self.request("/api/staff/session", "POST",
                                             body={"email": EMAIL, "password": PASSWORD}, origin=origin)
        self.assertEqual((status, body), (200, {"email": EMAIL}))
        return headers["Set-Cookie"]

    def empty_draft(self, cookie):
        status, _, draft = self.request("/api/staff/backup", "POST", cookie=cookie, body={
            "schemaVersion": 1, "cards": [], "settings": library.DEFAULT_SETTINGS,
        })
        self.assertEqual(status, 200)
        self.assertEqual(draft["cards"], [])

    def test_concurrent_imports_preserve_staff_edits_and_media(self):
        cookies = [self.sign_in().split(";")[0] for _ in range(2)]
        self.empty_draft(cookies[0])
        card = {**CARD, "id": "supplied-yes", "mode": "express", "category": "quick",
                "labelMs": "Ya", "labelZh": "是"}
        path = "/api/staff/cards/" + card["id"]
        files = {"image": ("image/png", PNG), "audioMs": ("audio/wav", recording(1)),
                 "audioZh": ("audio/wav", recording(2))}
        ready = Barrier(2, timeout=5)

        def import_card(cookie):
            ready.wait()
            return self.request(path, "PUT", body=card, cookie=cookie, files=files, if_none_match="*")

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(import_card, cookies))
        self.assertCountEqual([result[0] for result in results], [200, 412])
        self.assertEqual(len(self.request("/api/staff/draft", cookie=cookies[0])[2]["cards"]), 1)

        edited = {**card, "labelMs": "Ya, boleh", "category": "actions", "order": 25}
        status, _, _ = self.request(path, "PUT", body=edited, cookie=cookies[0],
                                    files={"audioMs": ("audio/wav", recording(3))})
        self.assertEqual(status, 200)
        status, _, saved = self.request("/api/staff/publish", "POST", cookie=cookies[0])
        self.assertEqual(status, 200)
        self.assertFalse(saved["dirty"])

        # A second device prepared the original pack before the teacher edited this card.
        status, _, error = self.request(path, "PUT", body=card, cookie=cookies[1],
                                        files=files, if_none_match="*")
        self.assertEqual(status, 412)
        self.assertTrue(error["message"])
        self.assertEqual(self.request("/api/staff/draft", cookie=cookies[1])[2], saved)
        released = self.request("/api/library/latest", origin=None)[2]["cards"][0]
        self.assertEqual({key: released[key] for key in edited}, edited)
        self.assertEqual(self.request(released["audioMs"], origin=None)[2], recording(3))

        hidden = {**edited, "visible": False, "mode": "learn"}
        status, _, moved = self.request(path, "PUT", body=hidden, cookie=cookies[0], files={})
        self.assertEqual(status, 200)
        self.assertNotIn("category", moved["cards"][0])
        self.assertEqual(self.request(path, "PUT", body=card, cookie=cookies[1],
                                      files=files, if_none_match="*")[0], 412)
        self.assertEqual(self.request("/api/staff/draft", cookie=cookies[1])[2], moved)

    def test_publish_reminds_about_missing_media_until_teacher_confirms(self):
        cookie = self.sign_in().split(";")[0]
        # The starter cards have labels but no pictures or recordings yet.
        status, _, body = self.request("/api/staff/publish", "POST", cookie=cookie)
        self.assertEqual(status, 409)
        self.assertEqual(len(body["incomplete"]), len(library.DEFAULT_CARDS))
        self.assertEqual(body["incomplete"][0]["missing"], ["image", "audioMs", "audioZh"])
        self.assertEqual(self.request("/api/library/latest", origin=None)[0], 204)

        status, _, body = self.request("/api/staff/publish", "POST", cookie=cookie,
                                       body={"allowIncomplete": False})
        self.assertEqual(status, 409)

        status, _, draft = self.request("/api/staff/publish", "POST", cookie=cookie,
                                        body={"allowIncomplete": True})
        self.assertEqual(status, 200)
        self.assertEqual(draft["latestRelease"]["version"], 1)
        status, _, release = self.request("/api/library/latest", origin=None)
        self.assertEqual((status, len(release["cards"])), (200, len(library.DEFAULT_CARDS)))

    def test_supplied_express_pack_import_edit_and_publish(self):
        def import_pack():
            subprocess.run(
                [sys.executable, "-m", "shared_library", "add-express-pack"],
                cwd=Path(__file__).resolve().parent.parent,
                env={**os.environ, "ECHOTAP_DB": str(self.path)},
                check=True,
                capture_output=True,
            )

        cookie = self.sign_in().split(";")[0]
        import_pack()
        status, _, draft = self.request("/api/staff/draft", cookie=cookie)
        self.assertEqual(status, 200)
        imported = [card for card in draft["cards"] if card["id"].startswith("supplied-")]
        self.assertEqual(len(imported), 48)
        self.assertEqual(len(draft["cards"]), len(library.DEFAULT_CARDS) + 48)
        self.assertEqual({card["category"] for card in imported}, {"quick", "needs", "feelings", "actions"})
        for card in imported:
            self.assertTrue(all(card.get(field) for field in ("image", "audioMs", "audioZh")))
        self.assertEqual(self.request("/api/library/latest", origin=None)[0], 204)

        sample = next(card for card in imported if card["id"] == "supplied-want")
        status, _, _ = self.request("/api/staff/cards/supplied-want", "PUT",
                                    body={**sample, "labelMs": "Saya mahu ini"}, cookie=cookie, files={})
        self.assertEqual(status, 200)
        import_pack()
        status, _, repeated = self.request("/api/staff/draft", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertEqual(len(repeated["cards"]), len(draft["cards"]))
        sample = next(card for card in repeated["cards"] if card["id"] == "supplied-want")
        self.assertEqual(sample["labelMs"], "Saya mahu ini")
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie,
                                      body={"allowIncomplete": True})[0], 200)
        _, _, release = self.request("/api/library/latest", origin=None)
        sample = next(card for card in release["cards"] if card["id"] == "supplied-want")
        self.assertEqual(sample["labelMs"], "Saya mahu ini")
        for field, mime in (("image", "image/webp"), ("audioMs", "audio/mpeg"), ("audioZh", "audio/mpeg")):
            status, headers, data = self.request(sample[field], origin=None)
            self.assertEqual((status, headers["Content-Type"]), (200, mime))
            self.assertTrue(data)

    def test_register_with_centre_code(self):
        new = {"email": "new.teacher@example.test", "password": "a long enough password", "code": "centre-code-1"}
        self.assertEqual(self.request("/api/staff/register")[2], {"enabled": False})
        self.assertEqual(self.request("/api/staff/register", "POST", body=new)[0], 403)

        with closing(library.connect(self.path)) as db:
            auth.set_registration_code(db, "centre-code-1")
        self.assertEqual(self.request("/api/staff/register")[2], {"enabled": True})
        self.assertEqual(self.request("/api/staff/register", "POST", body={**new, "code": "wrong-code"})[0], 401)
        self.assertEqual(self.request("/api/staff/register", "POST", body={**new, "password": "short"})[0], 400)
        self.assertEqual(self.request("/api/staff/register", "POST", body=new, origin=None)[0], 403)

        status, headers, body = self.request("/api/staff/register", "POST", body=new)
        self.assertEqual((status, body), (200, {"email": new["email"]}))
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[0], 200)
        # Registering an existing teacher is refused (use a reset instead).
        self.assertEqual(self.request("/api/staff/register", "POST", body={**new, "email": EMAIL})[0], 409)

        with closing(library.connect(self.path)) as db:
            auth.set_registration_code(db, None)
        self.assertEqual(self.request("/api/staff/register", "POST",
                                      body={**new, "email": "third@example.test"})[0], 403)

    def test_teachers_add_reset_and_remove_teachers(self):
        cookie = self.sign_in().split(";")[0]
        other = "second.teacher@example.test"
        self.assertEqual(self.request("/api/staff/teachers")[0], 401)
        status, _, view = self.request("/api/staff/teachers", cookie=cookie)
        self.assertEqual((status, view["teachers"], view["me"]), (200, [EMAIL], EMAIL))

        status, _, view = self.request("/api/staff/teachers", "POST", cookie=cookie,
                                       body={"email": other, "password": "first password 123"})
        self.assertEqual((status, view["teachers"]), (200, sorted([EMAIL, other])))
        other_cookie = self.request("/api/staff/session", "POST",
                                    body={"email": other, "password": "first password 123"})[1]["Set-Cookie"].split(";")[0]

        # Resetting a password signs that teacher out everywhere.
        self.assertEqual(self.request("/api/staff/teachers", "POST", cookie=cookie,
                                      body={"email": other, "password": "second password 456"})[0], 200)
        self.assertEqual(self.request("/api/staff/draft", cookie=other_cookie)[0], 401)

        # Changing your own password keeps you signed in with a fresh session.
        status, headers, _ = self.request("/api/staff/teachers", "POST", cookie=cookie,
                                          body={"email": EMAIL, "password": "my new password 789"})
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[0], 200)

        self.assertEqual(self.request(f"/api/staff/teachers/{EMAIL}", "DELETE", cookie=cookie)[0], 400)
        status, _, view = self.request(f"/api/staff/teachers/{other}", "DELETE", cookie=cookie)
        self.assertEqual((status, view["teachers"]), (200, [EMAIL]))
        self.assertEqual(self.request(f"/api/staff/teachers/{other}", "DELETE", cookie=cookie)[0], 404)

        status, _, view = self.request("/api/staff/registration-code", "PUT", cookie=cookie,
                                       body={"code": "centre-code-2"})
        self.assertEqual((status, view["registrationEnabled"]), (200, True))
        self.assertEqual(self.request("/api/staff/registration-code", "PUT", cookie=cookie,
                                      body={"code": "short"})[0], 400)
        status, _, view = self.request("/api/staff/registration-code", "PUT", cookie=cookie, body={"code": None})
        self.assertEqual((status, view["registrationEnabled"]), (200, False))

    def test_staff_publish_and_retrieve_on_another_device(self):
        cookie = self.sign_in().split(";")[0]
        self.empty_draft(cookie)
        files = {"image": ("image/png", PNG), "audioMs": ("audio/wav", recording(128)),
                 "audioZh": ("audio/x-wav", recording(200))}
        settings = {**library.DEFAULT_SETTINGS, "defaultLanguage": "zh", "supportContact": "Centre office"}
        self.assertEqual(self.request("/api/library/latest", origin=None)[0], 204)
        self.assertEqual(self.request("/api/staff/draft")[0], 401)
        hidden = {**CARD, "id": "hidden", "visible": False}
        self.assertEqual(self.request("/api/staff/cards/hidden", "PUT", cookie=cookie,
                                      body=hidden, files={})[0], 200)
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie)[0], 400)
        self.assertEqual(self.request("/api/staff/cards/apple", "PUT", body=CARD, cookie=cookie,
                                      files={"image": ("image/png", b"wrong file")})[0], 400)
        status, _, draft = self.request("/api/staff/cards/apple", "PUT", body=CARD, cookie=cookie,
                                        files=files)
        self.assertEqual(status, 200)
        draft_image = draft["cards"][1]["image"]
        self.assertEqual(self.request(draft_image)[0], 401)
        self.assertEqual(self.request(draft_image, cookie=cookie)[2], PNG)
        self.assertEqual(self.request(draft_image.replace("/staff/", "/library/"))[0], 404)
        self.assertEqual(self.request("/api/staff/settings", "PUT", body=settings, cookie=cookie)[0], 200)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(
                lambda _: self.request("/api/staff/publish", "POST", cookie=cookie), range(2)
            ))
        self.assertEqual([result[0] for result in results], [200, 200])
        self.assertEqual([result[2]["latestRelease"]["version"] for result in results], [1, 1])
        status, headers, released = self.request("/api/library/latest", origin=None)
        self.assertEqual((status, headers["Cache-Control"]), (200, "no-store"))
        self.assertEqual((released["version"], released["settings"]), (1, settings))
        self.assertEqual([card["id"] for card in released["cards"]], ["apple"])
        card = released["cards"][0]
        self.assertEqual(card["labelZh"], CARD["labelZh"])
        self.assertEqual(self.request(card["image"], origin=None)[2], PNG)
        self.assertEqual(self.request(card["audioMs"], origin=None)[2], files["audioMs"][1])
        status, headers, partial = self.request(card["audioZh"], byte_range="bytes=0-3", origin=None)
        self.assertEqual((status, partial), (206, b"RIFF"))
        self.assertEqual(headers["Content-Range"], f"bytes 0-3/{len(files['audioZh'][1])}")
        self.assertEqual(self.request(card["audioZh"], method="HEAD", origin=None)[2], b"")
        self.assertEqual(self.request(card["audioZh"], byte_range="bytes=99999-", origin=None)[0], 416)

        changed = {**CARD, "labelMs": "Epal merah"}
        status, _, draft = self.request("/api/staff/cards/apple", "PUT", body=changed,
                                        cookie=cookie, files={"audioMs": ("audio/wav", recording(4))})
        self.assertEqual((status, draft["cards"][1]["image"]), (200, draft_image))
        self.assertEqual(self.request("/api/library/latest")[2], released)
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie)[0], 200)
        second = self.request("/api/library/latest")[2]
        self.assertEqual((second["version"], second["cards"][0]["labelMs"]), (2, "Epal merah"))
        self.assertEqual(self.request(card["audioMs"])[2], files["audioMs"][1])
        self.assertEqual(self.request(second["cards"][0]["audioMs"])[2], recording(4))
        self.app = validator(create_app(self.path))
        self.assertEqual(self.request("/api/library/latest")[2], second)

    def test_complete_library_is_downloadable_by_two_students(self):
        cookie = self.sign_in().split(";")[0]
        self.empty_draft(cookie)
        cards = [
            {**CARD, "id": f"sample-{order}", "order": order,
             "mode": "learn" if order <= 12 else "express",
             "labelMs": f"Contoh {order}", "labelZh": f"示例 {order}"}
            for order in range(1, library.CARD_LIMIT + 1)
        ]
        files = {
            "image": ("image/png", PNG),
            "audioMs": ("audio/wav", recording(128)),
            "audioZh": ("audio/wav", recording(200)),
        }
        incomplete = {key: files[key] for key in ("image", "audioMs")}
        for card in reversed(cards):
            uploads = incomplete if card == cards[-1] else files
            status, _, _ = self.request(f"/api/staff/cards/{card['id']}", "PUT",
                                        body=card, cookie=cookie, files=uploads)
            self.assertEqual(status, 200)

        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie)[0], 409)
        self.assertEqual(self.request("/api/library/latest", origin=None)[0], 204)
        self.assertEqual(self.request("/api/staff/cards/extra", "PUT", cookie=cookie,
                                      body={**CARD, "id": "extra"}, files={})[0], 400)

        last = cards[-1]
        self.assertEqual(self.request(f"/api/staff/cards/{last['id']}", "PUT", cookie=cookie,
                                      body=last, files={"audioZh": files["audioZh"]})[0], 200)
        status, _, draft = self.request("/api/staff/publish", "POST", cookie=cookie)
        self.assertEqual(status, 200)
        self.assertFalse(draft["dirty"])

        expected = None
        for student_ip in ("192.0.2.2", "192.0.2.3"):
            status, _, release = self.request("/api/library/latest", origin=None, client_ip=student_ip)
            self.assertEqual(status, 200)
            self.assertEqual(release["version"], draft["latestRelease"]["version"])
            self.assertEqual(release["settings"], draft["settings"])
            self.assertEqual([{key: card[key] for key in CARD} for card in release["cards"]], cards)
            if expected is not None:
                self.assertEqual(release, expected)
            expected = release
            for card in release["cards"]:
                for field, (mime, data) in files.items():
                    status, headers, actual = self.request(card[field], origin=None,
                                                           client_ip=student_ip)
                    self.assertEqual((status, headers["Content-Type"], actual), (200, mime, data))

    def test_backup_recovers_content_with_media(self):
        cookie = self.sign_in().split(";")[0]
        self.empty_draft(cookie)
        files = {
            "image": ("image/png", PNG),
            "audioMs": ("audio/wav", recording(128)),
            "audioZh": ("audio/wav", recording(200)),
        }
        self.assertEqual(self.request("/api/staff/cards/apple", "PUT", body=CARD, cookie=cookie,
                                      files=files)[0], 200)
        self.assertEqual(self.request("/api/staff/backup")[0], 401)
        _, _, backup = self.request("/api/staff/backup", cookie=cookie)
        self.assertTrue(backup["cards"][0]["image"].startswith("data:image/png;base64,"))
        self.assertEqual(self.request("/api/staff/cards/apple", "DELETE", cookie=cookie)[0], 200)
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[2]["cards"], [])
        status, _, restored = self.request("/api/staff/backup", "POST", body=backup, cookie=cookie)
        self.assertEqual((status, restored["dirty"], restored["latestRelease"]), (200, True, None))
        self.assertEqual(self.request(restored["cards"][0]["image"], cookie=cookie)[2], PNG)

        invalid = {**backup, "cards": [*backup["cards"],
                   {**CARD, "id": "wrong-media", "image": "https://example.test/image"}]}
        self.assertEqual(self.request("/api/staff/backup", "POST", body=invalid, cookie=cookie)[0], 400)
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[2], restored)

        recovered_db = self.path.with_name("recovered.sqlite3")
        self.app = validator(create_app(recovered_db))
        with closing(library.connect(recovered_db)) as db:
            auth.set_staff(db, EMAIL, PASSWORD)
        recovery_cookie = self.sign_in().split(";")[0]
        self.assertEqual(self.request("/api/staff/backup", "POST",
                                      body=backup, cookie=recovery_cookie)[0], 200)
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=recovery_cookie)[0], 200)
        released = self.request("/api/library/latest", origin=None)[2]["cards"][0]
        for field, (_, data) in files.items():
            self.assertEqual(self.request(released[field], origin=None)[2], data)

    def test_permissions_origin_and_session_revocation(self):
        origin = "https://echo.example.test"
        self.app = validator(create_app(self.path, origin))
        headers = self.sign_in(origin)
        self.assertTrue(headers.startswith("__Host-echotap_session="))
        for flag in ("HttpOnly", "SameSite=Strict", "Secure", "Path=/"):
            self.assertIn(flag, headers)
        cookie = headers.split(";")[0]
        self.assertEqual(self.request("/api/staff/session", cookie=cookie)[2], {"email": EMAIL})
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie, origin=None)[0], 403)
        self.assertEqual(self.request("/api/staff/publish", "POST", cookie=cookie,
                                      origin="https://other.example.test")[0], 403)
        self.assertEqual(self.request("/api/staff/publish", "POST", origin=origin)[0], 401)
        self.assertEqual(self.request("/api/staff/cards/apple", "PUT",
                                      body=CARD, files={}, origin=origin)[0], 401)
        self.assertEqual(self.request("/api/staff/session", "POST", origin=origin,
                                      body={"email": EMAIL, "password": "incorrect"})[0], 401)
        self.assertEqual(self.request("/api/staff/session", "DELETE", cookie=cookie, origin=origin)[0], 204)
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[0], 401)
        cookie = self.sign_in(origin).split(";")[0]
        with closing(library.connect(self.path)) as db:
            db.execute("DELETE FROM staff WHERE email = ?", (EMAIL,))
        self.assertEqual(self.request("/api/staff/draft", cookie=cookie)[0], 401)

    def use_student_dir(self, path):
        from . import app as app_module
        original = app_module.STUDENT_ROOT
        app_module.STUDENT_ROOT = Path(path).resolve()
        self.addCleanup(setattr, app_module, "STUDENT_ROOT", original)

    def test_built_student_app_is_served_at_root(self):
        with TemporaryDirectory() as built:
            root = Path(built)
            (root / "assets").mkdir()
            (root / "index.html").write_text('<div id="root"></div>', encoding="utf-8")
            (root / "assets" / "index-abc123.js").write_text("console.log(1)", encoding="utf-8")
            (root / "sw.js").write_text("// sw", encoding="utf-8")
            self.use_student_dir(root)

            status, headers, body = self.request("/")
            self.assertEqual((status, headers["Cache-Control"]), (200, "no-cache"))
            self.assertIn(b'id="root"', body)
            status, headers, _ = self.request("/assets/index-abc123.js")
            self.assertEqual((status, headers["Cache-Control"]), (200, "public, max-age=31536000, immutable"))
            self.assertEqual(self.request("/sw.js")[1]["Cache-Control"], "no-cache")
            self.assertIn(b'id="root"', self.request("/learn")[2])
            self.assertEqual(self.request("/missing.js")[0], 404)
            self.assertEqual(self.request("/../shared_library/auth.py")[0], 404)
            self.assertEqual(self.request("/staff-editor")[1]["Location"], "/staff-editor/")

    def test_staff_page_and_fetch_adapter_are_served(self):
        self.use_student_dir(Path(self.path).parent / "no-student-build")
        self.assertEqual(self.request("/")[1]["Location"], "/staff-editor/")
        self.assertIn(b'id="app"', self.request("/staff-editor/")[2])
        self.assertIn(b'"/api/library/latest"', self.request("/staff-editor/src/api.js")[2])
        self.assertEqual(self.request("/staff-editor/../shared_library/auth.py")[0], 404)


if __name__ == "__main__":
    unittest.main()
