// film-files.js — no-build FilmFiles component for Family Groovy Night (Vue 3, index.html).
//
// Load after Vue:            <script src="film-files.js"></script>
// Register before mount:     app.component('film-files', FilmFiles);
// Use inside a <td>:         <film-files v-if="film.b2Folder" :folder="film.b2Folder" :token="githubToken"></film-files>
//
// Layout: the film itself on top with ▶ Watch and "Copy share link";
// subtitles, posters and other files tucked under "Other files".

(function () {
  const { ref, computed, watch } = Vue;

  const WATCH_TTL = 4 * 60 * 60; // links used on this page: 4 hours
  const SHARE_TTL = 7 * 24 * 60 * 60; // links you text to family: 7 days (B2's max)

  const css = `
    .film-files { position: sticky; left: 0; box-sizing: border-box;
      max-width: min(100%, calc(100vw - 2rem)); padding: .5rem 0;
      font-family: system-ui, -apple-system, sans-serif; font-size: 1rem; line-height: 1.35; }
    .film-files .ff-item { padding: .5rem 0; border-bottom: 1px solid #8883; }
    .film-files .ff-name { overflow-wrap: anywhere; }
    .film-files .ff-video .ff-name { font-weight: 600; font-size: 1.05rem; }
    .film-files .ff-sub { display: block; font-size: .8rem; opacity: .6; overflow-wrap: anywhere; }
    .film-files .ff-row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin-top: .35rem; }
    .film-files .ff-size { opacity: .7; font-variant-numeric: tabular-nums; margin-right: auto; }
    .film-files .ff-btn { display: inline-block; padding: .45em .9em; border-radius: 6px; text-decoration: none;
      background: #2e7d32; color: #fff; font-weight: 600; }
    .film-files .ff-btn.secondary { background: #555; font-weight: 400; }
    .film-files .ff-actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .6rem; }
    .film-files ul { list-style: none; padding: 0; margin: .25rem 0 0; }
    .film-files textarea { width: 100%; font-family: monospace; font-size: .8rem; margin-top: .5rem; }
    .film-files .ff-error { color: #e57373; }
    .film-files .ff-notice { color: #81c784; }
    .film-files .ff-hint { font-size: .8rem; opacity: .6; }`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  function fmtSize(bytes) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0, n = bytes;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
  }
  const fmtExpiry = (ms) =>
    new Date(ms).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const isVideo = (name) => /\.(mp4|m4v|mov|mkv|avi|webm)$/i.test(name);

  window.FilmFiles = {
    props: {
      folder: { type: String, required: true },
      token: { type: String, required: true },
    },

    setup(props) {
      const folder = computed(() => (props.folder.endsWith("/") ? props.folder : props.folder + "/"));
      const files = ref([]); // each: { name, size, url } — url is a 4-hour link
      const expiresAt = ref(0);
      const loading = ref(false);
      const error = ref("");
      const notice = ref("");
      const shareText = ref("");
      const showOthers = ref(false);

      async function api(body) {
        const res = await fetch("/api/b2", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${props.token}` },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(data.error || `Request failed (${res.status})`);
          err.status = res.status;
          throw err;
        }
        return data;
      }

      // One call lists the folder AND signs a 4-hour link for every file in it,
      // so Watch / Open are ordinary links (no pop-up blockers, works on iPhone).
      async function load() {
        loading.value = true;
        error.value = "";
        try {
          const data = await api({ action: "shareFolder", prefix: folder.value, ttlSeconds: WATCH_TTL });
          files.value = data.files;
          expiresAt.value = Date.parse(data.expiresAt);
        } catch (e) {
          files.value = [];
          if (e.status !== 404) error.value = e.message; // 404 = empty folder
        } finally {
          loading.value = false;
        }
      }
      watch(() => [props.folder, props.token], load, { immediate: true });

      const rel = (name) => name.slice(folder.value.length);
      const baseName = (name) => name.split("/").pop();
      const subFolder = (name) => {
        const parts = rel(name).split("/");
        return parts.length > 1 ? parts.slice(0, -1).join("/") : "";
      };
      const byName = (a, b) => a.name.localeCompare(b.name);
      const videos = computed(() => files.value.filter((f) => isVideo(f.name)).sort(byName));
      const others = computed(() => files.value.filter((f) => !isVideo(f.name)).sort(byName));

      async function ensureFresh(event) {
        // If this page has been open close to 4 hours, the links are about to expire.
        if (Date.now() < expiresAt.value - 5 * 60 * 1000) return;
        event.preventDefault();
        await load();
        notice.value = "Links refreshed — tap again.";
      }

      async function copyOrShow(text, label) {
        shareText.value = "";
        try {
          await navigator.clipboard.writeText(text);
          notice.value = label;
        } catch {
          shareText.value = text; // Safari often blocks the clipboard after a network wait
          notice.value = `${label.replace(" copied", "")} — select and copy below.`;
        }
      }

      async function copyShare(f) {
        try {
          const { url, expiresAt: exp } = await api({ action: "link", path: f.name, ttlSeconds: SHARE_TTL });
          await copyOrShow(url, `Link copied — works until ${fmtExpiry(Date.parse(exp))}.`);
        } catch (e) {
          error.value = e.message;
        }
      }

      async function copyAll() {
        try {
          const data = await api({ action: "shareFolder", prefix: folder.value, ttlSeconds: SHARE_TTL });
          const urls = data.files.slice().sort(byName).map((f) => f.url).join("\n");
          await copyOrShow(urls, `${data.files.length} links copied — work until ${fmtExpiry(Date.parse(data.expiresAt))}.`);
        } catch (e) {
          error.value = e.message;
        }
      }

      return {
        loading, error, notice, shareText, showOthers, videos, others,
        baseName, subFolder, fmtSize, ensureFresh, copyShare, copyAll,
      };
    },

    template: `
      <section class="film-files">
        <p v-if="loading">Loading files…</p>
        <p v-if="error" class="ff-error">{{ error }}</p>

        <div v-for="f in videos" :key="f.name" class="ff-item ff-video">
          <div class="ff-name">{{ baseName(f.name) }}</div>
          <div class="ff-row">
            <span class="ff-size">{{ fmtSize(f.size) }}</span>
            <a class="ff-btn" :href="f.url" target="_blank" rel="noopener" @click="ensureFresh($event)">▶ Watch</a>
            <button type="button" @click="copyShare(f)">Copy share link (7 days)</button>
          </div>
        </div>

        <div v-if="!loading && (videos.length || others.length)" class="ff-actions">
          <button v-if="others.length" type="button" @click="showOthers = !showOthers">
            {{ showOthers ? 'Hide' : 'Show' }} other files ({{ others.length }})
          </button>
          <button type="button" @click="copyAll">Copy all links (7 days)</button>
        </div>

        <ul v-if="showOthers">
          <li v-for="f in others" :key="f.name" class="ff-item">
            <div class="ff-name">{{ baseName(f.name) }}<span v-if="subFolder(f.name)" class="ff-sub">{{ subFolder(f.name) }}</span></div>
            <div class="ff-row">
              <span class="ff-size">{{ fmtSize(f.size) }}</span>
              <a class="ff-btn secondary" :href="f.url" target="_blank" rel="noopener" @click="ensureFresh($event)">Open</a>
              <button type="button" @click="copyShare(f)">Copy link</button>
            </div>
          </li>
        </ul>

        <p v-if="notice" class="ff-notice">{{ notice }}</p>
        <textarea v-if="shareText" readonly rows="6" :value="shareText" @focus="$event.target.select()"></textarea>
        <p v-if="!loading && !error && !videos.length && !others.length">No files in this folder.</p>
      </section>`,
  };
})();
