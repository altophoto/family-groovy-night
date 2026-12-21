// netlify/functions/b2.mjs
//
// Family Groovy Night — private Backblaze B2 link minter.
//
// The B2 application key lives ONLY here, in Netlify environment variables.
// The browser never sees it. A caller proves who they are with a GitHub token;
// if their GitHub username is on the allowlist, this function hands back
// short-lived download links to files in the private bucket.
//
// Endpoint:  POST /api/b2
// Auth:      the site's session cookie (see auth.mjs), or
//            Authorization: Bearer <github token> for a username in ALLOWED_GITHUB_USERS
// Body (JSON), one of:
//   { "action": "list",        "prefix": "Nominees-2026/Some Film/" }
//   { "action": "folders",     "prefix": "Nominees-2026/" }            (immediate subfolders)
//   { "action": "link",        "path": "Nominees-2026/Some Film/film.mkv", "ttlSeconds": 14400 }
//   { "action": "shareFolder", "prefix": "Nominees-2026/Some Film/",       "ttlSeconds": 604800 }
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   B2_KEY_ID             required  B2 application key ID
//   B2_APP_KEY            required  B2 application key (mark as secret). NEVER prefix with VITE_.
//   ALLOWED_GITHUB_USERS  optional  comma-separated GitHub usernames (only for the token fallback)
//   B2_ALLOWED_PREFIX     optional  only paths under this prefix can be listed/linked, e.g. "Library/"
//                                   (defaults to the key's own name-prefix restriction, if any)
//   DEFAULT_TTL_SECONDS   optional  default link lifetime (default 14400 = 4 hours)
//   MAX_TTL_SECONDS       optional  cap on link lifetime (default and hard max 604800 = 7 days)

import { readSession } from "../lib/session.mjs";

const B2_AUTH_URL = "https://api.backblazeb2.com/b2api/v2/b2_authorize_account";
const B2_HARD_MAX_TTL = 7 * 24 * 60 * 60; // Backblaze's own ceiling for download authorizations

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const env = (name, fallback = undefined) => {
  const v = (process.env[name] ?? "").trim().replace(/^["']|["']$/g, "");
  return v === "" ? fallback : v;
};

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// ---------------------------------------------------------------------------
// GitHub identity check
// ---------------------------------------------------------------------------

const ghCache = new Map(); // token -> { login, expiresAt }  (lives while the function is warm)

async function requireAllowedUser(authHeader) {
  const token = (authHeader || "").replace(/^Bearer\s*/i, "").trim();
  if (!token) throw new HttpError(401, "Missing GitHub token");

  const allowed = env("ALLOWED_GITHUB_USERS", "")
    .split(",")
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) throw new HttpError(500, "ALLOWED_GITHUB_USERS is not set");

  let login;
  const cached = ghCache.get(token);
  if (cached && Date.now() < cached.expiresAt) {
    login = cached.login;
  } else {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "family-groovy-night",
      },
    });
    if (res.status === 401) throw new HttpError(401, "GitHub token rejected");
    if (!res.ok) throw new HttpError(502, `GitHub check failed (${res.status})`);
    login = String((await res.json()).login || "").toLowerCase();
    ghCache.set(token, { login, expiresAt: Date.now() + 5 * 60 * 1000 });
  }

  if (!allowed.includes(login)) throw new HttpError(403, "Not on the guest list");
  return login;
}

// ---------------------------------------------------------------------------
// Backblaze B2 (native API v2 — plain fetch, no SDK needed)
// ---------------------------------------------------------------------------

let b2Session = null; // reused while warm; B2 tokens last 24h

async function getB2() {
  if (b2Session && Date.now() < b2Session.expiresAt) return b2Session;

  const keyId = env("B2_KEY_ID");
  const appKey = env("B2_APP_KEY");
  if (!keyId || !appKey) throw new HttpError(500, "B2_KEY_ID / B2_APP_KEY are not set");

  const basic = Buffer.from(`${keyId}:${appKey}`).toString("base64");
  const res = await fetch(B2_AUTH_URL, { headers: { Authorization: `Basic ${basic}` } });
  if (!res.ok) {
    // Safe diagnostics: the keyID is not secret; for the applicationKey only its
    // length and first character are logged. B2 app keys are 31 characters and start with "K".
    let b2Err = "";
    try {
      const e = await res.json();
      b2Err = `${e.code || ""} ${e.message || ""}`.trim();
    } catch {}
    console.error(
      `[b2] authorize failed: status=${res.status} b2=${b2Err || "-"} ` +
        `keyId=${keyId} (length ${keyId.length}) appKey length=${appKey.length} starts="${appKey[0]}"`
    );
    throw new HttpError(502, `B2 authorization failed (${res.status})`);
  }
  const data = await res.json();

  const allowed = data.allowed || {};
  if (!allowed.bucketId || !allowed.bucketName) {
    throw new HttpError(500, "Use a B2 key restricted to a single bucket");
  }

  b2Session = {
    apiUrl: data.apiUrl,
    downloadUrl: data.downloadUrl,
    token: data.authorizationToken,
    bucketId: allowed.bucketId,
    bucketName: allowed.bucketName,
    keyPrefix: allowed.namePrefix || "",
    expiresAt: Date.now() + 23 * 60 * 60 * 1000,
  };
  return b2Session;
}

async function b2Call(b2, op, body) {
  const res = await fetch(`${b2.apiUrl}/b2api/v2/${op}`, {
    method: "POST",
    headers: { Authorization: b2.token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) b2Session = null; // force re-auth next time
  if (!res.ok) throw new HttpError(502, `B2 ${op} failed (${res.status})`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Path safety
// ---------------------------------------------------------------------------

function allowedPrefix(b2) {
  let p = env("B2_ALLOWED_PREFIX", b2.keyPrefix || "");
  if (p && !p.endsWith("/")) p += "/";
  return p;
}

function cleanPath(raw, b2, { folder = false } = {}) {
  if (typeof raw !== "string" || raw.length > 1024) throw new HttpError(400, "Bad path");
  let path = raw.replace(/^\/+/, "");
  if (path.split("/").some((seg) => seg === "." || seg === "..")) {
    throw new HttpError(400, "Bad path");
  }
  if (folder && path && !path.endsWith("/")) path += "/";
  const root = allowedPrefix(b2);
  if (!path.startsWith(root)) {
    throw new HttpError(403, `Outside the shared area: asked for "${path}", allowed "${root}"`);
  }
  if (!folder && path.endsWith("/")) throw new HttpError(400, "That is a folder, not a file");
  return path;
}

function clampTtl(requested) {
  const max = Math.min(Number(env("MAX_TTL_SECONDS", B2_HARD_MAX_TTL)), B2_HARD_MAX_TTL);
  const def = Number(env("DEFAULT_TTL_SECONDS", 4 * 60 * 60));
  const ttl = Number.isFinite(Number(requested)) && requested ? Number(requested) : def;
  return Math.max(60, Math.min(Math.floor(ttl), max));
}

const encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");

function fileUrl(b2, fileName, authToken) {
  return (
    `${b2.downloadUrl}/file/${encodeURIComponent(b2.bucketName)}/${encodePath(fileName)}` +
    `?Authorization=${encodeURIComponent(authToken)}`
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function listFiles(b2, prefix) {
  const files = [];
  let startFileName = null;
  do {
    const page = await b2Call(b2, "b2_list_file_names", {
      bucketId: b2.bucketId,
      prefix,
      maxFileCount: 1000,
      ...(startFileName ? { startFileName } : {}),
    });
    for (const f of page.files || []) {
      if (f.action && f.action !== "upload") continue; // skip folder entries, hidden versions
      // Skip zero-byte "folder marker" files that some tools create (name ends in "/" or ".bzEmpty")
      if (f.fileName.endsWith("/") || f.fileName.endsWith("/.bzEmpty")) continue;
      files.push({ name: f.fileName, size: f.contentLength, uploaded: f.uploadTimestamp });
    }
    startFileName = page.nextFileName;
  } while (startFileName);
  return files;
}

async function listFolders(b2, prefix) {
  // With delimiter "/", B2 returns each immediate subfolder once (action "folder").
  const folders = [];
  let startFileName = null;
  do {
    const page = await b2Call(b2, "b2_list_file_names", {
      bucketId: b2.bucketId,
      prefix,
      delimiter: "/",
      maxFileCount: 1000,
      ...(startFileName ? { startFileName } : {}),
    });
    for (const f of page.files || []) {
      if (f.action === "folder") folders.push(f.fileName.replace(/\/$/, ""));
    }
    startFileName = page.nextFileName;
  } while (startFileName);
  return folders;
}

async function authorize(b2, fileNamePrefix, ttl) {
  const auth = await b2Call(b2, "b2_get_download_authorization", {
    bucketId: b2.bucketId,
    fileNamePrefix,
    validDurationInSeconds: ttl,
  });
  return auth.authorizationToken;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default async (req) => {
  try {
    if (req.method !== "POST") throw new HttpError(405, "POST only");
    // A signed-in session (site password) is enough; a GitHub token on the
    // allowlist still works as a fallback.
    const session = readSession(req);
    const user = session ? session.role : await requireAllowedUser(req.headers.get("authorization"));
    const body = await req.json().catch(() => ({}));
    const b2 = await getB2();

    switch (body.action) {
      case "list": {
        const prefix = cleanPath(body.prefix ?? allowedPrefix(b2), b2, { folder: true });
        const files = await listFiles(b2, prefix);
        console.log(`[b2] ${user} list "${prefix}" -> ${files.length} files`);
        return json(200, { prefix, files });
      }

      case "folders": {
        const prefix = cleanPath(body.prefix ?? allowedPrefix(b2), b2, { folder: true });
        const folders = await listFolders(b2, prefix);
        console.log(`[b2] ${user} folders "${prefix}" -> ${folders.length}`);
        return json(200, { prefix, folders });
      }

      case "link": {
        const path = cleanPath(body.path, b2);
        const ttl = clampTtl(body.ttlSeconds);
        // Token is scoped to this one file name, not the whole bucket.
        const token = await authorize(b2, path, ttl);
        console.log(`[b2] ${user} link "${path}" ttl=${ttl}s`);
        return json(200, {
          url: fileUrl(b2, path, token),
          expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
        });
      }

      case "shareFolder": {
        const prefix = cleanPath(body.prefix, b2, { folder: true });
        const ttl = clampTtl(body.ttlSeconds);
        const files = await listFiles(b2, prefix);
        if (files.length === 0) throw new HttpError(404, "Folder is empty");
        // One token covers every file under this folder (and nothing else).
        const token = await authorize(b2, prefix, ttl);
        console.log(`[b2] ${user} shareFolder "${prefix}" files=${files.length} ttl=${ttl}s`);
        return json(200, {
          prefix,
          expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
          files: files.map((f) => ({ ...f, url: fileUrl(b2, f.name, token) })),
        });
      }

      default:
        throw new HttpError(400, 'Unknown action (use "list", "folders", "link" or "shareFolder")');
    }
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error("[b2]", err);
    return json(status, { error: err instanceof HttpError ? err.message : "Server error" });
  }
};

export const config = { path: "/api/b2" };
