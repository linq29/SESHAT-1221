# BENTEN-1221 · Project and design guide

These instructions apply throughout this repository. Keep the UI, code comments and project documentation in English. Preserve collected text in its original language.

## Why this project exists

Think of the library as a book the owner carries between two cafés. One has a Mac, the other a Windows PC. Either computer can open the same book while the other is off.

BENTEN-1221 is a private digital clipping archive. The owner manually collects news, interviews, journals, social posts and reference material, often in English, Japanese or Chinese. A clipping should remain readable after its source changes or disappears. Preserve the author's wording, attribution and meaningful formatting. Give the owner a separate place for a translation, usually Chinese, and dated personal comments.

Design for three recurring tasks. Make capture quick, make an old clipping easy to find among thousands, and make long articles comfortable to reread. When choosing between a larger visual treatment and another readable row in the archive, favor the row. In the reader, favor generous line spacing.

## Protect the portable library

- Install the application separately on each computer. Carry the entire library folder containing `archive.sqlite3` and `media/`. Keep paths portable and machine-specific preferences outside the library.
- Assume one active device at a time. Keep the server on loopback. The current app has no login, password or encryption. Keep personal data, backups and real clippings out of source control and test fixtures.
- Keep editor assets and saved images local. Load Google Fonts when available and preserve system fallbacks so saved content remains readable offline. Skip embedded images when pasting formatted text into either editor. Preserve manual insertion, file drops and image-only file pastes. Show upload failures.
- Remember the selected folder in the per-user `library.json`. If the saved database is missing, prompt again. Cancel without changing the preference. Use `--library PATH` for temporary sessions and `--choose-library` to change the default.
- Preserve permanent integer IDs and URLs such as `/articles/128/`. Never renumber or fill deleted IDs. Use a disposable library for tests. A visual change should require no database migration or rewriting of saved HTML.

## Where to make changes

| File | Responsibility |
| --- | --- |
| `static/style.css` | Edit directly for tokens, layout, components, prose and breakpoints. Source launches use CSS directly. Packaged apps contain a copy. |
| `app.js` | Source of UI markup and behavior. Start with `archive()`, `results()`, `read()`, `edit()` or `manage()`. Preserve event hooks and IDs when changing markup. |
| `static/index.html` | Document shell and asset loading order. |
| `static/files.svg` | Archive folder illustration. Its colors are embedded in the SVG. |
| `benten.py` | Django routes, SQLite storage, HTML sanitization, uploads, backup and startup. |
| `desktop.py` | Native pywebview window and Waitress lifecycle on an automatically assigned loopback port. |
| `Start.command`, `Start.bat` | Prefer the packaged app in `dist/` and fall back to a desktop source launch. |
| `build_desktop.py` | PyInstaller packaging for the current operating system. |
| `README.md` | Setup, library selection, migration and recovery instructions. |

After editing `app.js`, run `npm ci` and `sh build.sh` from the project root in a compatible shell. Include the generated `static/app.js` with its source. Avoid hand-editing the bundle.

Use `python desktop.py` to check source changes in the native window. For browser testing, run `python benten.py --library PATH --port 8121` with a disposable library and an available port. To update packaged assets, run `python build_desktop.py` on the target OS with PyInstaller installed. Outputs are `dist/BENTEN.app` on macOS and `dist/BENTEN/BENTEN.exe` with its supporting files on Windows. Keep libraries outside `build/` and `dist/` because rebuilding replaces generated files.

## Visual direction

Use teal neo-brutalism for navigation and controls. Keep the character in the offset shadows, outlined shapes, bold typography and folder illustration. Reserve the strongest contrast for actions and selection. Keep the reading surface quiet. Avoid adding decorative panels around individual paragraphs, gradients or soft floating shadows.

### Current CSS baseline

These values describe the shipped stylesheet. They are starting points for future refinements. When changing a shared value, update the variable first and check literal colors separately.

| Role | Token or selector | Current value |
| --- | --- | --- |
| Text, outlines, shadows | `--ink` | `#121B19` |
| Primary action and links | `--teal` | `#00786D` |
| Banner, selection and hover | `--mint` | `#99E8D6` |
| Header | `--paper` | `#FBFAF5` |
| Page background | `:root` | `#F6F5ED` |
| Reading and editing surfaces | `article`, `.paper` | `#FFFFFF` |
| Pinned row | `.pinned` | `#FFF8D8` plus pin icon |
| Topic label | `em:not(.prose *)` | `#D0F5EC` |
| Outline | `--line` | `2px solid var(--ink)` |
| Panel shadow | `--shadow` | `4px 4px 0 var(--ink)` |

- Primary buttons use a 3px hard shadow. On press, shift 2px and remove the shadow. Corners are typically 4–6px. Preserve visible keyboard focus, disabled states and readable contrast.
- Keep the shell at `min(1190px, 92%)` as a baseline. The editor has a 320px details column. The reading grid allows 830px for the article including padding. Both use a 24px gap.
- At 900px and below, stack editor and reader columns, move contents above the article and wrap list rows. At 560px and below, tighten controls and reduce prose to 16px. Test just above and below both breakpoints.
- Scope changes carefully. The archive uses `em` for topic chips while pasted prose uses `em` for emphasis. Keep `[hidden]` effective when changing flex or grid layouts. Preserve the sticky toolbar, visible save state and reachable action buttons.

### Typography and language

| Context | Family and baseline |
| --- | --- |
| English interface and wordmark | IBM Plex Sans, 16px base, bold wordmark |
| Dates, counts, metadata and labels | IBM Plex Mono, typically 13px |
| Article titles, headings, captions and comments | Noto Sans with regional CJK fallbacks |
| Article body and quotations | Noto Sans, 18px with 1.9 line height on desktop |
| Code | Noto Sans Mono, 15px |
| Type symbols | Monochrome Noto Emoji, 24px |

Keep the Google Fonts request in `static/index.html` aligned with the family names in `static/style.css`. Preserve the regional stacks in `--sans`, `--serif` and `--sc` and the system fallbacks in `--ui` and `--mono`. Simplified Chinese uses SC, Japanese uses JP and Traditional Chinese uses TC. Preserve the content's `lang` attribute independently of the English interface. Check the Chinese translation of a Japanese article for correct glyphs and punctuation.

Keep reader and Tiptap editor typography aligned through `.prose`. Preserve paragraphs, bold, italic, headings, quotes, lists, links, ruby, tables and captions wherever supported. Strip source-site styling and unsafe markup. Keep the article title as H1. Generate each language's contents from its own H2–H6 headings. Auto shows contents from two headings, Always from one and Off hides them. Contents links scroll smoothly to the corresponding heading with a 35px top offset. Respect reduced motion and keep the active link highlighted without reloading the page.

## Product behavior to preserve during redesigns

- Archive is home. Keep the column order `TYPE · TAG · TITLE · SOURCE · PUBLISHED · ADDED · LANG`. TAG shows the primary topic. ADDED shows the local date of the first save, including drafts. Covers are optional. Keep extra topics and full metadata in the reader. Default order is pinned first, then newest additions.
- Above 900px, center both headers and values for TYPE, PUBLISHED, ADDED and LANG. Also center the TAG and TITLE headers. Size the TAG column to its content with 1em padding on each side. Limit chips to 6em, truncate with an ellipsis and expose the full label on hover.
- The default mappings are 📰 News, 🎙 Interview, 📓 Journal, 💬 SNS, 📚 Reference and 📄 Other. Custom types use 📄. Keep Settings, the type filter and the editor in sync. Use permanent IDs for article types, primary topics and additional topics. Rename labels in settings without rewriting articles or changing type icons. Never reuse deleted IDs. Reassign affected articles, drafts and trash before removing a type. Keep SNS fixed because it has special title and author rules.
- Untitled SNS posts show author or handle, with a post number as fallback. Never generate a title or excerpt from the body.
- Keep Settings in TYPE, TOPIC, SOURCE order and open TYPE first. Save drag and keyboard ordering per library. Keep SNS first with the same 56px minimum row height as its peers. Use labeled icons for rename and remove. Default new articles to the first non-SNS type when available.
- Search original and translated titles plus primary and additional topics. Only untitled SNS posts also match full original and translated body text. Exclude comments.
- Require one primary topic for archived articles. Allow additional topics and incomplete drafts. Keep frequent sources selectable and allow manual entry through Other. A duplicate URL triggers an inline notice without blocking save.
- Keep Original and Translation independently editable and readable, one at a time. Both share multiple private comments with creation and edit dates. Comment changes leave the article edit date intact.
- Preserve autosave, drafts, pinning, reversible trash and explicit permanent deletion. Keep failure messages visible and avoid losing edits when switching tabs.

## Before handing off a visual change

1. Check empty and populated archives, long multilingual titles, a pinned article and an untitled SNS post. Confirm all seven fields remain legible without page-wide horizontal scrolling.
2. Check desktop and narrow tablet layouts. Use browser mode for the 390px mobile check because the desktop window has a 640px minimum width. Tab through controls and verify focus, hover, pressed, selected and disabled states.
3. Paste a formatted article with mixed scripts, nested headings, emphasis, a quote and an image. Verify that the embedded image is skipped without a download or upload. Insert an image manually, compare editor and reader, switch languages and follow a contents link near the end of the article.
4. Verify existing clippings still render offline. If storage or paths changed, run `python -m unittest` and reopen an extracted test backup in another folder.
5. Distinguish browser checks from native macOS and Windows tests. Report any unverified behavior. Update this guide when a deliberate design decision changes the baseline.
