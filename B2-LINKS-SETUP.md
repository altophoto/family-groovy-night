# Private B2 links for Family Groovy Night

Three files:

| File | Goes to | What it does |
|---|---|---|
| `netlify/functions/b2.mjs` | same path in your repo | Server-side function at `/api/b2`. Holds the B2 key, checks your GitHub token, makes expiring links. |
| `src/components/FilmFiles.vue` | your components folder | Lists one film folder: **Watch** (4-hour link), **Copy link** (7-day), **Copy links for the whole folder** (7-day, film plus subtitles). |
| this file | wherever you keep notes | Setup. |

No npm packages needed. The function uses plain `fetch`.

## 1. Make a narrow B2 key (5 min)

Backblaze → **Application Keys** → **Add a New Application Key**:

- **Name:** `fgn-netlify-readonly`
- **Allow access to bucket:** only your media bucket (required — the function refuses all-bucket keys)
- **Type of access:** **Read Only** (it includes the "share files" ability that expiring links need)
- **File name prefix:** optional but recommended, e.g. `Nominees-2026/` now, or a broader `Library/` later. The key itself then cannot touch anything outside that folder, even if this code had a bug.

Copy the **keyID** and **applicationKey** right away. B2 shows the key only once.

## 2. Netlify environment variables

Netlify → your site → **Site configuration → Environment variables**:

| Name | Value | Notes |
|---|---|---|
| `B2_KEY_ID` | the keyID | |
| `B2_APP_KEY` | the applicationKey | Tick **Contains secret values**. **Never** name it `VITE_…` — that would publish it in the site's JavaScript. |
| `ALLOWED_GITHUB_USERS` | `your-github-username` | Comma-separated if you add others later. |
| `B2_ALLOWED_PREFIX` | e.g. `Nominees-2026/` | Optional; defaults to the key's own prefix. |

Optional: `DEFAULT_TTL_SECONDS` (default 14400 = 4 h), `MAX_TTL_SECONDS` (default and maximum 604800 = 7 days).

Redeploy after adding variables. A function only picks up new variables on its next deploy.

## 3. Drop in the component

```vue
<FilmFiles folder="Nominees-2026/The Film Title/" :token="githubToken" />
```

Use whatever variable already holds the GitHub token your site uses for its database. A natural home is the film's detail view, with the B2 folder stored as a field on the film's record (e.g. `b2Folder`).

## 4. Test it

From a terminal (replace the token and folder):

```bash
curl -s -X POST https://familygroovynight.netlify.app/api/b2 \
  -H "Authorization: Bearer $GITHUB_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"list","prefix":"Nominees-2026/"}'
```

Expected failures, which prove the locks work:

- No token → `401 Missing GitHub token`
- Someone else's token → `403 Not on the guest list`
- `"prefix":"SomethingElse/"` → `403 Outside the shared area`

Every request is logged with the GitHub username under **Netlify → Logs → Functions → b2**, so you have a record of who made which link.

## How the safety works

- The bucket stays private. No setting on it changes.
- The B2 key exists only on Netlify's server. Browsers only ever get links.
- Each link is signed for **one file** (or one folder, for folder shares) and stops working when it expires. Nothing lists or indexes these links, so there's nothing for a bot to find.
- A link you text to someone *can* be passed on until it expires. That's the one leak a link can have, so give family the 7-day links and use the 4-hour "Watch" links yourself.
- To revoke everything at once: delete the key in Backblaze. Every link it ever signed stops working right away. Make a new key and update `B2_APP_KEY`.

## Ideas for later

- Show each film's poster PNG (already in the folders) by using a 1-hour `link` as an `<img src>`.
- Load `.srt` subtitles into an HTML5 `<video>` player for MP4 films, so playback happens inside the site.
- A `Library/` prefix for the permanent collection, kept separate from the yearly `Nominees-YYYY/` folders.
