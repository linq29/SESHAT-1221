# BENTEN-1221

A single-user desktop clipping library for macOS and Windows. The app listens on 127.0.0.1 only. There is no password or encryption. Keep private archives and backups on a trusted device.

## First launch

1. On macOS open `BENTEN.app`. On Windows keep the full BENTEN folder together and open `BENTEN.exe` with the Microsoft Edge WebView2 Runtime installed. These builds include Python. See Development to build from source.
2. Select the existing folder containing `archive.sqlite3` and `media`, or choose an empty folder outside the app. The app remembers this location on each computer. If the database becomes unavailable, choose another folder or cancel without changing the preference.
3. Use one instance per library. The desktop window uses a private WebView session and an automatically assigned loopback port. Google Fonts are requested online with system font fallbacks when offline.

### Upgrading older libraries

Back up your library before upgrading and update BENTEN on every device. The first time this version opens a legacy library, it converts type and topic names to stable IDs in one SQLite transaction. Previously saved labels missing from Settings are restored as separate entries. Older versions cannot read the converted article format. To return to an older release, restore the pre-upgrade backup in a separate folder.

## Carry your library

Wait for Saved and all image imports to finish. Click Back or Done, then quit BENTEN. Safely eject your drive or copy the entire library folder. On the other computer launch its local copy of the app and choose that folder. All media references are relative to the archive. Never merge two separately edited copies. For cloud transfers, transfer a closed snapshot and fully download it before reopening.

Backup downloads a ZIP containing a SQLite snapshot and media. Make backups to a separate device. To restore, extract to a fresh folder and choose that folder on launch. Open only libraries you trust. Uploaded media stays in the media folder even after an article is permanently deleted. This avoids breaking shared references. Backups also include those files and drafts.

## Capture and read

- New article opens a draft. The first change triggers autosave after about one second. Back keeps a draft. Add to archive requires body content, one primary topic and a title except for SNS. An incomplete edit of an already archived article must meet these requirements before it can save.
- Paste formatted content into Original or Translation. Images embedded in pasted text are skipped. Headings H2–H6 generate independent contents lists. Auto requires two headings, Always one. Review pasted headings and tables. Unsupported embeds, scripts and site styling are removed. Use the style menu to fix headings.
- Use the image button or drag a local image into the editor. Images up to 20 MB and 40 megapixels are accepted. No remote image links are needed for reading.
- Settings groups topics, article types and frequent sources under TYPE, TOPIC and SOURCE. Drag a handle or focus it and use the up and down arrows to reorder items. Each library remembers its order. SNS stays first in TYPE. Type and topic names can change without changing article assignments or type icons. Reassign articles, drafts and trash before removing a type. SNS is built in because it has special title and author rules. Renaming a source shortcut leaves archived source names intact. Select Other to enter a custom name.
- Added shows the local date of the first save, including drafts. Published shows the publication date entered in Details.
- Search matches both titles and all topics, plus the full original and translated text of untitled SNS posts. An untitled post displays its author or handle. Pin, comments, trash and restore are on the reading page. Trash has no automatic expiry.
- Original and Translation are separate tabs. Comments are shared. Saving an existing article updates it directly. There is no version history. Use Backup before large edits.

## Development

Use Python 3.12 or 3.13 in a virtual environment. Install `requirements.txt` and run `python desktop.py`. Use `--choose-library` to replace the remembered library or `--library PATH` for a single session. Start.command and Start.bat prefer an existing desktop build and otherwise bootstrap a source launch.

To package on each target OS, install `pyinstaller>=6,<7` in that environment and run `python build_desktop.py`. Output is `dist/BENTEN.app` on macOS or `dist/BENTEN/BENTEN.exe` with supporting files on Windows. Keep libraries outside the build directories, which are replaced on rebuild.

### Browser development mode

Run `python -m pip install -r requirements.txt` in a virtual environment, then `python benten.py --library "/absolute/path/to/library" --port 8121`. This command does not auto-open a browser. Run `python -m unittest` for storage tests. The UI is prebuilt. To rebuild after editing app.js run `npm ci` and `sh build.sh` with a recent Node installation. Edit static/style.css directly for layout and typography. The SQLite schema is created in benten.py. The application uses Django WSGI, Waitress, SQLite, Tiptap, DOMPurify and nh3. See THIRD-PARTY.txt for bundled license notices.
