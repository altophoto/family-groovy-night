// netlify/lib/session.mjs — shared helpers for Family Groovy Night's functions.
//
// A signed-in browser holds one HttpOnly cookie, "fgn_session", containing
// { role, exp } plus an HMAC signature. It holds NO tokens. The signing key mixes
// SESSION_SECRET with that role's current password, so changing FAMILY_PASSWORD
// signs out every family device, and changing ADMIN_PASSWORD signs out yours.

import crypto from "node:crypto";

const COOKIE = "fgn_session";
const DAY = 24 * 60 * 60;
export const SESSION_DAYS = 30;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const env = (name, fallback = undefined) => {
  const v = (process.env[name] ?? "").trim().replace(/^["']|["']$/g, "");
  return v === "" ? fallback : v;
};

export const json = (status, body, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });

export const passwordFor = (role) => (role === "admin" ? env("ADMIN_PASSWORD") : role === "family" ? env("FAMILY_PASSWORD") : undefined);

function signingKey(role) {
  const secret = env("SESSION_SECRET");
  const password = passwordFor(role);
  if (!secret || secret.length < 32 || !password) return null;
  return crypto.createHmac("sha256", secret).update(`${role}:${password}`).digest();
}

const sign = (key, data) => crypto.createHmac("sha256", key).update(data).digest("base64url");

// Compares without leaking timing or length.
export function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function makeSessionCookie(role) {
  const key = signingKey(role);
  if (!key) throw new HttpError(500, "SESSION_SECRET (32+ characters) and the role's password must be set");
  const payload = Buffer.from(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * DAY })).toString("base64url");
  return `${COOKIE}=${payload}.${sign(key, payload)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * DAY}`;
}

export const clearSessionCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

// Returns { role, exp } for a valid, unexpired session, otherwise null.
export function readSession(req) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)fgn_session=([^;]+)/);
  if (!m) return null;
  const [payload, sig] = m[1].split(".");
  if (!payload || !sig) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (data.role !== "family" && data.role !== "admin") return null;
  const key = signingKey(data.role);
  if (!key || !safeEqual(sig, sign(key, payload))) return null;
  if (!data.exp || data.exp < Date.now() / 1000) return null;
  return data;
}

export function requireSession(req) {
  const s = readSession(req);
  if (!s) throw new HttpError(401, "Not signed in");
  return s;
}

export function errorResponse(err) {
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error("[fgn]", err);
  return json(status, { error: err instanceof HttpError ? err.message : "Server error" });
}
