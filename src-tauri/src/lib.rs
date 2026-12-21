use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OpenFlags, TransactionBehavior};
use serde_json::{json, Value};
use std::{fs, io::Write, path::Path};
mod categories;
pub mod files;
mod search;
fn token() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}
fn string(v: &Value) -> Result<&str> {
    v.as_str().context("Expected text")
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn array(v: &Value) -> Result<&Vec<Value>> {
    v.as_array().context("Expected a list")
}
fn connect(root: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(
        root.join("archive.sqlite3"),
        OpenFlags::SQLITE_OPEN_READ_WRITE,
    )?;
    db.busy_timeout(std::time::Duration::from_secs(10))?;
    Ok(db)
}
fn config(db: &Connection) -> Result<Value> {
    Ok(db.query_row("SELECT data FROM settings", [], |r| r.get(0))?)
}
pub fn init(root: &Path, create: bool) -> Result<()> {
    let file = root.join("archive.sqlite3");
    if !file.is_file() {
        ensure!(create, "Library missing");
        fs::create_dir_all(root)?;
        for entry in fs::read_dir(root)? {
            ensure!(
                matches!(
                    entry?.file_name().to_str(),
                    Some(".DS_Store" | "desktop.ini")
                ),
                "Choose an empty folder or an existing SESHAT-1221 library."
            )
        }
        let tmp = tempfile::NamedTempFile::new_in(root)?;
        {
            let db = Connection::open(tmp.path())?;
            db.execute_batch("CREATE TABLE articles(id INTEGER PRIMARY KEY AUTOINCREMENT,doc TEXT,summary TEXT,body TEXT); CREATE TABLE settings(data TEXT);")?;
            db.execute("INSERT INTO settings VALUES(?)",[json!({"topics":[],"sources":["Bilibili","X","Weibo","note","Zenn","Qiita","Formula 1"]})])?;
        }
        tmp.persist_noclobber(file)?;
    }
    let mut c = connect(root)?;
    let db = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    db.prepare("SELECT id,doc,summary,body FROM articles")?;
    categories::migrate(&db, config(&db)?)?;
    let cfg = config(&db)?;
    for k in ["types", "topics", "sources"] {
        array(&cfg[k])?;
    }
    ensure!(cfg["types"][0] == "SNS", "Invalid library settings");
    fs::create_dir_all(root.join("media"))?;
    ensure!(
        !root.join("media").is_symlink(),
        "Expected a local media folder"
    );
    db.commit()?;
    Ok(())
}
fn get(db: &Connection, id: i64) -> Result<Value> {
    Ok(db
        .query_row("SELECT doc FROM articles WHERE id=?", [id], |r| r.get(0))
        .context("Article unavailable")?)
}
fn write_doc(db: &Connection, a: &mut Value, search: Option<String>) -> Result<()> {
    a["revision"] = json!(token());
    let mut brief = a.clone();
    for k in ["body", "translation", "comments"] {
        brief.as_object_mut().context("Invalid article")?.remove(k);
    }
    ensure!(
        db.execute(
            "UPDATE articles SET doc=?,summary=?,body=coalesce(?,body) WHERE id=?",
            params![a.clone(), brief, search, a["id"].as_i64()]
        )? == 1,
        "Article missing"
    );
    Ok(())
}
fn clean(s: &str) -> String {
    let tags = "p h2 h3 h4 h5 h6 strong em b i u s a ul ol li br hr blockquote pre code img sup sub table thead tbody tr th td ruby rt rp figure figcaption";
    ammonia::Builder::new()
        .tags(tags.split_whitespace().collect())
        .generic_attributes(Default::default())
        .tag_attributes(
            [
                ("a", vec!["href"]),
                ("img", vec!["src", "alt", "title"]),
                ("td", vec!["rowspan", "colspan"]),
                ("th", vec!["rowspan", "colspan"]),
            ]
            .into_iter()
            .map(|(k, v)| (k, v.into_iter().collect()))
            .collect(),
        )
        .url_schemes(["http", "https", "mailto"].into_iter().collect())
        .attribute_filter(|tag, key, val| {
            if tag == "img" && key == "src" && !files::valid(val) {
                None
            } else {
                Some(val.into())
            }
        })
        .clean(s)
        .to_string()
}
const EDITABLE: &str = "body translation title subtitle translated primaryId extraIds author url date source lang typeId cover handle progress toc";

fn plain_text(html: &Value) -> String {
    scraper::Html::parse_fragment(text(html))
        .root_element()
        .text()
        .collect()
}

fn untitled_sns(cfg: &Value, a: &Value) -> bool {
    cfg["categoryIds"]["types"]["SNS"] == a["typeId"] && text(&a["title"]).trim().is_empty()
}

fn save(db: &Connection, cfg: &Value, mut a: Value, old: &Value) -> Result<Value> {
    let url = text(&a["url"]);
    ensure!(
        url.is_empty()
            || matches!(tauri::Url::parse(url),Ok(u) if matches!(u.scheme(),"http"|"https")),
        "Use an http or https URL."
    );
    ensure!(
        matches!(text(&a["status"]), "archive" | "draft" | "trash"),
        "Invalid status"
    );
    let has = |k: &str, id: &Value| {
        cfg["categoryIds"][k]
            .as_object()
            .is_some_and(|m| m.values().any(|v| v == id))
    };
    let primary = a["primaryId"].clone();
    ensure!(
        has("types", &a["typeId"]) && (primary == "" || has("topics", &primary)),
        "Unknown category"
    );
    let extras = a["extraIds"].as_array_mut().context("Missing topics")?;
    extras.retain(|v| *v != primary);
    ensure!(extras.iter().all(|v| has("topics", v)), "Unknown topic");
    for k in ["body", "translation"] {
        if old[k] != a[k] {
            a[k] = json!(clean(text(&a[k])))
        }
    }
    if a["status"] == "archive" {
        ensure!(
            primary != ""
                && (untitled_sns(cfg, &a) || !text(&a["title"]).trim().is_empty())
                && (!plain_text(&a["body"]).trim().is_empty()
                    || text(&a["body"]).contains("<img src=")
                    || text(&a["body"]).contains(" src=\"/media/")),
            "Add a primary topic, original content and a title (optional for SNS)."
        );
    }
    if old.is_null() {
        db.execute("INSERT INTO articles DEFAULT VALUES", [])?;
        a["id"] = json!(db.last_insert_rowid());
        a["created"] = json!(now());
    } else {
        a["created"] = old["created"].clone();
        a["updated"] = old["updated"].clone();
        a["comments"] = old["comments"].clone();
    }
    if old.is_null() || EDITABLE.split_whitespace().any(|k| a[k] != old[k]) {
        a["updated"] = json!(now());
    }
    if a["status"] == "trash" && old["status"] != "trash" {
        a["before"] = old["status"].clone();
        a["deleted"] = json!(now());
    }
    let search = search::body_text(cfg, &a);
    write_doc(db, &mut a, Some(search))?;
    Ok(a)
}
fn list(db: &Connection, cfg: &Value, p: &Value) -> Result<Value> {
    let query = search::Query::new(cfg, text(&p["q"]))?;
    let mut counts = json!({"archive":0,"draft":0,"trash":0});
    let mut rows = vec![];
    let mut stmt = db.prepare(
        "SELECT summary,CASE WHEN ?='' THEN 0 ELSE instr(coalesce(body,''),?) END
       FROM articles ORDER BY id DESC",
    )?;
    let term = query.term();
    for row in stmt.query_map([term, term], |r| {
        Ok((r.get::<_, Value>(0)?, r.get::<_, i64>(1)?))
    })? {
        let (a, hit) = row?;
        let status = string(&a["status"])?;
        counts[status] = json!(counts[status].as_u64().unwrap_or(0) + 1);
        if status != p["status"].as_str().unwrap_or("archive")
            || ["typeId", "source", "lang"]
                .iter()
                .any(|k| !text(&p[k]).is_empty() && p[k] != a[k])
        {
            continue;
        }
        if !text(&p["topicId"]).is_empty() && !search::has_topic(&a, &p["topicId"]) {
            continue;
        }
        if !query.matches(&a, hit != 0) {
            continue;
        }
        rows.push(a)
    }
    rows.sort_by(|a, b| {
        text(&b["pin"]).cmp(text(&a["pin"])).then_with(|| {
            if p["sort"] == "Published" {
                text(&b["date"]).cmp(text(&a["date"]))
            } else {
                std::cmp::Ordering::Equal
            }
        })
    });
    let start = p["page"].as_u64().unwrap_or_default() as usize;
    Ok(
        json!({"counts":counts,"total":rows.len(),"rows":rows.iter().skip(start.saturating_mul(40)).take(40).collect::<Vec<_>>()}),
    )
}
pub fn run(root: &Path, op: &str, p: Value) -> Result<Value> {
    run_operation(root, op, p, None)
}

pub struct EditSession {
    key: String,
    initial: Value,
    id: Value,
    revision: Value,
}

pub fn run_with_editor(
    root: &Path,
    op: &str,
    p: Value,
    editor: &mut Option<EditSession>,
) -> Result<Value> {
    run_operation(root, op, p, Some(editor))
}

fn run_operation(
    root: &Path,
    op: &str,
    mut p: Value,
    editor: Option<&mut Option<EditSession>>,
) -> Result<Value> {
    let session_key = if matches!(op, "editSave" | "cancelEdit") {
        ensure!(editor.is_some(), "No active editor");
        Some(string(&p["session"])?.to_owned())
    } else {
        None
    };
    let current_session = editor
        .as_deref()
        .and_then(Option::as_ref)
        .filter(|session| Some(&session.key) == session_key.as_ref());
    let mut original = Value::Null;
    let finish = op == "editSave" && p["finish"] == true;
    let op = if op == "editSave" {
        p = p["article"].take();
        if let Some(session) = current_session {
            ensure!(
                session.id == p["id"] && session.revision == p["revision"],
                "This article changed. Reopen before editing."
            );
        }
        "save"
    } else {
        op
    };
    if op == "upload" {
        return files::upload(root, string(&p["data"])?);
    }
    if op == "importImage" {
        return files::import_image(root, string(&p["url"])?);
    }
    let mut c = connect(root)?;
    let read = matches!(op, "get" | "list" | "duplicate" | "configRead");
    let db = c.transaction_with_behavior(if read {
        TransactionBehavior::Deferred
    } else {
        TransactionBehavior::Immediate
    })?;
    let cfg = config(&db)?;
    let result = match op {
        "configRead" => cfg,
        "list" => list(&db, &cfg, &p)?,
        "duplicate" => db.query_row(
            "SELECT max(id) FROM articles WHERE id!=? AND json_extract(summary,'$.url')=?",
            params![p["id"].as_i64().unwrap_or_default(), string(&p["url"])?],
            |r| r.get::<_, Value>(0),
        )?,
        "config" => categories::configure(&db, cfg, p)?,
        "save" if p["id"].is_null() => save(&db, &cfg, p, &Value::Null)?,
        _ => {
            let id = p["id"].as_i64().context("Missing ID")?;
            let mut a = get(&db, id)?;
            if op == "get" {
                return Ok(a);
            }
            ensure!(
                a["revision"] == p["revision"],
                "This article changed. Reopen before editing."
            );
            match op {
                "save" => {
                    if session_key.is_some() && current_session.is_none() {
                        original = a.clone();
                    }
                    save(&db, &cfg, p, &a)?
                }
                "cancelEdit" => {
                    let session = current_session.context("Edit session unavailable")?;
                    ensure!(
                        session.id == id && session.revision == a["revision"],
                        "This article changed. Reopen before editing."
                    );
                    if session.initial.is_null() {
                        ensure!(a["status"] == "draft", "Only a new draft can be discarded.");
                        db.execute("DELETE FROM articles WHERE id=?", [id])?;
                        Value::Null
                    } else {
                        let mut restored = session.initial.clone();
                        let search = search::body_text(&cfg, &restored);
                        write_doc(&db, &mut restored, Some(search))?;
                        restored
                    }
                }
                "delete" if a["status"] == "trash" => {
                    db.execute("DELETE FROM articles WHERE id=?", [id])?;
                    Value::Null
                }
                "comment" if a["status"] != "trash" => {
                    let comments = a["comments"].as_array_mut().context("Invalid comments")?;
                    let i = p["index"].as_i64().context("Missing index")?;
                    let s = string(&p["text"])?.trim();
                    if i < 0 {
                        ensure!(!s.is_empty(), "Empty comment");
                        comments.push(json!({"text":s,"created":now()}))
                    } else {
                        let i = i as usize;
                        ensure!(i < comments.len(), "Unknown comment");
                        if s.is_empty() {
                            comments.remove(i);
                        } else {
                            comments[i]["text"] = json!(s);
                            comments[i]["edited"] = json!(now());
                        }
                    }
                    write_doc(&db, &mut a, None)?;
                    a
                }
                _ => bail!("Unknown action"),
            }
        }
    };
    db.commit()?;
    if let (Some(editor), Some(key)) = (editor, session_key) {
        if op == "cancelEdit" || finish {
            *editor = None;
        } else if let Some(session) = editor.as_mut().filter(|session| session.key == key) {
            session.id = result["id"].clone();
            session.revision = result["revision"].clone();
        } else {
            *editor = Some(EditSession {
                key,
                initial: original,
                id: result["id"].clone(),
                revision: result["revision"].clone(),
            });
        }
    }
    Ok(result)
}
