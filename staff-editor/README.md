# EchoTap staff editor

Builder 2's Figma-aligned EchoTap frontend for Lovely Disabled Home. The standalone demo includes the Home, Learn and Express student views and the teacher controls, card library, card review, bilingual editor, file and discard dialogs, backup and restore, and presentation simulation. Figma reference frames are on Page 1 of [the EchoTap design](https://www.figma.com/design/CloYEHLmVyHhnUfjlCxweS/Untitled?node-id=0-1).

## Run in the cloud workspace

Serve this folder with `python3 -m http.server 4173 --bind 127.0.0.1`, then open `http://127.0.0.1:4173/?demo=1`. Choose **Teacher Controls** and sign in with `demo@echotap.example` and `echotap-demo`. Add teacher-approved recordings, save cards, then choose **Publishing & account settings → Publish Changes**. Demo data stays in the browser. The sample cards have no recordings. Recordings are required on both languages for all visible cards before publishing.

Without `?demo=1`, the standalone staff view uses the same-origin staff API. Open it directly with `?staff=1`, or mount it from the app shell:

```js
import { mountStaffEditor } from "./staff-editor/src/editor.js";
import { createHttpApi } from "./staff-editor/src/api.js";

const unmount = mountStaffEditor(container, { api: createHttpApi(), onHome: showHome });
```

The student views are exported separately from `src/student.js`. Pass `getRelease` (returns `{cards, settings}`) and `openStaff` to `mountStudent(container, { getRelease, openStaff })`, and load `src/editor.css` in the app shell. The unmount functions remove their view. The standalone view uses the [shared library's published-content API](../shared_library/README.md) in live mode.

Use **Shared Settings** for volume, support contact, and sign-out. Backup export and restore work with the shared library in live mode. Restoring a backup replaces the draft. Publish it after review to update student devices. Media uploads support up to 2 MB per file.

## Import and maintain the communication cards

1. Sign in and open **Teacher Controls → Manage Cards → Import communication cards**. Confirm the import. All 50 cards are available in the Express draft with pictures and Malay and Mandarin recordings. The seven priority cards appear first in **Quick words** on a fresh import.
2. Choose **Express** and use **Picture group** to browse the collection. Use each card’s picture to preview its audio, or **Edit** to update the labels, picture, or recordings. Under **Card visibility and order**, choose the Learn or Express board, change the Express group, adjust its display order, or hide or delete the card. Lower numbers appear first.
3. Save your changes and use **Teacher Controls → Publishing & account settings → Publish Changes**. The published release is what student devices receive.

The pack uses the 48 individual picture crops from the team’s supplied reference pack, including distinct illustrations that share a label. Water and You’re Welcome have separate illustrations. The included recordings use the macOS Amira (Malay) and Tingting (Mandarin) voices. Staff can replace either recording with their own.

Importing again skips any pack card still in the draft, including hidden cards and cards edited or moved by staff. It resumes after an interrupted import. Delete a card to remove it from the draft, or hide it to keep it unavailable after another import. A later import can add a deleted pack card again.

Run the pack regression checks from the repository root with `node --test staff-editor/tests/communication-pack.test.js`.

## Staff API contract for Builder 3

| Request | Body | Result |
| --- | --- | --- |
| GET /api/staff/session | — | `{email}` or 401 |
| POST /api/staff/session | `{email,password}` | `{email}` and server session cookie |
| DELETE /api/staff/session | — | 204 |
| GET /api/staff/draft | — | Draft |
| PUT /api/staff/cards/:id | Multipart `card` JSON plus optional `image`, `audioMs`, `audioZh` files | Updated draft |
| DELETE /api/staff/cards/:id | — | Updated draft |
| PUT /api/staff/settings | Settings JSON | Updated draft |
| POST /api/staff/publish | — | Updated draft with new release |
| GET /api/staff/backup | — | Backup JSON |
| POST /api/staff/backup | Backup JSON | Updated draft |

A draft has `cards`, `settings`, `latestRelease` (null or a release summary with a `version`), and `dirty` (boolean). Each card has `id`, `mode` (`learn` or `express`), an optional Express `category` (`quick`, `needs`, `feelings`, or `actions`), `labelMs`, `labelZh`, `order` (integer), `visible` (boolean), and the picture and recording URL fields named above. New drafts may omit media fields. Existing media stay attached when replacement files are omitted. Settings are `defaultLanguage` (`ms` or `zh`), `visibleCardLimit` (1–20), `volume` (0–100), and `supportContact` (text).

The backend returns a JSON `{message}` on recoverable errors and rejects publication when there are no visible cards. It asks staff to confirm if a visible card lacks a picture or recording. Published media references are immutable. Shared backups include `schemaVersion: 1`, `cards`, and `settings`, with media embedded as base64 data URLs. See the [shared library guide](../shared_library/README.md) for hosting, staff account management, recovery, and the device download contract.


### Builder 3 deployment handoff

- Ship the 80-card `CARD_LIMIT` in `shared_library/media.py` and the Express `category` validation in `shared_library/library.py` from `feature/zhuo-lin`. The current `deploy` backend caps the draft at 20 and drops Express categories. The per-screen picture setting is independent of draft capacity.
- The editor sends `If-None-Match: *` on import PUTs. In the existing write transaction, return HTTP 412 when an import PUT targets an ID already present. Regular PUTs must still edit existing cards. The current backend ignores the header, so simultaneous imports or an import racing an edit on separate devices need this server-side check to guarantee staff edits are preserved.
