// netlify/functions/github.mjs — replaces proxy.js.
//
//   GET /api/github/films.json      (family or admin)  -> GitHub's contents response, unchanged
//   PUT /api/github/films.json      (admin only)       -> GitHub's response, unchanged
//
// Passing GitHub's responses through untouched (status codes included) means
// index.html's existing load/save/retry code keeps working as is.
//
// Environment variables: GITHUB_PAT (secret; fine-grained token limited to the data
// repo, Contents: read and write), GITHUB_OWNER, GITHUB_REPO (not secret).

import { env, json, requireSession, HttpError, errorResponse } from "../lib/session.mjs";

const SAFE_PATH = /^[A-Za-z0-9 _.\-\/]+\.json$/;

export default async (req) => {
  try {
    const session = requireSession(req);
    const pat = env("GITHUB_PAT");
    const owner = env("GITHUB_OWNER");
    const repo = env("GITHUB_REPO");
    const missing = [["GITHUB_PAT", pat], ["GITHUB_OWNER", owner], ["GITHUB_REPO", repo]].filter(([, v]) => !v).map(([n]) => n);
    if (missing.length) {
      throw new HttpError(500, `Not visible to this function: ${missing.join(", ")} (check the name, its Scopes include Functions, then redeploy)`);
    }

    const filePath = decodeURIComponent(new URL(req.url).pathname.replace(/^\/api\/github\//, ""));
    if (!SAFE_PATH.test(filePath) || filePath.split("/").some((s) => s === "" || s === "." || s === "..")) {
      throw new HttpError(400, "Only .json data files can be read or saved");
    }

    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
    const headers = {
      Authorization: `Bearer ${pat}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "family-groovy-night",
    };

    let res;
    if (req.method === "GET") {
      res = await fetch(url, { headers });
    } else if (req.method === "PUT") {
      if (session.role !== "admin") throw new HttpError(403, "Family sign-ins can look but not save changes");
      const body = await req.json().catch(() => ({}));
      if (typeof body.content !== "string") throw new HttpError(400, "Missing content");
      res = await fetch(url, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: String(body.message || `Update ${filePath}`).slice(0, 200),
          content: body.content,
          ...(body.sha ? { sha: body.sha } : {}),
        }),
      });
      console.log(`[github] admin saved ${filePath} -> ${res.status}`);
    } else {
      throw new HttpError(405, "GET or PUT only");
    }

    return new Response(await res.text(), {
      status: res.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
};

export const config = { path: "/api/github/*" };
