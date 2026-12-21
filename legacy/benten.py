"""BENTEN-1221 local archive. No database connection survives a request."""

import subprocess
import argparse, io, json, os, secrets, sqlite3, sys, threading, time, webbrowser, zipfile
from contextlib import contextmanager
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlsplit
import django, nh3
from bs4 import BeautifulSoup
from django.conf import settings
from django.core.wsgi import get_wsgi_application
from django.http import JsonResponse, FileResponse, Http404
from django.urls import path
from django.views.static import serve
from django.views.decorators.csrf import ensure_csrf_cookie
from PIL import Image
from waitress import serve as run

BASE = Path(__file__).resolve().parent
settings.configure(
    SECRET_KEY=secrets.token_hex(32),
    ALLOWED_HOSTS=["127.0.0.1"],
    ROOT_URLCONF=__name__,
    MIDDLEWARE=["django.middleware.csrf.CsrfViewMiddleware"],
    DATA_UPLOAD_MAX_MEMORY_SIZE=24000000,
)
django.setup()


def now():
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def db(write=False):
    c = sqlite3.connect(
        (root / "archive.sqlite3").as_uri() + "?mode=rw", uri=True, timeout=10
    )
    try:
        if write:
            c.execute("BEGIN IMMEDIATE")
        yield c
        c.commit()
    finally:
        c.close()


def init(folder, *, create=True):
    global root
    root = Path(folder).expanduser().resolve()
    f = root / "archive.sqlite3"
    if not create and not f.is_file():
        raise FileNotFoundError(f)
    if create:
        root.mkdir(exist_ok=True, parents=True)
    if create and not f.exists() and any(
        v for v in root.iterdir() if v.name not in [".DS_Store", "desktop.ini"]
    ):
        raise ValueError("Choose an empty folder or an existing BENTEN library.")
    if create and not f.exists():
        c = sqlite3.connect(f)
        c.executescript("""
        CREATE TABLE articles(id INTEGER PRIMARY KEY AUTOINCREMENT,doc TEXT,summary TEXT,body TEXT);
        CREATE TABLE settings(data TEXT);
        """)
        c.execute(
            "INSERT INTO settings VALUES(?)",
            (
                json.dumps(
                    dict(
                        topics=[],
                        sources=[
                            "Bilibili",
                            "X",
                            "Weibo",
                            "note",
                            "Zenn",
                            "Qiita",
                            "Formula 1",
                        ],
                    )
                ),
            ),
        )
        c.commit()
        c.close()
    with db(write=True) as c:
        migrate_categories(c)
    (root / "media").mkdir(exist_ok=True)


DEFAULT_TYPES = ["SNS", "News", "Interview", "Journal", "Reference", "Other"]


def settings_data(c):
    return json.loads(c.execute("SELECT data FROM settings").fetchone()[0])


def write_settings(c, cfg):
    c.execute("UPDATE settings SET data=?", (json.dumps(cfg),))


def register_category(cfg, kind, name):
    key = secrets.token_hex(16)
    cfg["categoryIds"][kind][name] = key
    if kind == "types" and name in DEFAULT_TYPES:
        cfg["typeIcons"][key] = name


def store_categories(a, cfg):
    """Store only references in both article documents and list summaries."""
    record = a.copy()
    ids = cfg["categoryIds"]
    record["typeId"] = ids["types"][record.pop("type")]
    primary = record.pop("primary")
    record["primaryId"] = ids["topics"][primary] if primary else ""
    record["extraIds"] = [ids["topics"][t] for t in record.pop("extra")]
    return record


def category_names(cfg):
    return {
        kind: {key: name for name, key in ids.items()}
        for kind, ids in cfg["categoryIds"].items()
    }


def resolve_categories(record, names):
    record["type"] = names["types"][record["typeId"]]
    key = record["primaryId"]
    record["primary"] = names["topics"][key] if key else ""
    record["extra"] = [names["topics"][key] for key in record["extraIds"]]
    return record


def migrate_categories(c):
    """Upgrade legacy names once, inside the same transaction as the ID map."""
    cfg = settings_data(c)
    if "categoryIds" in cfg:
        return
    cfg.setdefault("types", DEFAULT_TYPES.copy())
    cfg["types"] = ["SNS", *(t for t in cfg["types"] if t != "SNS")]
    cfg["categoryIds"] = {"types": {}, "topics": {}}
    cfg["typeIcons"] = {}
    for kind in cfg["categoryIds"]:
        for name in cfg[kind]:
            register_category(cfg, kind, name)
    for i, doc, summary in c.execute("SELECT id, doc, summary FROM articles"):
        article = json.loads(doc)
        # Keep historical labels even if an older settings list lost them.
        for kind, labels in (("types", [article["type"]]),
                             ("topics", [article["primary"], *article["extra"]])):
            for name in labels:
                if name and name not in cfg["categoryIds"][kind]:
                    cfg[kind].append(name)
                    register_category(cfg, kind, name)
        brief = json.loads(summary)
        for field in ("type", "primary", "extra"):
            brief[field] = article[field]
        c.execute(
            "UPDATE articles SET doc=?,summary=? WHERE id=?",
            (json.dumps(store_categories(article, cfg)),
             json.dumps(store_categories(brief, cfg)), i),
        )
    write_settings(c, cfg)


def clean(s):
    html = nh3.clean(
        s,
        tags=set(
            "p h2 h3 h4 h5 h6 strong em b i u s a ul ol li br hr blockquote pre code img sup sub table thead tbody tr th td ruby rt rp figure figcaption".split()
        ),
        attributes={
            "a": {"href"},
            "img": {"src", "alt", "title"},
            "td": {"colspan", "rowspan"},
            "th": {"colspan", "rowspan"},
        },
        url_schemes={"https", "http", "mailto"},
    )
    soup = BeautifulSoup(html, "html.parser")
    for im in soup.find_all("img"):
        if not im.get("src", "").startswith("/media/"):
            im.decompose()
    return str(soup), soup.get_text()


def save(c, a, cfg=None):
    if cfg is None:
        cfg = settings_data(c)
    if a.get("url") and urlsplit(a["url"]).scheme not in ("http", "https"):
        raise ValueError("Use an http or https URL.")
    texts = []
    for k in ["body", "translation"]:
        a[k], plain = clean(a.get(k, ""))
        texts.append(plain)
    if a["status"] == "archive" and (
        not a["primary"]
        or (a["type"] != "SNS" and not a["title"].strip())
        or not (texts[0].strip() or "<img " in a["body"])
    ):
        raise ValueError(
            "Add a primary topic, original content and a title (optional for SNS)."
        )
    a["extra"] = [t for t in a["extra"] if t != a["primary"]]
    if not a.get("id"):
        a["id"] = c.execute("INSERT INTO articles DEFAULT VALUES").lastrowid
        a["created"] = now()
    a["revision"] = secrets.token_hex(8)
    record = store_categories(a, cfg)
    summary = {
        k: v for k, v in record.items() if k not in ["body", "translation", "comments"]
    }
    search = (
        " ".join(texts).casefold()
        if a["type"] == "SNS" and not a["title"].strip()
        else ""
    )
    c.execute(
        "UPDATE articles SET doc=?,summary=?,body=? WHERE id=?",
        (json.dumps(record), json.dumps(summary), search, a["id"]),
    )
    return resolve_categories(record, category_names(cfg))


def get(c, i, cfg=None):
    row = c.execute("SELECT doc FROM articles WHERE id=?", (i,)).fetchone()
    if not row:
        raise ValueError("Article no longer available.")
    return resolve_categories(json.loads(row[0]), category_names(cfg or settings_data(c)))


def upload(request):
    f = request.FILES["file"]
    if f.size > 20000000:
        raise ValueError("Image exceeds 20 MB.")
    im = Image.open(f)
    if im.width * im.height > 40000000:
        raise ValueError("Image too large.")
    ext = {
        "JPEG": "jpg",
        "GIF": "gif",
        "PNG": "png",
        "WEBP": "webp",
        "AVIF": "avif",
    }.get(im.format)
    if not ext:
        raise ValueError("Unsupported image type.")
    im.verify()
    f.seek(0)
    name = secrets.token_hex(16) + "." + ext
    (root / "media" / name).write_bytes(f.read())
    return {"src": "/media/" + name}


def remove_category(c, kind, key):
    for i, raw in c.execute("SELECT id, summary FROM articles"):
        brief = json.loads(raw)
        if kind == "types":
            if brief["typeId"] == key:
                raise ValueError("Reassign this type first (including drafts and trash).")
            continue
        if brief["primaryId"] == key:
            raise ValueError("Reassign primary topic first (including drafts and trash).")
        if key in brief["extraIds"]:
            doc = json.loads(c.execute("SELECT doc FROM articles WHERE id=?", (i,)).fetchone()[0])
            brief["extraIds"] = doc["extraIds"] = [t for t in doc["extraIds"] if t != key]
            brief["revision"] = doc["revision"] = secrets.token_hex(8)
            c.execute("UPDATE articles SET doc=?, summary=? WHERE id=?",
                      (json.dumps(doc), json.dumps(brief), i))


def api(request, op):
    try:
        if request.method != "POST" or request.headers.get("Host") != host:
            return JsonResponse({}, status=403)
        if op == "upload":
            return JsonResponse(upload(request))
        p = json.loads(request.body)
        with db(op not in ("list", "get", "duplicate", "backup")) as c:
            cfg = settings_data(c)
            if op == "backup":
                import tempfile

                f = tempfile.TemporaryFile()
                with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
                    with tempfile.TemporaryDirectory() as d:
                        dest = sqlite3.connect(d + "/archive.sqlite3")
                        c.backup(dest)
                        dest.close()
                        z.write(d + "/archive.sqlite3", "archive.sqlite3")
                    for img in (root / "media").iterdir():
                        if img.is_file() and not img.is_symlink():
                            z.write(img, "media/" + img.name)
                f.seek(0)
                return FileResponse(f, as_attachment=True, filename="BENTEN-backup.zip")
            if op == "get":
                article = get(c, p["id"], cfg)
                if p.get("initial"):
                    return JsonResponse(
                        dict(article=article, config=cfg, library=root.name)
                    )
                return JsonResponse(article)
            if op in ("list", "duplicate"):
                names = category_names(cfg)
                rows = []
                q = p.get("q", "").strip().casefold()
                counts = dict(archive=0, draft=0, trash=0)
                for raw, hit in c.execute(
                    "SELECT summary, CASE WHEN ? <> '' THEN instr(body, ?) END "
                    "FROM articles ORDER BY id DESC",
                    (q, q),
                ):
                    a = resolve_categories(json.loads(raw), names)
                    if op == "duplicate":
                        if a["url"] == p["url"] and a["id"] != p.get("id"):
                            return JsonResponse({"id": a["id"]})
                        continue
                    counts[a["status"]] += 1
                    if a["status"] != p.get("status", "archive"):
                        continue
                    if p.get("typeId") and p["typeId"] != a["typeId"]:
                        continue
                    if p.get("topicId") and p["topicId"] not in [a["primaryId"], *a["extraIds"]]:
                        continue
                    topics = [a["primary"], *a["extra"]]
                    if any(
                        p.get(k) and p[k] != a[k] for k in ["type", "source", "lang"]
                    ):
                        continue
                    if p.get("topic") and p["topic"] not in topics:
                        continue
                    if (
                        q
                        and not hit
                        and not any(
                            q in s.casefold()
                            for s in [a["title"], a["translated"], *topics]
                        )
                    ):
                        continue
                    rows.append(a)
                rows.sort(
                    key=lambda a: (
                        a.get("pin", ""),
                        a["date"] if p.get("sort") == "Published" else a["id"],
                    ),
                    reverse=True,
                )
                start = p.get("page", 0) * 40
                return JsonResponse(
                    dict(
                        rows=rows[start : start + 40],
                        total=len(rows),
                        counts=counts,
                        config=cfg,
                        library=root.name,
                    )
                )
            if op == "config":
                kind = p["kind"]
                if kind not in ("types", "topics", "sources"):
                    raise ValueError("Unknown setting.")
                if "order" in p:
                    order = p["order"]
                    if not isinstance(order, list) or sorted(order) != sorted(cfg[kind]):
                        raise ValueError("Settings changed. Reopen Settings and try again.")
                    if kind == "types" and order[0] != "SNS":
                        raise ValueError("SNS must stay first.")
                    cfg[kind] = order
                    write_settings(c, cfg)
                    return JsonResponse(cfg)
                old = p["old"]
                new = p["new"].strip()
                if kind == "types" and old == "SNS":
                    raise ValueError("SNS has special title and author rules.")
                if not old and not new:
                    raise ValueError("Enter a name.")
                items = cfg[kind]
                if new == "Other" and kind == "sources":
                    raise ValueError("Other is reserved.")
                if new in items:
                    raise ValueError("Already exists.")
                position = items.index(old) if old else len(items)
                if kind != "sources":
                    ids = cfg["categoryIds"][kind]
                    if not old:
                        register_category(cfg, kind, new)
                    elif new:
                        ids[new] = ids.pop(old)
                    else:
                        key = ids[old]
                        remove_category(c, kind, key)
                        del ids[old]
                        if kind == "types":
                            cfg["typeIcons"].pop(key, None)
                if old:
                    items.pop(position)
                if new:
                    items.insert(position, new)
                write_settings(c, cfg)
                return JsonResponse(cfg)
            if p.get("id"):
                a = get(c, p["id"], cfg)
                if a["revision"] != p["revision"]:
                    raise ValueError(
                        "This article changed in another tab. Reload before editing."
                    )
            if op == "save":
                if "typeId" in p:
                    try:
                        resolve_categories(p, category_names(cfg))
                    except KeyError:
                        raise ValueError("Category removed. Reload the page.")
                if p["type"] not in cfg["types"]:
                    raise ValueError("Article type changed. Reload the page.")
                if (
                    p.get("id")
                    and p.get("before") is not None
                    and p.get("status") == "trash"
                ):
                    p["deleted"] = now()
                if not p.get("id") or any(
                    p.get(k) != a.get(k)
                    for k in (
                        "body",
                        "translation",
                        "title",
                        "translated",
                        "primary",
                        "extra",
                        "author",
                        "url",
                        "date",
                        "source",
                        "lang",
                        "type",
                        "cover",
                        "handle",
                        "progress",
                        "toc",
                    )
                ):
                    p["updated"] = now()
                return JsonResponse(save(c, p, cfg))
            if op == "delete" and a["status"] == "trash":
                c.execute("DELETE FROM articles WHERE id=?", (a["id"],))
                return JsonResponse({})
            if op == "comment":
                items = a["comments"]
                i = p["index"]
                if i < 0:
                    items.append(dict(text=p["text"], created=now()))
                elif p["text"]:
                    items[i].update(text=p["text"], edited=now())
                else:
                    items.pop(i)
                return JsonResponse(save(c, a, cfg))
            raise ValueError("Unknown action")
    except Exception as e:
        return JsonResponse({"error": str(e)}, status=400)


@ensure_csrf_cookie
def home(req, **kw):
    r = FileResponse(open(BASE / "static/index.html", "rb"), content_type="text/html")
    r["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'none'"
    )
    return r


urlpatterns = [
    path("", home),
    path("articles/<int:id>/", home),
    path("api/<str:op>", api),
    path("static/<path:path>", serve, {"document_root": BASE / "static"}),
    path(
        "media/<path:path>",
        lambda r, path: serve(r, path, document_root=root / "media"),
    ),
]


def choose_library():
    try:
        if sys.platform == "darwin":
            # Keep GUI event handling outside the server process.
            result = subprocess.run(
                [
                    "/usr/bin/osascript",
                    "-e",
                    """try
    set chosen to choose folder with prompt "BENTEN-1221 | Select your archive or a new empty folder"
    return POSIX path of chosen
on error number -128
    return ""
end try""",
                ],
                check=True,
                capture_output=True,
                encoding="utf-8",
            )
            folder = result.stdout.rstrip("\n")
        else:
            from tkinter import Tk, filedialog
            win = Tk()
            win.withdraw()
            folder = filedialog.askdirectory(
                title="BENTEN-1221 | Select your archive or a new empty folder"
            )
            win.destroy()
        return folder
    except Exception:
        return input("Library folder (full path): ").strip().strip('"')


def library_preference():
    if sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    elif os.name == "nt":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    return base / "BENTEN-1221" / "library.json"


def open_library(preference, *, choose=False):
    if not choose:
        try:
            folder = json.loads(preference.read_text(encoding="utf-8"))
            if isinstance(folder, str) and Path(folder).is_absolute():
                init(folder, create=False)
                return
        except FileNotFoundError:
            pass
        except (OSError, ValueError, sqlite3.Error, RuntimeError) as error:
            print(f"Cannot reopen saved library: {error}", file=sys.stderr)

    while True:
        folder = choose_library()
        if not folder:
            raise SystemExit(0)
        try:
            init(folder)
            break
        except (OSError, ValueError, sqlite3.Error, RuntimeError) as error:
            print(f"Cannot open library: {error}", file=sys.stderr)

    try:
        preference.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        temp = preference.with_suffix(".tmp")
        temp.write_text(json.dumps(str(root), ensure_ascii=False), encoding="utf-8")
        temp.replace(preference)
    except OSError as error:
        print(f"Cannot remember library: {error}", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--library", help="Open a library for this session only")
    selection.add_argument("--choose-library", action="store_true", help="Choose a new default library")
    parser.add_argument("--port", type=int, default=8121)
    args = parser.parse_args()
    if args.library:
        init(args.library)
    else:
        open_library(library_preference(), choose=args.choose_library)
    host = "127.0.0.1:" + str(args.port)
    print("http://" + host, root, flush=True)
    if not args.library:
        threading.Timer(1, webbrowser.open, args=["http://" + host]).start()
    run(
        get_wsgi_application(),
        host="127.0.0.1",
        port=args.port,
        threads=8,
        max_request_body_size=26000000,
    )
