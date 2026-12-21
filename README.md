# SESHAT-1221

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

- New article opens a draft. The first change triggers autosave after about one second. Back keeps a draft. Done saves to the archive and requires body content, one primary topic and a title except for SNS. Use Cancel to restore the state from when the editor opened, including after an autosave. An incomplete edit of an already archived article must meet these requirements before it can save.
- Paste formatted content into Original or Translation. Clipboard images and accessible public image URLs are imported into local media. Headings H2–H6 generate independent contents lists. Auto requires two headings, Always one. Review pasted headings and tables. Unsupported embeds, scripts and site styling are removed. Use the style menu to fix headings.
- Use the image button or drag a local image into the editor. Write a caption below an inline image. Images up to 20 MB and 40 megapixels are accepted. No remote image links are needed for reading.
- Settings groups topics, article types and frequent sources under TYPE, TOPIC and SOURCE. Drag a handle or focus it and use the up and down arrows to reorder items. Each library remembers its order. SNS stays first in TYPE. Type and topic names can change without changing article assignments or type icons. Reassign articles, drafts and trash before removing a type. SNS is built in because it has special title and author rules. Renaming a source shortcut leaves archived source names intact. Select Other to enter a custom name.
- Added shows the local date of the first save, including drafts. Published shows the publication date entered in Details.
- Search matches authors, original and translated titles and subtitles. Existing libraries use these fields as soon as they open. An untitled SNS post displays its author or handle. Pin, comments, trash and restore are on the reading page. Trash has no automatic expiry.
- Original and Translation each have their own subtitle, URL, author, source and publication date. SNS posts can also store a separate translation handle. Empty attribution fields are omitted in the reader. Comments are shared. Saving an existing article updates it directly. There is no version history. Use Backup before large edits.

In Related Contents at the bottom of an archived article, search by ID or title and choose Add. The link appears on both articles, follows title changes and can be removed from either side.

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
