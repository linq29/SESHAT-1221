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
    db.execute_batch("PRAGMA foreign_keys=ON")?;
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
    db.prepare("SELECT id,doc,summary FROM articles")?;
    categories::migrate(&db, config(&db)?)?;
    let mut settings = config(&db)?;
    if settings["platforms"].is_null() {
        // Older libraries shared the source list. Only accounts and icons identify publishing platforms.
        let mut platforms = std::collections::BTreeSet::new();
        if let Some(accounts) = settings["accounts"].as_array() {
            for account in accounts {
                platforms.insert(string(&account["source"])?);
            }
        }
        if let Some(icons) = settings["platformIcons"].as_object() {
            platforms.extend(icons.keys().map(String::as_str));
        }
        settings["platforms"] = json!(platforms);
        db.execute("UPDATE settings SET data=?", [&settings])?;
    }
    let cfg = config(&db)?;
    for k in ["types", "topics", "sources", "platforms"] {
        array(&cfg[k])?;
    }
    ensure!(cfg["types"][0] == "SNS", "Invalid library settings");
    fs::create_dir_all(root.join("media"))?;
    ensure!(
        !root.join("media").is_symlink(),
        "Expected a local media folder"
    );
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS related_articles (
        first_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        second_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        PRIMARY KEY(first_id, second_id), CHECK(first_id < second_id)
    ); CREATE INDEX IF NOT EXISTS related_second ON related_articles(second_id, first_id);",
    )?;
    // Internal row IDs survive draft promotion. Public numbers belong to separate sequences.
    if !db.table_exists(None, "public_ids")? {
        db.execute_batch("
            CREATE TABLE counters(kind TEXT PRIMARY KEY, last INTEGER NOT NULL);
            INSERT INTO counters VALUES ('article',coalesce((SELECT max(id) FROM articles),0)),('work',0);
            CREATE TABLE public_ids(
                row_id INTEGER PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
                kind TEXT NOT NULL, number INTEGER NOT NULL, UNIQUE(kind,number)
            );
            INSERT INTO public_ids SELECT id,'article',id FROM articles
                WHERE json_extract(summary,'$.status')='archive'
                OR (json_extract(summary,'$.before')='archive' AND json_extract(summary,'$.status')='trash');
            UPDATE articles SET doc=json_set(doc,'$.number',id),summary=json_set(summary,'$.number',id)
                WHERE id IN (SELECT row_id FROM public_ids);
        ")?;
        if db.table_exists(None, "sqlite_sequence")? {
            db.execute("UPDATE counters SET last=max(last,coalesce((SELECT seq FROM sqlite_sequence WHERE name='articles'),0)) WHERE kind='article'",[])?;
        }
    }
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS link_order(
        owner INTEGER REFERENCES articles(id) ON DELETE CASCADE,
        target INTEGER REFERENCES articles(id) ON DELETE CASCADE,
        position INTEGER, PRIMARY KEY(owner,target)
    );",
    )?;
    db.commit()?;
    Ok(())
}
fn get(db: &Connection, id: i64) -> Result<Value> {
    Ok(db
        .query_row("SELECT doc FROM articles WHERE id=?", [id], |r| r.get(0))
        .context("Article unavailable")?)
}
fn write_doc(db: &Connection, a: &mut Value) -> Result<()> {
    a["revision"] = json!(token());
    let mut brief = a.clone();
    for k in ["body", "translation", "comments"] {
        brief.as_object_mut().context("Invalid article")?.remove(k);
    }
    ensure!(
        db.execute(
            "UPDATE articles SET doc=?,summary=? WHERE id=?",
            params![a.clone(), brief, a["id"].as_i64()]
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
const EDITABLE: &str = "body translation title subtitle translated translatedSubtitle translatedUrl translatedAuthor translatedSource translatedDate translatedHandle primaryId extraIds author url date source lang typeId cover handle progress toc";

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
    let mut issues = Vec::new();
    if !old.is_null() {
        a["work"] = old["work"].clone();
    }
    a["number"] = old["number"].clone();
    for key in ["posts", "translatedPosts"] {
        if let Some(posts) = a[key].as_array() {
            for post in posts {
                let url = text(&post["url"]).trim();
                if !url.is_empty()
                    && !matches!(tauri::Url::parse(url),Ok(u) if matches!(u.scheme(),"http"|"https"))
                {
                    issues.push("Enter an HTTP or HTTPS publication URL.");
                }
            }
        }
    }
    for (key, message) in [
        ("url", "Enter an HTTP or HTTPS URL for the original."),
        (
            "translatedUrl",
            "Enter an HTTP or HTTPS URL for the translation.",
        ),
    ] {
        let url = text(&a[key]).trim();
        if !url.is_empty()
            && !matches!(tauri::Url::parse(url), Ok(u) if matches!(u.scheme(), "http" | "https"))
        {
            issues.push(message);
        }
        if a.get(key).is_some() {
            a[key] = json!(url);
        }
    }
    ensure!(
        matches!(text(&a["status"]), "archive" | "work" | "draft" | "trash"),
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
    let extras = a["extraIds"].as_array_mut().context("Missing tags")?;
    extras.retain(|v| *v != primary);
    ensure!(extras.iter().all(|v| has("topics", v)), "Unknown tag");
    for k in ["body", "translation"] {
        if old[k] != a[k] {
            a[k] = json!(clean(text(&a[k])))
        }
    }
    if a["status"] == "archive" || a["status"] == "work" {
        ensure!(
            (a["status"] == "work") == (a["work"] == true),
            "Invalid destination"
        );
        if !untitled_sns(cfg, &a) && text(&a["title"]).trim().is_empty() {
            issues.push("Add an original title.");
        }
        if plain_text(&a["body"]).trim().is_empty()
            && !text(&a["body"]).contains("<img src=")
            && !text(&a["body"]).contains(" src=\"/media/")
        {
            issues.push("Add original content.");
        }
    }
    ensure!(issues.is_empty(), "Content warning\n{}", issues.join("\n"));
    if old.is_null() {
        db.execute("INSERT INTO articles DEFAULT VALUES", [])?;
        a["id"] = json!(db.last_insert_rowid());
        a["created"] = json!(now());
    } else {
        a["created"] = old["created"].clone();
        a["updated"] = old["updated"].clone();
        a["comments"] = old["comments"].clone();
    }
    if a["number"].is_null() && (a["status"] == "archive" || a["status"] == "work") {
        let kind = if a["work"] == true { "work" } else { "article" };
        db.execute("UPDATE counters SET last=last+1 WHERE kind=?", [kind])?;
        let number: i64 =
            db.query_row("SELECT last FROM counters WHERE kind=?", [kind], |row| {
                row.get(0)
            })?;
        db.execute(
            "INSERT INTO public_ids VALUES(?,?,?)",
            params![a["id"], kind, number],
        )?;
        a["number"] = json!(number);
    }
    if old.is_null()
        || EDITABLE
            .split_whitespace()
            .chain([
                "translator",
                "posts",
                "translatedPosts",
                "postStatus",
                "translatedPostStatus",
            ])
            .any(|k| a[k] != old[k])
    {
        a["updated"] = json!(now());
    }
    if a["status"] == "trash" && old["status"] != "trash" {
        a["before"] = old["status"].clone();
        a["deleted"] = json!(now());
    }
    if (old["status"] == "draft" || old.is_null()) && a["status"] != "trash" {
        sync_draft_links(db, &mut a)?;
    }
    write_doc(db, &mut a)?;
    Ok(a)
}
fn sync_draft_links(db: &Connection, a: &mut Value) -> Result<()> {
    let Some(ids) = a["draftLinks"].as_array() else {
        return Ok(());
    };
    let id = a["id"].as_i64().context("Missing draft")?;
    db.execute(
        "DELETE FROM related_articles WHERE first_id=?1 OR second_id=?1",
        [id],
    )?;
    db.execute("DELETE FROM link_order WHERE owner=?", [id])?;
    for (position, value) in ids.iter().enumerate() {
        let target = value.as_i64().context("Invalid link")?;
        let other = get(db, target)?;
        ensure!(
            target != id && other["work"] != true && other["number"].is_number(),
            "Invalid reference"
        );
        db.execute(
            "INSERT INTO related_articles VALUES(?,?)",
            [id.min(target), id.max(target)],
        )?;
        db.execute(
            "INSERT INTO link_order VALUES(?,?,?)",
            params![id, target, position as i64],
        )?;
    }
    if a["status"] != "draft" {
        a.as_object_mut().unwrap().remove("draftLinks");
    }
    Ok(())
}
fn related(db: &Connection, op: &str, p: &Value) -> Result<Value> {
    use unicode_casefold::UnicodeCaseFold;
    let id = p["id"].as_i64().context("Missing article ID")?;
    let archived = |id: i64| {
        db.query_row(
        "SELECT EXISTS(SELECT 1 FROM articles WHERE id=? AND json_extract(summary,'$.status')='archive')",
        [id], |row| row.get::<_, bool>(0))
    };
    let owner = if id == 0 && op == "relatedSearch" {
        Value::Null
    } else {
        get(db, id)?
    };
    if op == "linkCount" {
        return Ok(json!(db.query_row(
            "SELECT count(*) FROM related_articles WHERE first_id=?1 OR second_id=?1",
            [id],
            |row| row.get::<_, i64>(0)
        )?));
    }
    ensure!(owner["status"] != "trash", "Restore this entry first.");
    if op == "orderLinks" {
        for (position, target) in array(&p["order"])?.iter().enumerate() {
            db.execute(
                "INSERT OR REPLACE INTO link_order VALUES(?,?,?)",
                params![id, target, position as i64],
            )?;
        }
        return Ok(Value::Null);
    }
    if matches!(op, "relate" | "unrelate") {
        let target = p["target"].as_i64().context("Missing related article ID")?;
        ensure!(
            id != target && (op == "unrelate" || archived(target)?),
            "Choose another archived article"
        );
        let pair = [id.min(target), id.max(target)];
        if op == "relate" {
            db.execute(
                "INSERT INTO related_articles VALUES(?,?) ON CONFLICT DO NOTHING",
                pair,
            )?;
        } else {
            db.execute(
                "DELETE FROM link_order WHERE (owner=?1 AND target=?2) OR (owner=?2 AND target=?1)",
                pair,
            )?;
            db.execute(
                "DELETE FROM related_articles WHERE first_id=? AND second_id=?",
                pair,
            )?;
        }
        return Ok(Value::Null);
    }
    let neighbors = "SELECT second_id FROM related_articles WHERE first_id=?1 UNION ALL SELECT first_id FROM related_articles WHERE second_id=?1";
    let searching = op == "relatedSearch";
    let term: String = text(&p["q"]).trim().case_fold().collect();
    let number = term.trim_start_matches('#').parse::<i64>().ok();
    if searching && term.is_empty() {
        return Ok(json!([]));
    }
    let membership = if searching { "NOT IN" } else { "IN" };
    let condition = if searching {
        "json_extract(summary,'$.status')='archive'"
    } else {
        "json_extract(summary,'$.number') IS NOT NULL"
    };
    let sql = format!("SELECT json_extract(summary,'$.number'),summary FROM articles LEFT JOIN link_order ON owner=?1 AND target=id WHERE id!=?1 AND id {membership} ({neighbors}) AND {condition} ORDER BY (json_extract(summary,'$.number')=?2) DESC,position IS NULL,position,id DESC");
    let mut stmt = db.prepare(&sql)?;
    let mut results = Vec::new();
    for row in stmt.query_map(params![id, number], |r| {
        Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, Value>(1)?))
    })? {
        let (candidate, summary) = row?;
        if !searching
            || candidate == number
            || [
                "title",
                "subtitle",
                "translated",
                "translatedSubtitle",
                "author",
                "translatedAuthor",
            ]
            .iter()
            .any(|key| {
                text(&summary[key])
                    .case_fold()
                    .collect::<String>()
                    .contains(&term)
            })
        {
            results.push(summary);
            if searching && results.len() == 30 {
                break;
            }
        }
    }
    Ok(json!(results))
}
fn publication_date(a: &Value) -> &str {
    if a["work"] == true {
        return a["posts"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|p| text(&p["date"]))
            .max()
            .unwrap_or("");
    }
    text(&a["date"])
}
fn list(db: &Connection, p: &Value) -> Result<Value> {
    let query = search::Query::new(text(&p["q"]));
    let mut counts = json!({"archive":0,"work":0,"draft":0,"trash":0});
    let mut rows = vec![];
    let mut stmt = db.prepare("SELECT summary FROM articles ORDER BY id DESC")?;
    for row in stmt.query_map([], |r| r.get::<_, Value>(0))? {
        let a = row?;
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
        if !query.matches(&a) {
            continue;
        }
        rows.push(a)
    }
    rows.sort_by(|a, b| {
        text(&b["pin"]).cmp(text(&a["pin"])).then_with(|| {
            if p["sort"] == "Published" {
                publication_date(b).cmp(publication_date(a))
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
    let read = matches!(
        op,
        "get" | "list" | "duplicate" | "configRead" | "related" | "relatedSearch"
    );
    let db = c.transaction_with_behavior(if read {
        TransactionBehavior::Deferred
    } else {
        TransactionBehavior::Immediate
    })?;
    let cfg = config(&db)?;
    let result = match op {
        "linkCount" | "orderLinks" | "related" | "relatedSearch" | "relate" | "unrelate" => related(&db, op, &p)?,
        "resolve" => {
            let number=p["number"].as_i64().context("Missing number")?;
            let kind=string(&p["kind"])?;
            let id:i64=db.query_row("SELECT row_id FROM public_ids WHERE kind=? AND number=?",params![kind,number],|row|row.get(0))
                .or_else(|_| db.query_row("SELECT id FROM articles WHERE id=? AND ?='article' AND json_extract(summary,'$.legacyArticle')=1",params![number,kind],|row|row.get(0)))?;
            get(&db,id)?
        }
        "configRead" => cfg,
        "list" => list(&db, &p)?,
        "duplicate" => db.query_row(
            "SELECT max(json_extract(summary,'$.number')) FROM articles WHERE id!=? AND (?2 = json_extract(summary,'$.url') OR ?2 = json_extract(summary,'$.translatedUrl'))",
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
                        if restored["status"]=="draft" {
                            if restored["draftLinks"].is_null(){restored["draftLinks"]=json!([]);}
                            sync_draft_links(&db,&mut restored)?;
                        }
                        write_doc(&db, &mut restored)?;
                        restored
                    }
                }
                "delete" if a["status"] == "trash" => {
                    let mut stmt=db.prepare("SELECT doc FROM articles WHERE id IN (SELECT owner FROM link_order WHERE target=?) AND json_type(doc,'$.draftLinks')='array'")?;
                    let drafts=stmt.query_map([id],|row|row.get::<_,Value>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
                    for mut draft in drafts{
                        draft["draftLinks"].as_array_mut().unwrap().retain(|v| *v!=id);
                        write_doc(&db,&mut draft)?;
                    }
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
                    write_doc(&db, &mut a)?;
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
