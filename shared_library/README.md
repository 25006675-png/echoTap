# EchoTap shared library

Builder 3 supplies the library used by the staff editor and student devices. The server keeps the draft, staff accounts, recordings, pictures, and published versions in one SQLite database. Builder 2's editor and the API run on the same origin.

## Run locally

From the repository root with Python 3.9 or newer:

```sh
python3 -m shared_library set-staff teacher@example.org
python3 -m shared_library serve
```

Enter a password when prompted, then open <http://127.0.0.1:8000/staff-editor/?staff=1>. A new library starts with 12 sample cards. Sign in and open **Manage Cards → Import communication cards** to add the 50-card Express pack. Review any missing pictures and recordings, then use **Teacher Controls → Publishing & account settings → Publish Changes**. Open <http://127.0.0.1:8000/> in a separate browser profile to check the published cards.

Set `ECHOTAP_DB` to use a different database file. The default is `.echotap/library.sqlite3`. The server owner can reset an account with `set-staff` or remove access with `revoke-staff EMAIL`. Both invalidate existing sessions for that account.

### Teacher accounts without the server console

Signed-in teachers can open **Teacher Controls → Manage Teachers** to add a teacher, reset another teacher's password (which signs them out everywhere), change their own password, or remove another teacher. Nobody can remove their own account, so at least one teacher always remains.

As a last resort, when every teacher is locked out, a **centre registration code** lets someone register from the sign-in page (**Register with the centre code**). Registration is off until a code is set, either in Manage Teachers or on the server:

```sh
python3 -m shared_library set-register-code   # prompts for the code (8–128 characters)
python3 -m shared_library disable-register
```

Only a salted hash of the code is stored. Share it only with centre staff, and change it if it may have leaked. Registration attempts share the sign-in rate limit.

```sh
python3 -m unittest -v shared_library.test_app
```

## Deploy on a shared origin

Run one application instance with a persistent local disk and put it behind an HTTPS reverse proxy. Use a supported Python release in production. Set `ECHOTAP_ORIGIN` to the browser-facing origin without a trailing slash, and set `ECHOTAP_DB` to a writable path on the persistent volume. Use a private data directory owned by the application account. Provision each approved staff member on that server before handover.

For an update to the existing PythonAnywhere site, run `npm ci` and `npm run build` from the repository root. Deploy the resulting `dist/` together with the matching `shared_library/` and `staff-editor/` from the same checkout. Keep `ECHOTAP_DB` pointed at the existing live database, then reload the web app in PythonAnywhere. Verify the student home screen and staff sign-in before importing and publishing the card pack.

For example, install a production WSGI server in the host's Python environment and run the following from the checkout. Replace the example origin and database path with the team's values.

```sh
python3 -m pip install 'waitress>=3.0.2,<4'
export ECHOTAP_ORIGIN=https://echotap.example.org
export ECHOTAP_DB=/var/lib/echotap/library.sqlite3
waitress-serve --host=127.0.0.1 --port=8000 --max-request-body-size=169869312 --call shared_library.app:create_app
```

Forward the whole site to the server, preserve the browser's `Origin` request header, and allow up to 162 MiB for the restore request through the HTTPS proxy. Regular media uploads are limited to 2 MiB per file, with up to three files per request. Staff writes require an exact origin match and an active session. Published cards and their media are readable by anyone who can reach the site. Publish approved assets and a support contact intended for that audience. [Waitress runner documentation](https://docs.pylonsproject.org/projects/waitress/en/stable/runner.html)

## Published content for Builder 4

Use the [staff editor import](../staff-editor/README.md#import-and-maintain-the-communication-cards) for the 50-card pack and its seven priority words. Repeating the import keeps existing IDs and their staff edits. The draft holds 80 cards in total. A full draft must have enough space freed before the remaining cards can be imported.

For compatibility, the hosting owner can still add the earlier 48-card pack from the deployed checkout using the same `ECHOTAP_DB` as the web app:

```sh
python3 -m shared_library add-express-pack
```

The command only adds missing IDs. If the earlier pack is already installed, the editor can add the remaining cards. Check the groups and display order before publishing because previously saved entries keep their original settings.

`GET /api/library/latest` returns `204 No Content` before the first publication. Afterwards it returns a JSON manifest with `version` (positive integer), `publishedAt` (UTC ISO-8601), `settings`, and `cards` (all visible cards, ordered by display order). The active manifest responds with `Cache-Control: no-store`.

Cards follow [the staff editor contract](../staff-editor/README.md). Express groups are `quick`, `needs`, `feelings`, and `actions`. Older cards may omit the group. A teacher can explicitly confirm publication of cards with missing media. Download each available `image`, `audioMs`, and `audioZh` URL relative to the EchoTap origin. Each points to an immutable object served without staff credentials and supports byte ranges for playback. Older published media remain readable when a new version lands, so an in-progress download can finish from its original manifest. Keep the last usable device copy until the manifest and every referenced file in the new version have downloaded successfully.

## Back up and recover content

Staff can export a JSON file from **Teacher Controls → Backup / Restore**. It includes all draft cards, even hidden ones, shared settings, and embedded pictures and recordings. Import the file on a running EchoTap instance to replace its draft. Review and publish the restored draft when it is ready for students. The current published version remains available during this process.

The hosting administrator can make a full SQLite snapshot that includes the release history and staff accounts. Store it privately off the application host.

```sh
python3 -m shared_library backup-db /private/backup/echotap.sqlite3
```

For full recovery, stop the service, save the old database and its sidecar files, restore the snapshot to a fresh path, and repoint `ECHOTAP_DB`. Clear the restored `sessions` table before starting the service so staff sign in again. If devices have already seen higher version numbers than the snapshot, coordinate the recovery with Builder 4 before bringing it back online. [SQLite online backup documentation](https://sqlite.org/backup.html)
