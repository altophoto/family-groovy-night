// film-files.js — no-build version of FilmFiles for a Vue 3 app that lives in index.html.
//
// 1. Put this file next to index.html.
// 2. In index.html, load it AFTER the Vue <script> tag and BEFORE your own app code:
//      <script src="film-files.js"></script>
// 3. Register it before app.mount(...):
//      app.component("film-files", FilmFiles);
// 4. Use it in your template (kebab-case, with an explicit closing tag):
//      <film-files v-if="film.b2Folder" :folder="film.b2Folder" :token="githubToken"></film-files>

(function () {
  const { ref, computed, watch } = Vue;

  const WATCH_TTL = 4 * 60 * 60; // "Watch" links: 4 hours
  const SHARE_TTL = 7 * 24 * 60 * 60; // links for family: 7 days (B2's max)

  const css = `
    .film-files header { display:flex; align-items:center; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
    .film-files ul { list-style:none; padding:0; margin:.5rem 0; }
    .film-files li { display:flex; align-items:center; gap:.5rem; padding:.35rem 0; border-bottom:1px solid #8883; flex-wrap:wrap; }
    .film-files .name { flex:1 1 14rem; word-break:break-all; }
    .film-files .size { opacity:.7; font-variant-numeric:tabular-nums; min-width:5rem; text-align:right; }
    .film-files textarea { width:100%; font-family:monospace; font-size:.8rem; }
    .film-files .error { color:#c33; }
    .film-files .notice { color:#393; }`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  function fmtSize(bytes) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0, n = bytes;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
  }
  const fmtExpiry = (iso) =>
    new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const isVideo = (name) => /\.(mkv|mp4|m4v|mov|avi|webm)$/i.test(name);

  window.FilmFiles = {
    props: {
      folder: { type: String, required: true },
      token: { type: String, required: true },
    },

    setup(props) {
      const files = ref([]);
      const loading = ref(false);
      const error = ref("");
      const notice = ref("");
      const shareText = ref("");

      async function api(body) {
        const res = await fetch("/api/b2", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${props.token}` },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        return data;
      }

      async function load() {
        loading.value = true;
        error.value = "";
        try {
          files.value = (await api({ action: "list", prefix: props.folder })).files;
        } catch (e) {
          error.value = e.message;
        } finally {
          loading.value = false;
        }
      }
      watch(() => [props.folder, props.token], load, { immediate: true });

      const relName = (name) => name.slice(props.folder.length);
      const sorted = computed(() =>
        [...files.value].sort((a, b) => isVideo(b.name) - isVideo(a.name) || a.name.localeCompare(b.name))
      );

      async function copyOrShow(text, label) {
        shareText.value = "";
        try {
          await navigator.clipboard.writeText(text);
          notice.value = `${label} copied.`;
        } catch {
          shareText.value = text; // Safari often blocks clipboard after a network wait
          notice.value = `${label} ready below — select and copy.`;
        }
      }

      async function watchNow(file) {
        const tab = window.open("about:blank", "_blank"); // open inside the click so pop-up blockers allow it
        try {
          const { url } = await api({ action: "link", path: file.name, ttlSeconds: WATCH_TTL });
          if (tab) tab.location.href = url;
          else window.location.href = url;
        } catch (e) {
          if (tab) tab.close();
          error.value = e.message;
        }
      }

      async function copyFileLink(file) {
        try {
          const { url, expiresAt } = await api({ action: "link", path: file.name, ttlSeconds: SHARE_TTL });
          await copyOrShow(`${relName(file.name)} (link works until ${fmtExpiry(expiresAt)})\n${url}`, "Link");
        } catch (e) {
          error.value = e.message;
        }
      }

      async function copyFolderLinks() {
        try {
          const { files: linked, expiresAt } = await api({ action: "shareFolder", prefix: props.folder, ttlSeconds: SHARE_TTL });
          const title = props.folder.replace(/\/$/, "").split("/").pop();
          const lines = [`${title} — links work until ${fmtExpiry(expiresAt)}`, ""];
          for (const f of linked) lines.push(`${relName(f.name)} (${fmtSize(f.size)})`, f.url, "");
          await copyOrShow(lines.join("\n"), "Folder links");
        } catch (e) {
          error.value = e.message;
        }
      }

      return { files, loading, error, notice, shareText, sorted, relName, isVideo, fmtSize, watchNow, copyFileLink, copyFolderLinks };
    },

    template: `
      <section class="film-files">
        <header>
          <h3>Files</h3>
          <button :disabled="loading || !files.length" @click="copyFolderLinks">Copy links for the whole folder (7 days)</button>
        </header>
        <p v-if="loading">Loading…</p>
        <p v-if="error" class="error">{{ error }}</p>
        <p v-if="notice" class="notice">{{ notice }}</p>
        <textarea v-if="shareText" readonly rows="8" :value="shareText" @focus="$event.target.select()"></textarea>
        <ul v-if="!loading && sorted.length">
          <li v-for="f in sorted" :key="f.name">
            <span class="name">{{ relName(f.name) }}</span>
            <span class="size">{{ fmtSize(f.size) }}</span>
            <button v-if="isVideo(f.name)" @click="watchNow(f)">Watch</button>
            <button @click="copyFileLink(f)">Copy link</button>
          </li>
        </ul>
        <p v-else-if="!loading && !error">No files in this folder.</p>
      </section>`,
  };
})();
