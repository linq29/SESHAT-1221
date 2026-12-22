# SESHAT-1221 · Project and design guide

These instructions apply throughout this repository. Keep the UI, code comments and project documentation in English. Preserve collected text in its original language.

## Why this project exists

Think of the library as a book the owner carries between two cafés. One has a Mac, the other a Windows PC. Either computer can open the same book while the other is off.

SESHAT-1221 is a private digital clipping archive. The owner manually collects news, interviews, journals, social posts and reference material, often in English, Japanese or Chinese. A clipping should remain readable after its source changes or disappears. Preserve the author's wording, attribution and meaningful formatting. Give the owner a separate place for a translation, usually Chinese, and dated personal comments.

Design for three recurring tasks. Make capture quick, make an old clipping easy to find among thousands, and make long articles comfortable to reread. When choosing between a larger visual treatment and another readable row in the archive, favor the row. In the reader, favor generous line spacing.

## Protect the portable library

- Install the application separately on each computer. Carry the entire library folder containing `archive.sqlite3` and `media/`. Keep paths portable and machine-specific preferences outside the library.
- Assume one active device at a time. Use Tauri IPC and local assets. Do not introduce an HTTP listener. The current app has no login, password or encryption. Keep personal data, backups and real clippings out of source control and test fixtures.
- Keep editor assets and saved images local. Load Google Fonts when available and preserve system fallbacks so saved content remains readable offline. Import pasted images into local media in either editor. Use image data from the clipboard when available and download public HTTP or HTTPS image URLs when needed. Preserve manual insertion, file drops and image-only file pastes. Show import failures and allow captions on inline images.
- Remember the selected folder in the per-user `library.json`. If the saved database is missing, prompt again. Cancel without changing the preference. Use `--library PATH` for temporary sessions and `--choose-library` to change the default.
- Preserve permanent integer IDs and URLs such as `/articles/128/`. Never renumber or fill deleted IDs. Use a disposable library for tests. A visual change should require no database migration or rewriting of saved HTML.

## Where to make changes

| File | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/model.ts`, `src/api.ts` | Application state and library selection, article models and display helpers, and Tauri IPC and media |
| `src/Archive.tsx`, `src/Reader.tsx`, `src/Settings.tsx` | Lists, reading and settings |
| `src/editor/` | Compose view, save queue, rich text editor and date picker |
| `src/content.ts` | Shared HTML sanitization and display, and paste cleanup |
| `src/ui.tsx`, `src/components/retroui/` | Local compositions and official components. Preserve the upstream MIT notice. |
| `src/style.css`, `index.html`, `public/files.svg` | Tailwind theme, fonts, responsive layout and illustration |
| `src-tauri/src/main.rs` | Desktop integration, native pickers, library preference and local image protocol |
| `src-tauri/src/lib.rs`, `categories.rs`, `files.rs` | SQLite transactions and list assembly, category migration, uploads and ZIP snapshots |
| `src-tauri/src/search.rs` | Author and title search and tag filtering |
| `src-tauri/icon.png`, `src-tauri/icons/` | Source artwork and generated desktop icons |
| `src-tauri/tauri.conf.json`, `src-tauri/capabilities/` | Window, packaging and permissions |

Work from the project root. Use `npm ci`, `npm run build`, `npm test` and `npm run test:ui`. The UI test uses Chrome with intercepted requests and a Rust example restricted to a temporary library. Use `npm run dev -- --library PATH` for a native disposable session. Keep assets in the Vite build and use the native WebView. Build a Windows installer after an update only when the owner explicitly requests one. Test releases on both target systems where available. See README for packaging commands.

### `update` trigger

When the owner sends `update` as a standalone request, read the root `update.md` in full. Check each item against the current implementation, tests and applicable Library migration records. Implement pending items, preserve existing work and verify the results. Follow the owner's latest decisions and the explicit exceptions in that file over older defaults below. Report blockers promptly and continue independent work. Record verified completion and remaining issues in `update.md`. Never repeat a completed one-time migration or apply personal data changes to another Library. Follow the release steps in that file when the update is complete.

### `pack` trigger

When the owner sends `pack` as a standalone request, run `npm run pack` from the project root. The command verifies that the macOS app bundle starts with a disposable library before replacing `dist/SESHAT-1221.app`. The requested output is the runnable `.app` bundle only. Keep existing installers and compressed archives intact.

## Visual direction

Use the RetroUI light theme with a teal primary color, square corners, black 2px borders and hard shadows. Primary is #2dd4bf, hover #14b8a6, accent #fae583, pinned row #fff8d6, background #f5ece7 and card #fff. Keep the reading surface quiet and preserve visible keyboard focus. Use the official Button, Input, Textarea, Select, Checkbox, Table, Badge, Tabs, Dialog, Tooltip, Sonner, Menu and Popover. Compose alert dialogs, pagination and toolbar controls from those components. Keep file and directory selection native.

- Keep the shell at `min(1190px, 92%)` as a baseline. The editor has a 320px details column. The reading grid allows up to 830px for the article including padding and reserves at least 200px for a visible side-by-side contents column. Both use a 24px gap.
- At 900px and below, stack editor and reader columns, move contents above the article and wrap list rows. At 560px and below, tighten controls and reduce prose to 16px. Test just above and below both breakpoints.
- Scope changes carefully. The archive uses Badge for tag chips while pasted prose uses `em` for emphasis. Keep `[hidden]` effective when changing flex or grid layouts. Preserve the sticky toolbar, visible save state and reachable action buttons.
- Text fields and the rich-text editor use the primary teal caret. Focused text fields tint their existing border and omit the outer focus outline.

### Typography and language

| Context | Family and baseline |
| --- | --- |
| Interface, wordmark and large titles | IBM Plex Sans with regional CJK and system fallbacks |
| Dates, counts, metadata and labels | IBM Plex Mono, typically 13px |
| Inline article headings and captions | Noto Sans with regional CJK fallbacks. Heading weight is capped at 700. |
| Comments | Noto Sans SC with Simplified Chinese system fallbacks and 1em vertical padding on comment text |
| Article body and quotations | Noto Sans while editing and Noto Serif while reading, 18px with 1.9 line height on desktop |
| Date picker | IBM Plex Sans, 10pt minimum. Enter confirms a date. |
| Code | Noto Sans Mono, 15px |
| Type symbols | Monochrome Noto Emoji, 24px |

Keep the Google Fonts request in `index.html` aligned with the family names in `src/style.css`. Preserve the regional stacks in `--sans`, `--serif` and `--sc` and the system fallbacks in `--ui` and `--mono`. Simplified Chinese uses SC, Japanese uses JP and Traditional Chinese uses TC. Preserve the content's `lang` attribute independently of the English interface. Check the Chinese translation of a Japanese article for correct glyphs and punctuation.

Share prose spacing and formatting between the reader and Tiptap through `.prose`. Preserve paragraphs, bold, italic, headings, quotes, lists, links, ruby, tables and captions wherever supported. Strip source-site styling and unsafe markup. Keep the article title as H1. Generate each language's contents from its own H2–H6 headings. Auto shows contents from two headings, Always from one and Off hides them. Contents links scroll smoothly to the corresponding heading with a 35px top offset. Respect reduced motion and keep the active link highlighted without reloading the page.

## Product behavior to preserve during redesigns

- Archive is home. Keep the column order `TYPE · TAG · TITLE · AUTHOR · PUBLISHED · ADDED · LANG`. TAG shows the primary tag as a pill. AUTHOR shows the author or falls back to the source. Keep filters in Type, Tag, Language and Added order. ADDED shows the local date of the first save, including drafts. Covers are optional. Keep extra tags and full metadata in the reader. Default order is pinned first, then newest additions.
- Above 900px, center both headers and values for TYPE, PUBLISHED, ADDED and LANG. Also center the TAG and TITLE headers. Size the TAG column to its content with 1em padding on each side. Limit chips to 6em, truncate with an ellipsis and expose the full label on hover.
- The default mappings are 💬 SNS, 📰 NEWS, 🎙 INTV, 📝 REVW, 📓 JOUR, 📚 REF and 📄 Other. Custom types use 📄. Keep Settings, the type filter and the editor in sync. Use permanent IDs for article types, primary tags and additional tags. Rename labels in settings without rewriting articles or changing type icons. Never reuse deleted IDs. Reassign affected articles, drafts and trash before removing a type. Keep SNS fixed because it has special title and author rules.
- Keep Related Articles titles on one line. Use an ellipsis for overflow, expose the full title on hover and keep the remove icon on the right.
- Fit the Archive TITLE preview to one line in the available column width, allowing space for the pin. Use CSS ellipsis on overflow and expose the full title on hover and to assistive technology.
- Untitled SNS posts show author or handle, with a post number as fallback. Display handles with one leading `@`. Preserve SNS line breaks and blank lines. Never generate a title or excerpt from the body.
- Keep Settings in TYPE, TAG, SOURCE, ACCOUNTS order and open TYPE first. Save drag and keyboard ordering per library. Keep SNS first with the same 56px minimum row height as its peers. Use labeled icons for rename and remove. Default new articles to the first non-SNS type when available.
- Search authors, original and translated titles and subtitles. Use the existing article summaries so older libraries do not need a search index rebuild.
- Allow optional primary and additional tags and incomplete drafts. Match preset sources while typing and accept manual values. A duplicate URL triggers an inline notice without blocking save.
- In both readers, order the title, subtitle, metadata, tag pills and content vertically. Put each source button before the attribution and date. Use “Published as … at …” for works. Share a 2px solid pill border across readers, archive and editor.
- Keep Original and Translation independently editable and readable, one at a time. Each language may have its own optional subtitle, URL, author, source, publication date and SNS handle. The reader omits empty attribution fields for the selected language. Show separate Archive fields in order (Source button, author, bold platform, date). Each work row shows Source, Published as handle at platform, then date. Place translator credit outside work rows. Both share multiple private comments with creation and edit dates. Comment changes leave the article edit date intact.
- Scribe creates Archive articles. Compose creates My work entries. Keep public article and work numbers independent of each other and of internal draft keys. Use /articles/ and /works/ routes. Preserve legacy article links.
- Save both languages and Details together with one manual Save button. Align Done with the right edge of Details and use uppercase status text in --muted-foreground. Back returns with saved edits and prompts for unsaved input. Discard restores the opening snapshot. Exit anyway keeps manual saves. Done finishes to the appropriate list. Preserve drafts, pinning, reversible trash, explicit permanent deletion, unsaved input on errors and independent scroll positions.
- Each work language owns a Publish Status and dated publication records. Display records only for Published, and omit source buttons for blank Post IDs. Keep publishing platforms under ACCOUNTS independent of collection sources. Select configured accounts only. Store accounts and source icons per Library. Keep translator choices Me and Others, rendering missing third-party names as Unknown. Works reference archived articles and generate Referenced by on those articles. Share links and comments between languages.

## Before handing off a visual change

1. Check empty and populated archives, long multilingual titles, a pinned article and an untitled SNS post. Confirm all seven fields remain legible without page-wide horizontal scrolling.
2. Check desktop and narrow tablet layouts. The application minimum width is 50% of the current display. Prioritize desktop layouts and independent text and Details scrolling. Tab through controls and verify focus, hover, pressed, selected and disabled states.
3. Paste a formatted article with mixed scripts, nested headings, emphasis, a quote and an image. Verify that the pasted image is stored locally. Insert and caption an image manually, compare editor and reader, switch languages and follow a contents link near the end of the article.
4. Verify existing clippings still render offline. If storage or paths changed, run `npm test` and reopen an extracted test backup in another folder.
5. Distinguish browser checks from native macOS and Windows tests. Report any unverified behavior. Update this guide when a deliberate design decision changes the baseline.
