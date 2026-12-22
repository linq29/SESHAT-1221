# SESHAT-1221

> This is a pure vibe-coding project and, while I try my best to follow through on the details and new features, it's very possible that essential issues have slipped my mind.

> README.md is also still under construction 'cause I haven't had time to work on it (yet) after three sleepless nights sorri

SESHAT-1221 is a private desktop clipping archive for macOS and Windows. You can save original articles, translations, pictures and dated comments, then carry the library between computers. The Tauri 2 application embeds the React UI and talks directly to Rust and SQLite. It works offline. Google Fonts are optional.

## Open the app

- On macOS, copy SESHAT-1221.app to Applications and double-click it. The local build in `dist/SESHAT-1221.app` targets Apple silicon.
- On Windows x64, extract the entire Windows archive to a local folder and double-click `SESHAT-1221.exe`. Keep `WebView2Loader.dll` beside the executable for the portable GNU build. The machine needs the Microsoft Edge WebView2 Runtime. Install it before going offline if it is missing.

No terminal, web server, external browser or Python installation is required to use SESHAT-1221. Source links open in the system browser when you choose them. Builds made locally are for private use and have no publisher certificate.

## Open or move a library

On first use, select an existing library or a new empty folder. Click the folder name in the header to change libraries. Cancel leaves the previous selection intact. If the saved database is missing, SESHAT-1221 asks again. Each computer remembers its own path under macOS Application Support or Windows Local AppData. The application continues to use `BENTEN-1221/library.json` so existing library selections carry over after the rename.

```text
Seshat Library/
├── archive.sqlite3
└── media/
```

Back up the old library before upgrading. The existing schema, article IDs, category IDs, relative image paths and article URLs continue to work. Libraries that predate permanent category IDs get an atomic one-time conversion when opened. There is no import step.

Wait for Saved, finish image imports, leave the editor and quit before moving the entire folder. Use one device at a time. Never merge separately edited copies. Keep the library outside application, build and distribution folders. SESHAT-1221 has no login or encryption. Protect your files and backups accordingly.

## Back up and restore

Choose Backup and save the ZIP to a separate location. It contains a SQLite snapshot and local media, including drafts, trash and images retained after deletion. To restore an old or new ZIP, extract it into a fresh folder, click the library name and select the folder directly containing archive.sqlite3. Only open trusted libraries.

## Capture and read

- Use Scribe for Archive articles and Compose for My work. Save writes both languages and all Details together. The first manual save creates a draft. Done assigns a permanent number in the destination list. Primary tags are optional.
- Discard restores the version you opened, including undoing manual saves from this session. For new entries this removes the draft. Exit anyway keeps the most recent manual saves. Failed saves keep the editor open.
- Paste formatted content into Original or Translation. Clipboard images and accessible public image URLs are imported into local media. Headings H2–H6 generate independent contents lists. Auto requires two headings, Always one. Review pasted headings and tables. Unsupported embeds, scripts and site styling are removed. Use the style menu to fix headings.
- Use the image button or drag a local image into the editor. Write a caption below an inline image. Images up to 20 MB and 40 megapixels are accepted. No remote image links are needed for reading.
- Settings groups tags, article types and frequent sources under TYPE, TAG and SOURCE. Drag a handle or focus it and use the up and down arrows to reorder items. Each library remembers its order. SNS stays first in TYPE. Type and tag names can change without changing article assignments or type icons. Reassign articles, drafts and trash before removing a type. SNS is built in because it has special title and author rules. Renaming a source shortcut leaves archived source names intact. Type a custom source directly or select a suggested name. Under ACCOUNTS, select a publishing platform to manage its Icons field and configure handles and URL prefixes. Choose a saved account for each publication.
- Added shows the local date of the first save, including drafts. Published shows the publication date entered in Details.
- Search matches authors, original and translated titles and subtitles. Existing libraries use these fields as soon as they open. An untitled SNS post displays its author or handle. Pin, comments, trash and restore are on the reading page. Trash has no automatic expiry.
- Collected originals and translations have independent attribution. Choose Me or Others for the translator. A blank third-party name displays as Unknown. Each language of a work has its own Publish Status and publication records with a platform, account, generated link, post ID and date. The reader shows published records and hides source buttons for blank post IDs. SNS posts can also store a separate translation handle. Empty attribution fields are omitted in the reader. Comments are shared. Saving an existing article updates it directly. There is no version history. Use Backup before large edits.

In Related Articles, search by number, author or title and choose Add. Drag the handle or use the arrow keys to reorder. Links between collected articles are mutual. A work citing an article appears under Referenced by on that article.

## Build from source

Use Node.js 24, npm, stable Rust with Cargo, and the Tauri 2 platform toolchain. Use Xcode Command Line Tools on macOS or Visual Studio C++ Build Tools and WebView2 on Windows. Run these commands in the project root.

```sh
npm ci
npm run build
npm test
npm run dev
```

Development builds load the compiled Vite output locally. Restart after frontend changes. To open a disposable library, run `npm run dev -- --library /absolute/path/to/empty-folder`. The application also accepts `--choose-library` to replace the default. A session started with `--library PATH` skips the preference file at startup.

| Command | Output |
| --- | --- |
| `npm run pack` on macOS | Builds the app, verifies startup with a disposable library, and replaces `dist/SESHAT-1221.app` |
| `npm run desktop -- --bundles nsis` on Windows | Windows installer under `src-tauri/target/release/bundle/nsis/` |
| `npm run test:ui` with Chrome installed | Playwright checks against Rust using a disposable database and an in-process test bridge |

The frontend uses TypeScript, Tailwind CSS, Tiptap, Lucide and [RetroUI](https://github.com/neobrutalism/neobrutalism/tree/d5fbc0e823bb66575f5372c3df03ee43be45c91b/components/retroui). Component sources and their MIT notice are in `src/components/retroui/`. Destructive confirmations use RetroUI Dialog with alert dialog semantics. Pagination uses RetroUI buttons.
