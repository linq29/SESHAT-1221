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
        let article = json!({"id":i,"status":s,"type":"News","primary":"A","extra":["Lost"],"comments":[{"text":"Private"}],"body":"<p>日本語</p>","translation":"中文","title":"Example","cover":"/media/test.png","revision":"old"});
        db.execute(
            "INSERT INTO articles VALUES(?,?,?,'')",
            params![i, article, article],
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
        json!({"archive":1,"draft":1,"trash":1})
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
    let draft = json!({"typeId":sns,"primaryId":id,"extraIds":[],"title":"","translated":"","body":"<p>Straße</p><script>bad</script>","translation":"<p>搜索</p>","comments":[],"status":"archive"});
    let a = call("save", draft.clone())?;
    assert_eq!(a["body"], "<p>Straße</p>");
    let changed = call(
        "comment",
        json!({"index":-1,"text":"secret","id":a["id"],"revision":a["revision"]}),
    )?;
    assert_eq!(a["updated"], changed["updated"]);
    assert!(call("save", a).is_err());
    assert!(topic("One", "").is_err());
    assert_eq!(topic("One", "Two")?["categoryIds"]["topics"]["Two"], *id);
    let mut titled = draft.clone();
    titled["title"] = json!("News");
    call("save", titled)?;
    for (q, n) in [("STRASSE", 1), ("搜索", 1), ("secret", 0), ("Two", 2)] {
        assert_eq!(call("list", json!({"q":q}))?["total"], n)
    }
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
