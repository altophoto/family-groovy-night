# Family Groovy Night

A beautiful, personal film and TV logging app with a retro theater marquee display. Built with Vue 3 and stored entirely in GitHub (no database needed!).

![Screenshot of theater marquee display](/theater-marquee.png)

## Features

- 🎭 **Retro Theater Marquee** - Beautiful rotating poster display with "showtimes"
- 📊 **Smart Organization** - Tag-based categorization, searchable, sortable
- 🎬 **TMDb Integration** - Auto-fill movie details and posters
- 📱 **Responsive Design** - Works great on phone, tablet, desktop
- 🔒 **Privacy First** - Your data stays in your private GitHub repo
- 📈 **Statistics** - Track your viewing habits over time

## Quick Start

### 1. Fork This Repo
Click the "Fork" button above to create your own copy.

### 2. Create Your Private Data Repo
1. Create a new **private** GitHub repository (e.g., `my-film-data`)
2. Copy the files from `example-data/` into your private repo
3. Structure should be:
```
   my-film-data/
   ├── films.json
   ├── directors.json
   └── tags/
       ├── genres.json
       ├── awards.json
       ├── themes.json
       ├── technical.json
       └── opinions.json
```

### 3. Update Configuration
Edit `index.html`, search for `githubRepo:` and change it:
```javascript
githubRepo: 'my-film-data', // ← Your private data repo name
```

### 4. Deploy to Netlify
1. Go to [Netlify](https://netlify.com)
2. "Import from Git" → Select your forked repo
3. Deploy!

### 5. Configure GitHub Token
1. Go to GitHub → Settings → Developer Settings → Personal Access Tokens → Tokens (classic)
2. Generate new token with `repo` scope
3. In your deployed app, go to Settings → Paste your token
4. Start logging films!

### 6. (Optional) TMDb API Key
For poster images and auto-fill:
1. Get free API key at [TMDb](https://www.themoviedb.org/settings/api)
2. Add in Settings → TMDb API Setup

## Usage

- **Add Films:** Click 🟢, search TMDb, tap the poster. The film is saved immediately (if you picked the wrong one, delete it)
- **Details:** Tap ▸ at the start of a row to see the tagline, description, your rating, thoughts and review
- **Rate & review:** Click Edit. Your rating, initial thoughts and review are at the top of the form
- **Backfill:** Settings → Fill Missing Info pulls tagline, description, country, language and budget from TMDb for older films
- **Organize:** Create custom tags in Settings
- **Customize:** Toggle column visibility for your preferred view
- **Export:** Download JSON or PDF backup anytime

## Changing the columns

Every column is defined in **one list** in `index.html`. Search the file for `const COLUMNS = [`.
The table, the add/edit form, Settings → Column Visibility, sorting, searching, the ▸ details panel
and TMDb auto-fill all read from that list, so most changes are a **one-line edit**.

Each line looks like this:

```javascript
{ key: 'tagline', label: 'Tagline', kind: 'text', show: false, edit: 'text', tmdb: d => d.tagline },
```

| Setting  | What it does |
|----------|--------------|
| `key`    | The column's name *and* the field name saved in `films.json`. **Never change it once films are saved** (see "Renaming" below). |
| `label`  | The friendly name shown in Settings and in the form. Safe to change anytime. |
| `header` | Optional short text for the table header (e.g. `'Rating'` instead of `'My Rating'`). |
| `kind`   | How the cell looks: `text`, `longtext` (cut off with "…"; full text in ▸ details), `number`, `minutes`, `money`, `rating` (shows `7.5/10`), `date`, `icon` (a clickable 📺/🎧 link). The others (`type`, `title`, `tags`, `startTime`, `actions`, `expand`) are special built-ins, so leave them alone. |
| `show`   | `true` = visible by default. Once you tick boxes in Settings, *your* choices win. |
| `sort`   | `true` = click the header to sort. Blank values always sort to the bottom. |
| `edit`   | Adds a box to the add/edit form: `'text'`, `'textarea'`, `'number'`, or `'rating'` (1–10, decimals allowed). Leave it out for columns you never type into. |
| `tmdb`   | Optional. A small function that pulls the value out of TMDb's details for the film (`d`). |
| `field`  | Optional. Use when the field in `films.json` has a different name than `key` (e.g. the 📺 column reads `platformLink`). |

The order of the list is the order of the table columns. In the form, your own fields (no `tmdb`) come first, then the TMDb ones.

### Recipes

**Add a column you fill in yourself** (e.g. "Watched With"):
```javascript
{ key: 'watchedWith', label: 'Watched With', kind: 'text', show: false, sort: true, edit: 'text' },
```
That's it. It shows up in Settings, the form and the details panel. Old films just show "-".

**Add a column TMDb fills in** (e.g. TMDb's own score):
```javascript
{ key: 'tmdbScore', label: 'TMDb Score', kind: 'number', show: false, sort: true, edit: 'number',
  tmdb: d => d.vote_average },
```
New films get it automatically. For films already in the log, run **Settings → Fill Missing Info**.
To see what TMDb offers, open `https://api.themoviedb.org/3/movie/694?api_key=YOUR_KEY` in a browser
(694 is *The Shining*). Every field there is available as `d.fieldName`.

**Hide a column you no longer want:** set `show: false` (or just untick it in Settings).
Don't delete the line if films already have data in that field. The data stays in `films.json` either way,
but keeping the line keeps it visible in the form and details panel.

**Rename a column:** change `label` (and `header` if it has one). Leave `key` alone.

**Reorder columns:** move the line up or down in the list.

**Really rename a field** (`key`): only do this if you must. Download a JSON backup first, then
rename the field in every film in `films.json` (find-and-replace `"oldName":` → `"newName":` in the data repo),
*then* change `key`. Otherwise old data will look blank.

### Things to know

- **Nothing is ever lost by hiding.** Column visibility only changes what you see. `films.json` keeps every field.
- **Visibility is per browser.** Settings are saved on each device, so your phone and laptop can show different columns.
- **CSV import and PDF export** still use their own fixed column lists (search `handleCSVImport` / `exportPDF`).
  JSON export/import always includes every field.
- **After editing `index.html`**, commit it to this repo and Netlify redeploys in a minute or so.
  If something looks broken, open the browser console (F12 on a computer) and look for red errors. A missing comma
  between lines in `COLUMNS` is the usual culprit.

## Architecture

This app uses GitHub as a database:
- **Code Repo (Public):** The application code you forked
- **Data Repo (Private):** Your personal viewing data
- **No Backend:** Everything runs client-side
- **GitHub API:** Read/write directly to your repos

## License

MIT - Feel free to fork and customize!

## Credits

Built by a self-taught tinkerer who loves movies and elegant code.


