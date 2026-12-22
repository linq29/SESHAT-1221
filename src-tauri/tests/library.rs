use anyhow::Result;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use seshat_1221::{files, init, run};
use std::fs;
use tempfile::tempdir;

#[test]
fn portable_snapshot_and_name_migration() -> Result<()> {
    let dir = tempdir()?;
    let root = dir.path().join("First");
    fs::create_dir(&root)?;
    let file = root.join("archive.sqlite3");
    let db = Connection::open(&file)?;
    db.execute_batch("CREATE TABLE articles(id INTEGER PRIMARY KEY AUTOINCREMENT,doc TEXT,summary TEXT,body TEXT); CREATE TABLE settings(data TEXT);")?;
    db.execute(
        "INSERT INTO settings VALUES(?)",
        [json!({"topics":["A"],"sources":[]})],
    )?;
    for (i, s) in [(128, "archive"), (133, "draft"), (139, "trash")] {
        let article = json!({
            "id":i,"status":s,"type":if i == 133 { "SNS" } else { "News" },
            "primary":"A","extra":["Lost"],"comments":[{"text":"Private"}],
            "author":"Old Author","title":if i == 133 { "" } else { "Example" },
            "subtitle":"Historic Subtitle","translated":"旧译标题",
            "body":"<p>日本語</p>","translation":"中文","cover":"/media/test.png",
            "created":"2024-01-02T10:00:00Z","updated":"2024-01-03T10:00:00Z","revision":"old"
        });
        let mut summary = article.clone();
        for key in ["body", "translation", "comments"] {
            summary.as_object_mut().unwrap().remove(key);
        }
        db.execute(
            "INSERT INTO articles VALUES(?,?,?,?)",
            params![
                i,
                article,
                summary,
                if i == 133 { "日本語 中文" } else { "" }
            ],
        )?;
    }
    drop(db);
    init(&root, false)?;
    let png = include_bytes!("../icons/32x32.png");
    fs::write(root.join("media/test.png"), png)?;
    let cfg = run(&root, "configRead", Value::Null)?;
    let article = run(&root, "get", json!({"id":128}))?;
    assert_eq!(article["primaryId"], cfg["categoryIds"]["topics"]["A"]);
    assert_eq!(article["extraIds"][0], cfg["categoryIds"]["topics"]["Lost"]);
    assert_eq!(article["typeId"], cfg["categoryIds"]["types"]["NEWS"]);
    assert_eq!(article["created"], "2024-01-02T10:00:00Z");
    assert_eq!(article["updated"], "2024-01-03T10:00:00Z");
    assert_eq!(article["body"], "<p>日本語</p>");
    assert_eq!(article["translation"], "中文");
    for q in ["old author", "example", "historic subtitle", "旧译标题"] {
        let result = run(&root, "list", json!({"q":q}))?;
        assert_eq!(result["total"], 1);
        assert_eq!(result["rows"][0]["id"], 128);
    }
    for q in ["日本語", "中文"] {
        assert_eq!(
            run(&root, "list", json!({"status":"draft","q":q}))?["total"],
            0
        );
    }
    let old_sns = run(&root, "list", json!({"status":"draft","q":"old author"}))?;
    assert_eq!(old_sns["rows"][0]["id"], 133);
    assert_eq!(
        cfg["types"],
        json!(["SNS", "NEWS", "INTV", "REVW", "JOUR", "REF", "Other"])
    );
    let archive = dir.path().join("test.zip");
    files::backup(&root, &archive)?;
    let moved = dir.path().join("移動");
    zip::ZipArchive::new(fs::File::open(archive)?)?.extract(&moved)?;
    init(&moved, false)?;
    assert_eq!(run(&moved, "configRead", Value::Null)?, cfg);
    for i in [128, 133, 139] {
        assert_eq!(
            run(&moved, "get", json!({"id":i}))?,
            run(&root, "get", json!({"id":i}))?
        )
    }
    assert_eq!(files::read(&moved, "/media/test.png")?.1, png);
    assert_eq!(
        run(&moved, "list", json!({}))?["counts"],
        json!({"archive":1,"work":0,"draft":1,"trash":1})
    );
    let db = Connection::open(moved.join("archive.sqlite3"))?;
    assert_eq!(
        db.query_row("pragma integrity_check", [], |r| r.get::<_, String>(0))?,
        "ok"
    );
    Ok(())
}

#[test]
fn stable_ids_and_search() -> Result<()> {
    let root = tempdir()?;
    let call = |op, p| run(root.path(), op, p);
    init(root.path(), true)?;
    let topic = |old: &str, new: &str| call("config", json!({"kind":"topics","old":old,"new":new}));
    let cfg = topic("", "One")?;
    let id = &cfg["categoryIds"]["topics"]["One"];
    let sns = &cfg["categoryIds"]["types"]["SNS"];
    let draft = json!({"typeId":sns,"primaryId":id,"extraIds":[],"author":"Straße","title":"","translated":"","body":"<p>Original body</p><script>bad</script>","translation":"<p>搜索</p>","comments":[],"status":"archive"});
    let a = call("save", draft.clone())?;
    assert_eq!(a["body"], "<p>Original body</p>");
    let changed = call(
        "comment",
        json!({"index":-1,"text":"secret","id":a["id"],"revision":a["revision"]}),
    )?;
    assert_eq!(a["updated"], changed["updated"]);
    assert!(call("save", a).is_err());
    assert_eq!(topic("One", "Two")?["categoryIds"]["topics"]["Two"], *id);
    let mut titled = draft.clone();
    titled["title"] = json!("News");
    titled["subtitle"] = json!("Secondary heading");
    titled["translated"] = json!("翻译标题");
    titled["translatedSubtitle"] = json!("独立的译文副标题");
    call("save", titled)?;
    for (q, n) in [
        (" STRASSE ", 2),
        ("news", 1),
        ("SECONDARY", 1),
        ("翻译标题", 1),
        ("独立的译文副标题", 1),
        ("original body", 0),
        ("搜索", 0),
        ("secret", 0),
        ("Two", 0),
    ] {
        assert_eq!(call("list", json!({"q":q}))?["total"], n)
    }
    assert_eq!(call("list", json!({"topicId":id}))?["total"], 2);
    let mut deleted = changed;
    deleted["status"] = json!("trash");
    let trash = call("save", deleted)?;
    call("delete", trash)?;
    assert_eq!(call("save", draft.clone())?["id"], 3);
    for _ in 0..40 {
        call("save", draft.clone())?;
    }
    assert_eq!(
        call("list", json!({"page":1}))?["rows"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert!(call("config", json!({"kind":"types","order":["SNS"]})).is_err());
    assert!(call(
        "config",
        json!({"kind":"types","old":"SNS","new":"Other name"})
    )
    .is_err());
    topic("Two", "")?;
    assert_eq!(call("list", json!({}))?["rows"][0]["primaryId"], "");
    let other = topic("", "Disposable")?;
    topic("Disposable", "")?;
    assert_ne!(
        topic("", "Disposable")?["categoryIds"]["topics"]["Disposable"],
        other["categoryIds"]["topics"]["Disposable"]
    );
    Ok(())
}
#[test]
fn missing_and_unrelated_folders() -> Result<()> {
    let d = tempdir()?;
    assert!(init(d.path(), false).is_err());
    fs::write(d.path().join("unrelated"), b"x")?;
    assert!(init(d.path(), true).is_err());
    assert!(!d.path().join("archive.sqlite3").exists());
    assert!(!files::valid("/media/../archive.sqlite3"));
    assert!(files::upload(d.path(), "xxxx").is_err());
    assert!(files::import_image(d.path(), "http://127.0.0.1/picture.png").is_err());
    Ok(())
}

#[test]
fn existing_type_labels_keep_permanent_ids() -> Result<()> {
    let root = tempdir()?;
    init(root.path(), true)?;
    let db = Connection::open(root.path().join("archive.sqlite3"))?;
    let old = json!({
        "types": ["SNS", "Journal", "News", "Custom"], "topics": [], "sources": [],
        "categoryIds": {"types": {"SNS": "s", "Journal": "j", "News": "n", "Custom": "c"}, "topics": {}},
        "typeIcons": {"s": "SNS", "j": "Journal", "n": "News"}
    });
    db.execute("UPDATE settings SET data=?", [old])?;
    let doc = run(
        root.path(),
        "save",
        json!({"typeId":"n","primaryId":"","extraIds":[],"status":"draft"}),
    )?;
    init(root.path(), false)?;
    let cfg = run(root.path(), "configRead", Value::Null)?;
    assert_eq!(
        cfg["types"],
        json!(["SNS", "REVW", "JOUR", "NEWS", "Custom"])
    );
    assert_eq!(cfg["categoryIds"]["types"]["NEWS"], "n");
    assert_eq!(cfg["categoryIds"]["types"]["JOUR"], "j");
    assert_eq!(cfg["categoryIds"]["types"]["Custom"], "c");
    assert_eq!(cfg["typeIcons"]["n"], "NEWS");
    assert_eq!(cfg["typeIcons"]["j"], "JOUR");
    assert_eq!(run(root.path(), "get", json!({"id":doc["id"]}))?, doc);
    init(root.path(), false)?;
    assert_eq!(run(root.path(), "configRead", Value::Null)?, cfg);
    Ok(())
}

#[test]
fn independent_public_numbers_and_references() -> Result<()> {
    let dir = tempdir()?;
    let root = dir.path();
    init(root, true)?;
    let call = |op: &str, p: Value| run(root, op, p);
    let cfg = call("configRead", json!({}))?;
    let draft = json!({"status":"draft","title":"Example","typeId":cfg["categoryIds"]["types"]["NEWS"],"extraIds":[],"primaryId":"","body":"<p>Text</p>","comments":[]});
    let mut article = call("save", draft.clone())?;
    let mut work = draft.clone();
    work["work"] = json!(true);
    let mut work = call("save", work)?;
    assert!(work["number"].is_null() && article["number"].is_null());
    init(root, false)?;
    article["status"] = json!("archive");
    let article = call("save", article)?;
    assert_eq!(article["number"], 1);
    work["draftLinks"] = json!([article["id"]]);
    let mut work = call("save", work)?;
    let related = json!({"id":article["id"]});
    assert_eq!(call("related", related.clone())?, json!([]));
    work["status"] = json!("work");
    let work = call("save", work)?;
    assert_eq!(work["number"], 1);
    assert_eq!(call("related", related.clone())?[0]["id"], work["id"]);
    for kind in ["article", "work"] {
        let entry = call("resolve", json!({"kind":kind,"number":1}))?;
        assert_eq!(entry["work"] == true, kind == "work");
    }
    let mut next = draft;
    next["status"] = json!("archive");
    assert_eq!(call("save", next)?["number"], 2);
    Ok(())
}

#[test]
fn publishing_platforms_are_independent_after_upgrade() -> Result<()> {
    let library = tempdir()?;
    let root = library.path();
    init(root, true)?;
    let mut cfg = run(root, "configRead", Value::Null)?;
    cfg.as_object_mut().unwrap().remove("platforms");
    cfg["sources"] = json!(["Shared", "Collection"]);
    cfg["accounts"] =
        json!([{"source":"Shared","handle":"writer","id":"a","prefix":"https://example.org/"}]);
    cfg["platformIcons"] = json!({"Icon only":"/media/icon.png"});
    Connection::open(root.join("archive.sqlite3"))?
        .execute("UPDATE settings SET data=?", [&cfg])?;
    init(root, false)?;
    let renamed = run(
        root,
        "config",
        json!({"kind":"sources","old":"Shared","new":"News"}),
    )?;
    assert_eq!(renamed["accounts"], cfg["accounts"]);
    assert_eq!(renamed["platforms"], json!(["Icon only", "Shared"]));
    run(
        root,
        "config",
        json!({"kind":"platforms","old":"Shared","new":"Writing"}),
    )?;
    init(root, false)?;
    let result = run(root, "configRead", Value::Null)?;
    assert_eq!(result["sources"], json!(["News", "Collection"]));
    assert_eq!(result["accounts"][0]["source"], "Writing");
    assert_eq!(result["platformIcons"], cfg["platformIcons"]);
    Ok(())
}
