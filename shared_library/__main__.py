import argparse
from contextlib import closing
import getpass
import os
from pathlib import Path
from wsgiref.simple_server import make_server

from . import auth, card_pack, library
from .app import LOCAL_ORIGIN, create_app, database_path


def main():
    parser = argparse.ArgumentParser(description="EchoTap shared library")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve", help="Run the editor and API locally on port 8000")
    add = commands.add_parser("set-staff", help="Add staff or reset their password and sessions")
    add.add_argument("email")
    revoke = commands.add_parser("revoke-staff", help="Remove staff access and invalidate their sessions")
    revoke.add_argument("email")
    commands.add_parser("set-register-code",
                        help="Set the centre code that lets new teachers register (if everyone is locked out)")
    commands.add_parser("disable-register", help="Turn off teacher registration")
    commands.add_parser("add-express-pack", help="Add the supplied Express cards to the existing draft")
    backup = commands.add_parser("backup-db", help="Create a private SQLite snapshot for full server recovery")
    backup.add_argument("destination", type=Path)
    args = parser.parse_args()

    path = database_path()
    if args.command == "serve":
        with make_server("127.0.0.1", 8000, create_app(path, LOCAL_ORIGIN)) as server:
            print(f"EchoTap is available at {LOCAL_ORIGIN}/staff-editor/", flush=True)
            server.serve_forever()
        return
    if args.command == "add-express-pack":
        if not path.is_file():
            parser.error("The library database does not exist. Set ECHOTAP_DB to the web app's database file.")
        with closing(library.connect(path)) as db, library.transaction(db, write=True):
            added = card_pack.add_supplied_express(db)
        print(f"Added {added} supplied Express cards to the draft. Review it before publishing.")
        return
    if args.command == "backup-db":
        if not path.is_file():
            parser.error("The library database does not exist.")
        # Exclusive creation prevents overwriting an existing backup.
        os.close(os.open(args.destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
        try:
            with closing(library.connect(path)) as source, closing(library.connect(args.destination)) as target:
                source.backup(target)
        except BaseException:
            args.destination.unlink()
            raise
        print("Database backup saved.")
        return

    if args.command in ("set-register-code", "disable-register"):
        library.initialize(path)
        with closing(library.connect(path)) as db:
            if args.command == "disable-register":
                auth.set_registration_code(db, None)
                print("Teacher registration is turned off.")
                return
            code = getpass.getpass("Centre registration code: ")
            if not auth.valid_code(code):
                parser.error("Use a registration code of 8 to 128 characters.")
            if code != getpass.getpass("Confirm code: "):
                parser.error("Codes did not match.")
            auth.set_registration_code(db, code)
            print("Teacher registration is on. Share the code only with the centre.")
        return

    email = auth.normalize_email(args.email)
    if not email:
        parser.error("Enter a valid staff email.")
    library.initialize(path)
    with closing(library.connect(path)) as db:
        if args.command == "set-staff":
            password = getpass.getpass("Staff password: ")
            if not 12 <= len(password) <= 256:
                parser.error("Use a password of 12 to 256 characters.")
            if password != getpass.getpass("Confirm password: "):
                parser.error("Passwords did not match.")
            auth.set_staff(db, email, password)
            print(f"Staff access configured for {email}.")
        else:
            db.execute("DELETE FROM staff WHERE email = ?", (email,))
            print(f"Staff access revoked for {email}.")


if __name__ == "__main__":
    main()
