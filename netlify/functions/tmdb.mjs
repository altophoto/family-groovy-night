// netlify/functions/tmdb.mjs — TMDb lookups with the key kept on the server.
//
//   GET /api/tmdb/search/movie?query=...   ->  https://api.themoviedb.org/3/search/movie?query=...&api_key=<secret>
//
// Any api_key the browser sends is thrown away and replaced with TMDB_API_KEY.
// Poster images (image.tmdb.org) need no key and are not routed through here.

import { env, requireSession, HttpError, errorResponse } from "../lib/session.mjs";

const SAFE_PATH = /^[a-z0-9_\/]+$/i;

export default async (req) => {
  try {
    requireSession(req);
    if (req.method !== "GET") throw new HttpError(405, "GET only");
    const key = env("TMDB_API_KEY");
    if (!key) throw new HttpError(500, "TMDB_API_KEY is not set");

    const url = new URL(req.url);
    const rest = url.pathname.replace(/^\/api\/tmdb\//, "");
    if (!SAFE_PATH.test(rest) || rest.includes("//")) throw new HttpError(400, "Bad TMDb path");

    const params = new URLSearchParams(url.search);
    params.delete("api_key");
    params.set("api_key", key);

    const res = await fetch(`https://api.themoviedb.org/3/${rest}?${params}`);
    return new Response(await res.text(), {
      status: res.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=300" },
    });
  } catch (err) {
    return errorResponse(err);
  }
};

export const config = { path: "/api/tmdb/*" };
