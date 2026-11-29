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

A draft has `cards`, `settings`, `latestRelease` (null or a release summary with a `version`), and `dirty` (boolean). Each card has `id`, `mode` (`learn` or `express`), `labelMs`, `labelZh`, `order` (integer), `visible` (boolean), and the picture and recording URL fields named above. New drafts may omit media fields. Existing media stay attached when replacement files are omitted. Settings are `defaultLanguage` (`ms` or `zh`), `visibleCardLimit` (1–20), `volume` (0–100), and `supportContact` (text).

The backend returns a JSON `{message}` on recoverable errors and rejects publication when there are no visible cards or a visible card lacks a picture or either recording. Published media references are immutable. Shared backups include `schemaVersion: 1`, `cards`, and `settings`, with media embedded as base64 data URLs. See the [shared library guide](../shared_library/README.md) for hosting, staff account management, recovery, and the device download contract.
