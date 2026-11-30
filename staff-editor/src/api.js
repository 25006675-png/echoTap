/** Same-origin HTTP adapter. Staff sessions are managed by Builder 3. */
export function createHttpApi(base = "/api/staff") {
  async function request(path, { method = "GET", body } = {}) {
    const multipart = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: multipart || !body ? undefined : { "Content-Type": "application/json" },
      body: multipart || !body ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const message = typeof detail.message === "string" ? detail.message : "Request failed. Try again.";
      throw Object.assign(new Error(message), { status: response.status, incomplete: detail.incomplete });
    }
    return response.status === 204 ? null : response.json();
  }

  return {
    getSession: () => request("/session").catch(error => {
      if (error.status === 401) return null;
      throw error;
    }),
    signIn: (email, password) => request("/session", { method: "POST", body: { email, password } }),
    signOut: () => request("/session", { method: "DELETE" }),
    getDraft: () => request("/draft"),
    saveCard(card, files) {
      const body = new FormData();
      body.set("card", JSON.stringify(card));
      for (const [key, file] of Object.entries(files)) body.set(key, file);
      return request("/cards/" + encodeURIComponent(card.id), { method: "PUT", body });
    },
    deleteCard: id => request("/cards/" + encodeURIComponent(id), { method: "DELETE" }),
    saveSettings: settings => request("/settings", { method: "PUT", body: settings }),
    publish: ({ allowIncomplete = false } = {}) =>
      request("/publish", { method: "POST", body: allowIncomplete ? { allowIncomplete: true } : undefined }),
    getBackup: () => request("/backup"),
    restoreBackup: backup => request("/backup", { method: "POST", body: backup }),
  };
}

/** Builder 4 can use this manifest to stage the complete release and its media offline. */
export async function getPublishedRelease() {
  const response = await fetch("/api/library/latest", { credentials: "omit", cache: "no-store" });
  if (response.status === 204) return null;
  if (!response.ok) throw new Error("The shared library is unavailable.");
  return response.json();
}
