# SESHAT-1221

> This is a pure vibe-coding project (plus a little manual poking). I try my best to follow through on the details and all the new features I added, but some essential issues may have quietly slipped past me

> This README.md is also still under construction 'cause I haven't had time to work on it (yet) after three sleepless nights sorri

## About

**SESHAT-1221** is a private, offline-friendly desktop archive for macOS and Windows. Save articles alongside their translations, pictures and dated comments. Write your own pieces, too, and take the whole library with you when you switch computers.

**What's in the name?**

- **SESHAT:** the ancient Egyptian goddess of writing and record-keeping.
- **1221:** I (and Codex) started this project on 21 December (12/21). But it's also a mirror number and to me, it captures the balance between input and output.

## Stack

**Front end**

- React + TypeScript, built with Vite
- Tailwind CSS for styling
- Tiptap for the editor
- Lucide for icons
- [RetroUI](https://github.com/neobrutalism/neobrutalism/tree/d5fbc0e823bb66575f5372c3df03ee43be45c91b/components/retroui) components (MIT, source and notice in `src/components/retroui/`)

**Back end**

- Tauri 2 (desktop shell)
- Rust
- SQLite, plus a local `media/` folder for images

The app talks to Rust through Tauri and runs without a web server. If Google Fonts are unavailable, it uses system fonts.

## Development

Ongoing since 21 December 2026.

## Main features

**Archive**

- Save articles locally, complete with formatting and images.
- Organise them by type, tag and source, and link related articles.
- Search by author, title or subtitle.

**Translations**

- Keep both versions in one entry and switch between **Original** and **Translation** to read or edit them.
- Credit the author and translator separately.

**My work**

- Write your own pieces, with drafts and permanent numbering.
- Cite collected articles, which then show where they've been referenced.

**Posting tracker**

- Record where each language version has been published.
- Track the platform, account, date and post ID for each post. Set a URL prefix for the account and the app builds the link from the post ID.

## How to use it

### Open the app

- **macOS (Apple silicon):** copy `SESHAT-1221.app` to Applications and double-click it. If you ran `npm run pack`, look in `dist/`.
- **Windows (x64):** run the installer or extract the entire portable ZIP and open `SESHAT-1221.exe`.
  - For the portable build, keep `WebView2Loader.dll` next to the executable.
  - Install the Microsoft Edge WebView2 Runtime first if it's missing.
- Local builds are for private use and have no publisher certificate.

### Set up your library

- If prompted, pick an existing library or an empty folder. Each computer remembers its own choice.
- Click the folder name in the header to switch libraries.
- Upgrading? Back up your old library first. No import step needed.

### Add entries

- Use **Scribe** for Archive articles and **Compose** for My work.
- **Save** keeps your progress. For a new entry, the first manual save creates a draft.
- To finish a draft, click **Done** and choose **Save and exit** if prompted. The entry gets a permanent number when you finish it. Archive and My work have separate numbering.
- **Discard** restores the entry as it was when you opened it, even after a manual save. If you started a new draft this session, it deletes that draft.
- **Exit anyway** keeps your latest manual save.

### Add images

- Paste from the clipboard, drag a file in, or use the image button.
- Limit: 20 MB and 40 megapixels per image.

### Back up and restore

- **Back up:** choose **Backup** and save the ZIP somewhere separate.
- **Restore:** extract it into a fresh folder, then select the folder that directly contains `archive.sqlite3`.
- Only open libraries you trust.

### Move between computers

- Let image imports finish, click **Save** if needed and wait for **SAVED**. Leave the editor and quit the app.
- Move the entire library folder, including `archive.sqlite3` and `media/`.
- Use one device at a time, and never merge separately edited copies.
- Keep the library outside the app, build and distribution folders.

> **Heads-up:** there's no login or encryption (for now), so protect your files and backups.

### Build from source

I use Node.js 24 with npm and stable Rust with Cargo. You'll also need Xcode Command Line Tools on macOS or Visual Studio C++ Build Tools and WebView2 on Windows.

```sh
npm ci          # install dependencies
npm run build   # build the front end
npm test        # run the Rust tests
npm run dev     # start the app
```

- Rerun `npm run dev` after front-end changes. It rebuilds the UI before launching the app.
- Try a throwaway library: `npm run dev -- --library /absolute/path/to/empty-folder`
- Package for macOS: `npm run pack`
- Build the Windows installer on Windows: `npm run desktop -- --bundles nsis`
- UI tests (require Chrome): `npm run test:ui`
