import { EXPRESS_GROUPS, importCommunicationPack } from "./communication-pack.js";
import { art, cardTitle, describeMissing, escape, header, icon, mediaUrl, missingMedia, modal } from "./ui.js";
const stylesheet = new URL("./editor.css", import.meta.url).href;
const mediaFields = [
  ["image", "Picture", "image/png,image/jpeg,image/webp", "image"],
  ["audioMs", "Malay Audio", "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/webm,audio/ogg", "audio"],
  ["audioZh", "Chinese Audio", "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,audio/webm,audio/ogg", "audio"],
];

function cardPicture(card, slot) {
  return card.image === art("apple.png") ? art("apple-" + slot + ".png") : card.image;
}

/** Eye icon for the show/hide password button; crossed out while the password is visible. */
function eyeIcon(visible) {
  return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"'
    + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
    + (visible ? '<path d="M3 3l18 18"/>' : '') + '</svg>';
}

function mediaPreview(key, value) {
  const url = mediaUrl(value);
  if (!url) return '<small>' + (key === "image" ? "No picture added" : "No audio added") + '</small>';
  return key === "image" ? '<img class="preview" alt="Current card picture" src="' + escape(url) + '">'
    : '<audio controls preload="none" src="' + escape(url) + '"></audio>';
}

export function mountStaffEditor(root, { api, demo = false, onHome = () => location.assign("./") }) {
  const host = document.createElement("div");
  root.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = stylesheet;
  const app = document.createElement("div");
  app.className = "editor";
  shadow.append(style, app);

  let staff;
  let draft;
  let view = "controls";
  let category = "learn";
  let expressGroup = "";
  let busy = false;
  let disposed = false;
  // Teacher accounts: sign-in vs. register screen, and the Manage Teachers data.
  let authView = "login";
  let registrationOpen = false;
  let teachers = null;
  const previews = new Map();

  function clearPreviews() {
    for (const url of previews.values()) URL.revokeObjectURL(url);
    previews.clear();
  }

  function frame(content) {
    if (disposed) return;
    clearPreviews();
    app.innerHTML = '<p id="message" role="status" aria-live="polite"></p>' + content;
  }

  function notify(message, error = false) {
    const output = app.querySelector("#message");
    if (!output) return;
    output.textContent = message;
    output.className = error ? "error" : "notice";
  }

  function passwordField(label, name, autocomplete, extra = "") {
    return '<label>' + label + '<span class="password-field"><input name="' + name + '" type="password" autocomplete="'
      + autocomplete + '" required' + extra + '>'
      + '<button type="button" class="reveal" data-action="toggle-password" aria-label="Show password" aria-pressed="false">'
      + eyeIcon(false) + '</button></span></label>';
  }

  function render() {
    if (!staff && authView === "register") {
      frame(header("Register as a teacher", "show-login")
        + '<p class="intro">Use this if you are a centre teacher without an account. You need the centre registration code.</p>'
        + '<form data-form="register"><label>Email<input name="email" type="email" autocomplete="username" required></label>'
        + passwordField("Password (at least 12 characters)", "password", "new-password", ' minlength="12" maxlength="256"')
        + passwordField("Confirm password", "confirm", "new-password", ' minlength="12" maxlength="256"')
        + passwordField("Centre registration code", "code", "off", ' maxlength="128"')
        + '<button class="primary">Register and sign in</button></form>'
        + '<button class="secondary wide" data-action="show-login">Back to sign in</button>');
      return;
    }
    if (!staff) {
      frame(header("Staff sign-in", "home")
        + (demo ? '<p class="note">Demo login: demo@echotap.example / echotap-demo</p>' : "")
        + '<form data-form="login"><label>Email<input name="email" type="email" autocomplete="username" required></label>'
        + passwordField("Password", "password", "current-password")
        + '<button class="primary">Sign in</button></form>'
        + (registrationOpen ? '<p class="register-hint">New teacher, or everyone locked out?</p>'
          + '<button class="secondary wide" data-action="show-register">Register with the centre code</button>' : ''));
      return;
    }
    if (view === "teachers" && teachers) {
      frame(header("Manage Teachers", "controls")
        + '<p class="intro">Everyone listed here can edit and publish cards.</p>'
        + '<section><h2>Teachers</h2><ul class="teachers">' + teachers.teachers.map(email =>
          '<li><div><strong>' + escape(email) + '</strong>' + (email === teachers.me ? '<small>You</small>' : '') + '</div>'
          + '<div class="action-pair"><button class="secondary" data-action="reset-teacher" data-id="' + escape(email) + '">'
          + (email === teachers.me ? 'Change password' : 'Reset password') + '</button>'
          + (email === teachers.me ? '' : '<button class="secondary danger-text" data-action="remove-teacher" data-id="'
            + escape(email) + '">Remove</button>') + '</div></li>').join("") + '</ul></section>'
        + '<section class="box"><h2>Add a teacher</h2>'
        + '<form data-form="add-teacher"><label>Email<input name="email" type="email" autocomplete="off" required></label>'
        + passwordField("Temporary password (at least 12 characters)", "password", "new-password", ' minlength="12" maxlength="256"')
        + '<button class="primary">Add Teacher</button></form>'
        + '<small>Give the password to them in person. They can change it here after signing in.</small></section>'
        + '<section class="box"><h2>Centre registration code</h2>'
        + '<p><strong>' + (teachers.registrationEnabled ? 'On' : 'Off') + '</strong> · Lets a centre teacher register '
        + 'from the sign-in page if every teacher is locked out. Keep the code private.</p>'
        + '<form data-form="register-code">' + passwordField(teachers.registrationEnabled ? "New code" : "Code (at least 8 characters)",
          "code", "off", ' minlength="8" maxlength="128"')
        + '<button class="primary">' + (teachers.registrationEnabled ? 'Change Code' : 'Turn On Registration') + '</button></form>'
        + (teachers.registrationEnabled ? '<button class="secondary wide danger-text" data-action="disable-register">Turn Off Registration</button>' : '')
        + '</section>'
        + '<footer><button class="secondary wide" data-action="controls">Done — Return to Teacher Controls</button></footer>');
      return;
    }
    if (!draft) {
      frame('<h1>Cards unavailable</h1><button data-action="retry">Retry</button>');
      return;
    }
    if (view === "cards") {
      const cards = draft.cards.filter(card => card.mode === category
        && (category === "learn" || !expressGroup || (card.category ?? "needs") === expressGroup))
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
      const tab = (mode, name) => '<button class="tab" data-action="category" data-id="' + mode
        + '" aria-pressed="' + (category === mode) + '">' + name + (category === mode ? ' ✓' : '') + '<small>'
        + draft.cards.filter(card => card.mode === mode).length + ' cards</small></button>';
      frame(header("Manage Cards", "controls") + '<p class="intro library-intro">Choose, edit and organize your picture and audio cards.</p>'
        + '<div class="note count">Library total <strong>' + draft.cards.length + ' cards</strong></div>'
        + '<button class="secondary wide" data-action="import-pack">Import communication cards</button>'
        + '<div class="pair">' + tab("learn", "Learn") + tab("express", "Express") + '</div>'
        + (category === "express" ? '<label>Picture group<select id="express-filter">'
          + option("", "All groups", expressGroup)
          + EXPRESS_GROUPS.map(([value, label]) => option(value, label, expressGroup)).join("")
          + '</select></label>' : '')
        + (cards.length ? '' : '<p>No cards in this group.</p>')
        + '<ul class="cards">' + cards.map(card => {
          const url = mediaUrl(cardPicture(card, "thumb"));
          return '<li><button class="thumbnail" data-action="review" data-id="' + escape(card.id)
            + '" aria-label="Review ' + escape(card.labelMs) + '">' + (url ? '<img alt="" src="' + escape(url) + '">' : '—') + '</button>'
            + '<div><strong>' + escape(cardTitle(card)) + '</strong><small lang="zh">' + escape(card.labelZh) + '</small><small>'
            + (card.audioMs && card.audioZh ? 'Audio added' : 'Audio not added') + (card.visible ? '' : ' · Hidden')
            + '</small></div><button class="secondary" data-action="edit" data-id="' + escape(card.id) + '">Edit<span class="sr-only"> '
            + escape(card.labelMs) + '</span></button></li>';
        }).join("") + '</ul>'
        + '<footer><button class="primary" data-action="add">＋ &nbsp;Add ' + (category === "learn" ? 'Learning' : 'Express') + ' Card</button>'
        + '<small>Provisional content · Teacher approval required</small></footer>');
      return;
    }
    if (view === "backup") {
      frame(header("Backup & Restore", "controls") + '<div class="note backup-note">' + icon("info")
        + '<div><strong>' + (demo ? 'Stored on this device' : 'Shared content backup') + '</strong><p>'
        + (demo ? 'Content is stored in this browser.' : 'Back up the content managed by your centre.') + '</p></div></div>'
        + '<section class="box backup-box"><h2>' + icon("export") + 'Export Backup</h2><p>Includes pictures, Malay and Chinese labels, and pre-recorded audio.</p>'
        + '<p>Keep a copy in a safe place.</p><button class="primary" data-action="backup">Export Backup</button></section>'
        + '<section class="box backup-box"><h2>' + icon("restore") + 'Restore Backup</h2>'
        + '<input type="file" id="backup-file" hidden accept=".json,application/json">'
        + '<button class="secondary wide" data-action="choose-backup"' + (!api.restoreBackup ? ' disabled' : '') + '>Choose Backup File</button>'
        + (!api.restoreBackup ? '<p>Restore requires backend support.</p>' : '')
        + '<div class="warning"><strong>Restoring may replace existing content.</strong><br>Export first if you need to keep a copy.</div></section>'
        + '<footer><button class="secondary wide" data-action="controls">Done — Return to Teacher Controls</button></footer>');
      return;
    }
    if (view === "settings") {
      frame(header("Shared Settings", "controls") + '<p>Save your changes, then publish from Teacher Controls.</p>'
        + '<form data-form="settings"><label>Default volume (%)<input name="volume" type="number" min="0" max="100" required value="'
        + escape(draft.settings.volume) + '"></label><label>Support contact<input name="supportContact" maxlength="200" value="'
        + escape(draft.settings.supportContact) + '"></label><button class="primary">Save Settings</button></form>'
        + '<button class="secondary" data-action="logout">Sign out</button>');
      return;
    }
    const chosen = draft.settings.defaultLanguage;
    const count = draft.settings.visibleCardLimit;
    const link = (action, image, title, detail) => '<button class="link-card" data-action="' + action + '">' + icon(image)
      + '<span><strong>' + title + '</strong><small>' + detail + '</small></span>' + icon("next") + '</button>';
    frame(header("Teacher Controls", "home") + '<div class="note teacher-note">' + icon("info")
      + '<div><strong>For teachers</strong><p>Set up audio and picture choices.</p></div></div>'
      + '<section><h2>Audio Language</h2><div class="pair">' + [["ms", "Malay"], ["zh", "Chinese"]].map(([id, name]) =>
        '<button class="tab language" data-action="language" data-id="' + id + '" aria-pressed="' + (chosen === id) + '">'
        + name + (chosen === id ? ' ✓' : '') + '</button>').join("") + '</div></section>'
      + '<section><h2>Picture Choices Per Screen</h2><p>Choose 1–4 pictures per screen.<br>Fewer choices can make selection easier.</p>'
      + '<div class="stepper"><button class="secondary" data-action="count" data-id="-1" aria-label="Decrease picture count"'
      + (count <= 1 ? ' disabled' : '') + '>−</button><span><strong>' + escape(count) + '</strong> shown</span>'
      + '<button class="secondary" data-action="count" data-id="1" aria-label="Increase picture count"'
      + (count >= 4 ? ' disabled' : '') + '>＋</button></div></section>'
      + '<section><h2>Content &amp; Maintenance</h2>' + link("cards", "manage", "Manage Cards", "Choose, add, edit &amp; organize<br>picture and audio cards.")
      + link("backup-view", "backup", "Backup / Restore", demo ? "Export or import content<br>stored in this browser." : "Export a copy of shared content.")
      + (api.listTeachers ? link("teachers", "manage", "Manage Teachers", "Add teachers, reset passwords<br>&amp; the centre code.") : '') + '</section>'
      + '<footer><button class="primary" data-action="home">' + icon("home-white") + 'Done - Return Home</button>'
      + '<p class="signed-in">Signed in as <strong>' + escape(staff?.email ?? "") + '</strong></p>'
      + '<button class="secondary wide" data-action="logout">Sign out</button></footer>'
      + '<details class="operations"><summary>Publishing &amp; account settings</summary><div class="note"><p>'
      + (draft.dirty ? 'Unpublished changes. ' : '') + (draft.latestRelease ? 'Published version ' + escape(draft.latestRelease.version) : 'Nothing published yet')
      + '.</p><button class="primary" data-action="publish"' + (!draft.dirty ? ' disabled' : '') + '>Publish Changes</button>'
      + '<button class="secondary wide" data-action="settings">Shared Settings</button></div></details>');
  }

  function option(value, label, selected) {
    return '<option value="' + value + '"' + (selected === value ? ' selected' : '') + '>' + label + '</option>';
  }

  function review(card) {
    frame(header("Edit Card", "cards") + '<p class="intro library-intro">Review the picture and audio before using this card.</p>'
      + '<div class="review-picture note">' + mediaPreview("image", cardPicture(card, "review")) + '<small>' + (card.mode === "learn" ? "Learn" : "Express") + ' card</small></div>'
      + '<section><h2>Card name</h2><div class="box name-box">' + escape(cardTitle(card)) + '</div></section>'
      + '<section><h2>Audio recordings</h2>' + [["Malay", "audioMs"], ["Chinese", "audioZh"]].map(([name, key]) =>
        '<div class="box audio-row"><div><strong>' + name + '</strong><small>' + (card[key] ? 'Recording added' : 'No recording added')
        + '</small>' + (card[key] ? mediaPreview(key, card[key]) : '') + '</div><button class="secondary" data-action="edit" data-id="'
        + escape(card.id) + '">Choose<span class="sr-only"> ' + name + ' audio</span></button></div>').join("") + '</section>'
      + '<footer><div class="note"><strong>Teacher approval required</strong><br><small>Review content before publishing.</small></div>'
      + '<button class="primary" data-action="cards">' + icon("back") + 'Done - Return to Library</button></footer>');
  }

  function edit(card) {
    const existing = Boolean(card);
    card ??= {
      id: crypto.randomUUID(),
      mode: category,
      category: category === "express" ? expressGroup || "needs" : undefined,
      order: Math.min(999, Math.max(0, ...draft.cards.map(item => item.order)) + 1),
      visible: true,
    };
    const fileControl = (key, accept, label) => '<input hidden type="file" name="' + key
      + '" accept="' + accept + '"><button type="button" class="secondary" data-action="file-dialog" data-id="'
      + key + '">' + label + '</button>';
    frame(header(existing ? "Edit Card" : "Add Card", "cancel", '<span class="badge">' + (card.mode === "learn" ? "Learn" : "Express") + '</span>')
      + '<form data-form="card"><section><h2>Card Picture</h2><div class="box picture-row"><div class="picture-preview" data-preview="image">'
      + mediaPreview("image", cardPicture(card, "editor")) + '</div><div>' + fileControl("image", mediaFields[0][2], "Change Picture")
      + '<small>' + (card.image ? escape(cardTitle(card)) + ' picture' : 'No picture added') + '</small></div></div></section>'
      + '<label>Malay Label<input name="labelMs" maxlength="80" required value="' + escape(card.labelMs) + '"></label>'
      + '<label>Chinese Label<input name="labelZh" maxlength="80" required value="' + escape(card.labelZh) + '"></label>'
      + '<section><h2>Pre-recorded Audio</h2>' + mediaFields.slice(1).map(([key, title, accept]) =>
        '<div class="box audio-row"><div class="audio-description">' + icon("play") + '<div><strong>' + title
        + '</strong><div data-preview="' + key + '">' + mediaPreview(key, card[key]) + '</div></div></div>'
        + fileControl(key, accept, "Replace Audio") + '</div>').join("") + '</section>'
      + '<details class="operations"><summary>Card visibility and order</summary><label>Mode<select name="mode">'
      + option("learn", "Learn", card.mode) + option("express", "Express", card.mode)
      + '</select></label><label id="card-group"' + (card.mode === "learn" ? ' hidden' : '') + '>Picture group'
      + '<select name="category">' + EXPRESS_GROUPS.map(([value, label]) =>
        option(value, label, card.category ?? "needs")).join("") + '</select></label>'
      + '<label>Display order (lower numbers appear first)<input name="order" type="number" min="1" max="999" required value="' + escape(card.order)
      + '"></label><label class="check"><input name="visible" type="checkbox"' + (card.visible ? ' checked' : '') + '> Show this card</label>'
      + (existing ? '<button type="button" class="danger" data-action="delete" data-id="' + escape(card.id) + '">Delete card</button>' : '')
      + '</details><footer><small>Review labels and recordings before saving.</small><div class="action-pair"><button type="button" class="secondary" data-action="cancel">Cancel</button>'
      + '<button class="primary">Save Changes</button></div></footer></form>');
    const form = app.querySelector("form");
    form.card = card;
    form.initial = [...new FormData(form)];
  }

  /**
   * Reminds the teacher once about visible cards without a picture or recording.
   * Resolves true only when the teacher ticks the box and chooses to publish anyway.
   */
  async function confirmIncomplete(incomplete) {
    const pending = modal(app, {
      title: "Some cards are not finished",
      body: '<p>These cards will show on students’ devices without the items listed:</p><ul class="missing-list">'
        + incomplete.map(card => '<li><strong>' + escape(cardTitle(card)) + '</strong><br><small>No '
          + escape(describeMissing(card.missing)) + '</small></li>').join("")
        + '</ul><p>Go back to add them, or publish now and add them later.</p>'
        + '<label class="check"><input type="checkbox" data-confirm-incomplete> '
        + 'I understand. Publish these cards without the missing picture or recording.</label>',
      buttons: [["cancel", "Go Back and Add Them", "secondary"], ["publish", "Publish Anyway", "primary"]],
    });
    const box = app.querySelector("dialog:last-of-type");
    const tick = box.querySelector("[data-confirm-incomplete]");
    const proceed = box.querySelector('button[value="publish"]');
    proceed.disabled = true;
    tick.addEventListener("change", () => { proceed.disabled = !tick.checked; });
    return (await pending) === "publish" && tick.checked;
  }

  async function publishChanges() {
    const incomplete = missingMedia(draft.cards);
    let options = {};
    if (incomplete.length) {
      if (!(await confirmIncomplete(incomplete))) return;
      options = { allowIncomplete: true };
    } else if (!confirm("Publish these changes to EchoTap devices?")) {
      return;
    }
    try {
      draft = await api.publish(options);
    } catch (error) {
      // The server is the final check; show the same reminder if it finds cards this view missed.
      if (error.status !== 409 || !Array.isArray(error.incomplete) || options.allowIncomplete) throw error;
      if (!(await confirmIncomplete(error.incomplete))) return;
      draft = await api.publish({ allowIncomplete: true });
    }
    render();
    notify("Published version " + draft.latestRelease.version + ".");
  }

  function validMedia(file, accept) {
    return file.size > 0 && accept.split(",").includes(file.type) && file.size <= 2 * 1024 * 1024;
  }

  app.addEventListener("change", event => {
    const input = event.target;
    if (input.id === "express-filter") {
      if (busy) return;
      expressGroup = input.value;
      render();
      app.querySelector("#express-filter").focus();
      return;
    }
    if (input.name === "mode") {
      app.querySelector("#card-group").hidden = input.value === "learn";
      return;
    }
    if (input.id === "backup-file" && input.files[0]) {
      const file = input.files[0];
      input.value = "";
      run(async () => {
        let backup;
        try { backup = JSON.parse(await file.text()); }
        catch { throw new Error("Choose a valid EchoTap backup file."); }
        const choice = await modal(app, {
          title: "Restore this backup?",
          body: '<p>Restore pictures, bilingual labels and audio from the selected backup.</p>'
            + '<div class="warning"><strong>This may replace existing content.</strong></div>'
            + '<p>Export a backup first if you need to keep your current content.</p>',
          buttons: [["cancel", "Cancel", "secondary"], ["restore", "Confirm Restore", "danger"]],
          sideBySide: true,
        });
        if (choice !== "restore") return;
        draft = await api.restoreBackup(backup);
        render();
        notify("Backup restored as a draft.");
      });
      return;
    }
    const field = mediaFields.find(([key]) => key === input.name);
    if (input.type !== "file" || !field) return;
    const [key, label, accept, kind] = field;
    const target = app.querySelector('[data-preview="' + key + '"]');
    const file = input.files[0];
    if (!file) return;
    if (!validMedia(file, accept)) {
      const prior = input.form.selectedFiles?.[key];
      if (prior) {
        const files = new DataTransfer();
        files.items.add(prior);
        input.files = files.files;
      } else input.value = "";
      void modal(app, {
        title: "File couldn’t be used",
        body: '<p>Choose a supported file within the size limit. Your current picture or audio is unchanged.</p>',
        buttons: [["choose", "Choose Another File", "primary"], ["cancel", "Keep Current", "secondary"]],
        onChoose: choice => { if (choice === "choose") input.click(); },
      });
      return;
    }
    input.form.selectedFiles ??= {};
    input.form.selectedFiles[key] = file;
    const old = previews.get(key);
    if (old) URL.revokeObjectURL(old);
    const url = URL.createObjectURL(file);
    previews.set(key, url);
    const preview = document.createElement(kind === "image" ? "img" : "audio");
    if (kind === "image") {
      preview.alt = "Selected card picture";
      preview.className = "preview";
    } else {
      preview.controls = true;
      preview.preload = "none";
    }
    preview.src = url;
    target.replaceChildren(preview);
    notify("");
  });

  async function run(action) {
    if (busy) return;
    busy = true;
    const enabled = [...app.querySelectorAll("button:not(:disabled)")];
    enabled.forEach(button => { button.disabled = true; });
    try {
      await action();
    } catch (error) {
      // A signed-in session ended: go back to sign-in. (A wrong password or code
      // on the sign-in/register form also returns 401, but keeps what was typed.)
      if (error.status === 401 && staff) {
        staff = null;
        draft = null;
        view = "controls";
        render();
      }
      notify(error.message || "Something went wrong. Try again.", true);
    } finally {
      busy = false;
      enabled.forEach(button => { button.disabled = false; });
    }
  }

  app.addEventListener("submit", event => {
    event.preventDefault();
    const form = event.target;
    const values = new FormData(form);
    run(async () => {
      if (form.dataset.form === "login") {
        staff = await api.signIn(values.get("email").trim(), values.get("password"));
        await fetchDraft();
        return;
      }
      if (form.dataset.form === "register") {
        if (values.get("password") !== values.get("confirm")) throw new Error("The two passwords don’t match.");
        staff = await api.register(values.get("email").trim(), values.get("password"), values.get("code"));
        authView = "login";
        await fetchDraft();
        notify("Welcome! Your teacher account is ready.");
        return;
      }
      if (form.dataset.form === "add-teacher") {
        const email = values.get("email").trim();
        teachers = await api.saveTeacher(email, values.get("password"));
        render();
        notify("Teacher added: " + email + ". Give them the password in person.");
        return;
      }
      if (form.dataset.form === "register-code") {
        teachers = await api.setRegistrationCode(values.get("code"));
        render();
        notify("Registration code saved. Share it only with centre staff.");
        return;
      }
      if (form.dataset.form === "settings") {
        draft = await api.saveSettings({
          ...draft.settings,
          volume: Number(values.get("volume")),
          supportContact: values.get("supportContact").trim(),
        });
        render();
        notify("Settings saved. Publish to update devices.");
        return;
      }
      if (form.dataset.form !== "card") return;
      const card = { ...form.card };
      for (const key of ["labelMs", "labelZh"]) card[key] = values.get(key).trim();
      if (!card.labelMs || !card.labelZh) throw new Error("Enter both card labels.");
      card.mode = values.get("mode");
      if (card.mode === "express") card.category = values.get("category");
      else delete card.category;
      card.visible = values.has("visible");
      card.order = Number(values.get("order"));
      const files = {};
      for (const [key, label, accept] of mediaFields) {
        const file = values.get(key);
        if (!file?.name) continue;
        if (!validMedia(file, accept)) {
          throw new Error(label + " must be a supported file and no larger than 2 MB.");
        }
        files[key] = file.type === "audio/x-m4a" ? new File([file], file.name, { type: "audio/mp4" }) : file;
      }
      draft = await api.saveCard(card, files);
      view = "cards";
      category = card.mode;
      if (expressGroup) expressGroup = card.category ?? "";
      render();
      notify("Card saved. Publish to update devices.");
    });
  });

  async function importCards() {
    const choice = await modal(app, {
      title: "Import communication cards?",
      body: '<p>Add the reference pictures and Malay and Mandarin recordings to the Express draft. '
        + 'Cards already imported keep their edits. Review the draft, then publish it to update devices.</p>',
      buttons: [["cancel", "Cancel", "secondary"], ["import", "Import Cards", "primary"]],
      sideBySide: true,
    });
    if (choice !== "import") return;
    try {
      notify("Loading the communication pack…");
      const result = await importCommunicationPack(api, (current, total) =>
        notify("Importing card " + current + " of " + total + "…"));
      draft = result.draft;
      category = "express";
      expressGroup = "quick";
      render();
      app.querySelector("h1")?.focus();
      notify(result.added ? result.added + " cards added to the draft. Review them before publishing."
        : "All communication cards are already in the draft.");
    } catch (error) {
      if (error.status === 401) throw error;
      try {
        draft = await api.getDraft();
        render();
      } catch (refreshError) {
        if (refreshError.status === 401) throw refreshError;
      }
      throw new Error(error.message + " You can run the import again to add remaining cards.");
    }
  }

  async function fetchDraft() {
    draft = null;
    render();
    draft = await api.getDraft();
    render();
  }

  app.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button || busy) return;
    const { action, id } = button.dataset;
    if (action === "home") return onHome();
    if (action === "toggle-password") {
      const input = button.parentElement.querySelector("input");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
      button.setAttribute("aria-label", show ? "Hide password" : "Show password");
      button.innerHTML = eyeIcon(show);
      input.focus();
      return;
    }
    if (action === "show-register" || action === "show-login") {
      authView = action === "show-register" ? "register" : "login";
      render();
      return;
    }
    if (action === "teachers") {
      return run(async () => {
        teachers = await api.listTeachers();
        view = "teachers";
        render();
      });
    }
    if (action === "reset-teacher") {
      return run(async () => {
        const self = id === teachers.me;
        const pending = modal(app, {
          title: self ? "Change your password" : "Reset password",
          body: '<p>' + (self ? 'Choose a new password for ' : 'Set a new password for ') + '<strong>' + escape(id) + '</strong>.'
            + (self ? '' : ' They will be signed out on every device. Give them the new password in person.') + '</p>'
            + '<label>New password (at least 12 characters)<input data-new-password type="password" minlength="12" maxlength="256" autocomplete="new-password"></label>',
          buttons: [["cancel", "Cancel", "secondary"], ["save", "Save Password", "primary"]],
          sideBySide: true,
        });
        const input = app.querySelector("dialog:last-of-type [data-new-password]");
        const password = (await pending) === "save" ? input.value : null;
        if (password === null) return;
        if (password.length < 12) throw new Error("Use a password of at least 12 characters.");
        teachers = await api.saveTeacher(id, password);
        render();
        notify(self ? "Your password has been changed." : "Password reset for " + id + ".");
      });
    }
    if (action === "remove-teacher") {
      if (!confirm("Remove " + id + "? They will no longer be able to sign in.")) return;
      return run(async () => {
        teachers = await api.removeTeacher(id);
        render();
        notify(id + " was removed.");
      });
    }
    if (action === "disable-register") {
      if (!confirm("Turn off registration? Nobody will be able to register with the centre code until it is turned on again.")) return;
      return run(async () => {
        teachers = await api.setRegistrationCode(null);
        render();
        notify("Registration is turned off.");
      });
    }
    if (["cards", "settings", "controls", "backup-view", "category"].includes(action)) {
      if (action === "category") category = id;
      else view = action === "backup-view" ? "backup" : action;
      render();
      app.querySelector("h1")?.focus();
      return;
    }
    if (action === "import-pack") return run(importCards);
    if (action === "add") return edit();
    if (action === "edit" || action === "review") {
      const card = draft.cards.find(card => card.id === id);
      return action === "edit" ? edit(card) : review(card);
    }
    if (action === "choose-backup") return app.querySelector("#backup-file").click();
    if (action === "file-dialog") {
      const input = app.querySelector('[name="' + id + '"]');
      const selected = input.files[0];
      const image = id === "image";
      void modal(app, {
        title: image ? "Change Picture" : "Replace Audio",
        body: '<p>' + (image ? 'Choose a clear picture' : 'Choose a recording') + ' from this device.</p>'
          + '<div class="box file-state">' + icon("file") + '<div><strong>' + escape(selected?.name ?? "No file selected")
          + '</strong><br><small>Choose a file from this device.</small></div></div>'
          + '<p><small>' + (image ? 'JPG, PNG or WebP' : 'MP3, M4A, WAV, WebM or Ogg') + ' · Maximum 2 MB</small></p>'
          + '<p>Invalid files never replace the current file.</p>',
        buttons: [["cancel", "Cancel", "secondary"], ["choose", "Choose File", "primary"]],
        sideBySide: true,
        onChoose: choice => { if (choice === "choose") input.click(); },
      });
      return;
    }
    if (action === "cancel") {
      const form = app.querySelector("form");
      const changed = [...new FormData(form)].some(([key, value], index) =>
        value instanceof File ? Boolean(value.name) : value !== form.initial[index]?.[1] || key !== form.initial[index]?.[0]);
      if (!changed) return render();
      void modal(app, {
        title: "Save your changes?",
        body: '<p>You have unsaved edits to this card. Save them or discard this draft.</p>',
        buttons: [["save", "Save Changes", "primary"], ["keep", "Keep Editing", "secondary"],
          ["discard", "Discard Changes", "secondary danger-text"]],
      }).then(choice => {
        if (choice === "save") form.requestSubmit();
        if (choice === "discard") render();
      });
      return;
    }
    if (action === "retry") return run(fetchDraft);
    if (action === "restart") return run(start);
    if (action === "delete" && !confirm("Delete this card from the draft?")) return;
    if (action === "publish") return run(publishChanges);

    run(async () => {
      if (action === "language" || action === "count") {
        const settings = { ...draft.settings };
        if (action === "language") settings.defaultLanguage = id;
        else settings.visibleCardLimit = Math.min(4, Math.max(1, settings.visibleCardLimit + Number(id)));
        draft = await api.saveSettings(settings);
        render();
      }
      if (action === "logout") {
        await api.signOut();
        staff = null;
        draft = null;
        teachers = null;
        view = "controls";
        authView = "login";
        await checkRegistration();
        render();
      }
      if (action === "delete") {
        draft = await api.deleteCard(id);
        render();
        notify("Card removed from the draft.");
      }
      if (action === "backup") {
        const data = await api.getBackup();
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "echotap-content-backup.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    });
  });

  async function start() {
    frame('<section class="panel"><h1>Staff editor</h1><p>Connecting…</p></section>');
    try {
      staff = await api.getSession();
    } catch (error) {
      frame('<section class="panel"><h1>Could not connect</h1><button data-action="restart">Retry</button></section>');
      throw error;
    }
    if (staff) await fetchDraft();
    else {
      await checkRegistration();
      render();
    }
  }

  /** Show the Register button on the sign-in page only when the centre code is turned on. */
  async function checkRegistration() {
    try {
      registrationOpen = Boolean(api.getRegistration && (await api.getRegistration())?.enabled);
    } catch {
      registrationOpen = false;
    }
  }

  run(start);
  return () => {
    disposed = true;
    clearPreviews();
    host.remove();
  };
}
