use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OpenFlags, TransactionBehavior};
use serde_json::{json, Value};
use std::{fs, io::Write, path::Path};
use unicode_casefold::UnicodeCaseFold;
mod categories;
pub mod files;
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
fn fold(s: &str) -> String {
    s.case_fold().collect()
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
                "Choose an empty folder or an existing BENTEN library."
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
    let mut plain = vec![];
    for k in ["body", "translation"] {
        if old[k] != a[k] {
            a[k] = json!(clean(text(&a[k])))
        }
        plain.push(
            scraper::Html::parse_fragment(text(&a[k]))
                .root_element()
                .text()
                .collect::<String>(),
        );
    }
    let untitled =
        cfg["categoryIds"]["types"]["SNS"] == a["typeId"] && text(&a["title"]).trim().is_empty();
    if a["status"] == "archive" {
        ensure!(
            primary != ""
                && (untitled || !text(&a["title"]).trim().is_empty())
                && (!plain[0].trim().is_empty()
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
    let editable = "body translation title translated primaryId extraIds author url date source lang typeId cover handle progress toc";
    if old.is_null() || editable.split_whitespace().any(|k| a[k] != old[k]) {
        a["updated"] = json!(now());
    }
    if a["status"] == "trash" && old["status"] != "trash" {
        a["before"] = old["status"].clone();
        a["deleted"] = json!(now());
    }
    write_doc(
        db,
        &mut a,
        Some(if untitled {
            fold(&plain.join(" "))
        } else {
            String::new()
        }),
    )?;
    Ok(a)
}
fn list(db: &Connection, cfg: &Value, p: &Value) -> Result<Value> {
    let q = fold(text(&p["q"]).trim());
    let topics = cfg["categoryIds"]["topics"]
        .as_object()
        .context("Invalid topics")?
        .iter()
        .filter(|(n, _)| fold(n).contains(&q))
        .map(|(_, v)| v)
        .collect::<Vec<_>>();
    let mut counts = json!({"archive":0,"draft":0,"trash":0});
    let mut rows = vec![];
    let mut stmt = db.prepare(
        "SELECT summary,CASE WHEN ?='' THEN 0 ELSE instr(coalesce(body,''),?) END
       FROM articles ORDER BY id DESC",
    )?;
    for row in stmt.query_map([&q, &q], |r| {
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
        let has = |id: &Value| {
            a["primaryId"] == *id || a["extraIds"].as_array().is_some_and(|e| e.contains(id))
        };
        if !text(&p["topicId"]).is_empty() && !has(&p["topicId"]) {
            continue;
        }
        if !q.is_empty()
            && hit == 0
            && !["title", "translated"]
                .iter()
                .any(|k| fold(text(&a[k])).contains(&q))
            && !topics.iter().any(|id| has(id))
        {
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
    if op == "upload" {
        return files::upload(root, string(&p["data"])?);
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
                "save" => save(&db, &cfg, p, &a)?,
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
    Ok(result)
}
