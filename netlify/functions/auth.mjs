// netlify/functions/auth.mjs — sign in / check / sign out.
//
//   POST /api/auth/login   { "password": "..." }  -> sets the session cookie, returns { role }
//   GET  /api/auth/me                              -> { role } or 401
//   POST /api/auth/logout                          -> clears the cookie
//
// Environment variables: SESSION_SECRET (32+ random characters, secret),
// FAMILY_PASSWORD (secret), ADMIN_PASSWORD (secret; yours, can save edits).

import { env, json, safeEqual, makeSessionCookie, clearSessionCookie, readSession, HttpError, errorResponse, SESSION_DAYS } from "../lib/session.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async (req) => {
  try {
    const action = new URL(req.url).pathname.split("/").pop();

    if (action === "login") {
      if (req.method !== "POST") throw new HttpError(405, "POST only");
      const { password = "" } = await req.json().catch(() => ({}));
      const admin = env("ADMIN_PASSWORD");
      const family = env("FAMILY_PASSWORD");
      if (!admin && !family) throw new HttpError(500, "No passwords are configured");
      let role = null;
      if (admin && safeEqual(password, admin)) role = "admin";
      else if (family && safeEqual(password, family)) role = "family";
      if (!role) {
        await sleep(1000); // slows down guessing
        console.log("[auth] failed sign-in");
        return json(401, { error: "Wrong password" });
      }
      console.log(`[auth] signed in as ${role}`);
      return json(200, { role, days: SESSION_DAYS }, { "Set-Cookie": makeSessionCookie(role) });
    }

    if (action === "me") {
      const s = readSession(req);
      return s ? json(200, { role: s.role, expires: new Date(s.exp * 1000).toISOString() }) : json(401, { error: "Not signed in" });
    }

    if (action === "logout") {
      if (req.method !== "POST") throw new HttpError(405, "POST only");
      return json(200, { ok: true }, { "Set-Cookie": clearSessionCookie });
    }

    throw new HttpError(404, "Not found");
  } catch (err) {
    return errorResponse(err);
  }
};

export const config = { path: ["/api/auth/login", "/api/auth/me", "/api/auth/logout"] };
