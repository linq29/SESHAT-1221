use super::*;
const TYPES: [&str; 6] = ["SNS", "News", "Interview", "Journal", "Reference", "Other"];

fn register(cfg: &mut Value, k: &str, name: &str) {
    let id = token();
    if k == "types" && TYPES.contains(&name) {
        cfg["typeIcons"][&id] = json!(name)
    }
    cfg["categoryIds"][k][name] = json!(id);
}

pub fn migrate(db: &Connection, mut cfg: Value) -> Result<()> {
    if cfg.get("categoryIds").is_some() {
        return Ok(());
    }
    if cfg["types"].is_null() {
        cfg["types"] = json!(TYPES)
    }
    let types = cfg["types"].as_array_mut().context("Invalid types")?;
    types.retain(|t| t != "SNS");
    types.insert(0, json!("SNS"));
    cfg["categoryIds"] = json!({"types":{},"topics":{}});
    cfg["typeIcons"] = json!({});
    for k in ["types", "topics"] {
        for name in array(&cfg[k])?.clone() {
            register(&mut cfg, k, string(&name)?)
        }
    }
    // Collect IDs before updating the table to keep the cursor stable.
    let ids = db
        .prepare("SELECT id FROM articles")?
        .query_map([], |r| r.get::<_, i64>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for id in ids {
        let (mut doc, mut brief): (Value, Value) =
            db.query_row("SELECT doc,summary FROM articles WHERE id=?", [id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
        let mut key = |k: &str, v: &Value| -> Result<Value> {
            let name = string(v)?;
            if name.is_empty() {
                return Ok(json!(""));
            }
            if cfg["categoryIds"][k][name].is_null() {
                cfg[k].as_array_mut().unwrap().push(v.clone());
                register(&mut cfg, k, name)
            }
            Ok(cfg["categoryIds"][k][name].clone())
        };
        let t = key("types", &doc["type"])?;
        let primary = key("topics", &doc["primary"])?;
        let extra = array(&doc["extra"])?
            .iter()
            .map(|n| key("topics", n))
            .collect::<Result<Vec<_>>>()?;
        for row in [&mut doc, &mut brief] {
            for k in ["type", "primary", "extra"] {
                row.as_object_mut().context("Invalid article")?.remove(k);
            }
            row["typeId"] = t.clone();
            row["primaryId"] = primary.clone();
            row["extraIds"] = json!(extra);
        }
        db.execute(
            "UPDATE articles SET doc=?,summary=? WHERE id=?",
            params![doc, brief, id],
        )?;
    }
    db.execute("UPDATE settings SET data=?", [cfg])?;
    Ok(())
}

fn remove(db: &Connection, k: &str, id: &Value) -> Result<()> {
    let mut stmt = db.prepare("SELECT id,summary FROM articles")?;
    let mut changed = vec![];
    for item in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Value>(1)?)))? {
        let (i, a) = item?;
        if k == "types" {
            ensure!(
                a["typeId"] != *id,
                "Reassign this type first, including drafts and trash."
            )
        } else {
            ensure!(
                a["primaryId"] != *id,
                "Reassign this primary topic first, including drafts and trash."
            );
            if array(&a["extraIds"])?.contains(id) {
                changed.push(i)
            }
        }
    }
    for i in changed {
        let mut a = get(db, i)?;
        a["extraIds"]
            .as_array_mut()
            .context("Invalid topics")?
            .retain(|v| v != id);
        write_doc(db, &mut a, None)?;
    }
    Ok(())
}

pub fn configure(db: &Connection, mut cfg: Value, p: Value) -> Result<Value> {
    let k = string(&p["kind"])?;
    ensure!(
        matches!(k, "types" | "topics" | "sources"),
        "Unknown setting"
    );
    let mut items = array(&cfg[k])?.clone();
    if let Some(order) = p.get("order") {
        let ordered = array(order)?;
        let sorted = |values: &Vec<Value>| {
            let mut v = values.clone();
            v.sort_by_key(Value::to_string);
            v
        };
        ensure!(
            sorted(&items) == sorted(ordered) && (k != "types" || order[0] == "SNS"),
            "Invalid order"
        );
        items = ordered.clone();
    } else {
        let old = string(&p["old"])?;
        let new = string(&p["new"])?.trim();
        ensure!(k != "types" || old != "SNS", "SNS is fixed.");
        ensure!(!new.is_empty() || !old.is_empty(), "Enter a name.");
        ensure!(k != "sources" || new != "Other", "Other is reserved.");
        ensure!(!items.contains(&json!(new)), "Already exists.");
        let mut index = items.len();
        if !old.is_empty() {
            index = items
                .iter()
                .position(|v| v == old)
                .context("Settings changed")?;
            items.remove(index);
        }
        if !new.is_empty() {
            items.insert(index, json!(new))
        }
        if k != "sources" {
            if old.is_empty() {
                register(&mut cfg, k, new)
            } else {
                let id = cfg["categoryIds"][k]
                    .as_object_mut()
                    .context("Invalid settings")?
                    .remove(old)
                    .context("Unknown category")?;
                if new.is_empty() {
                    remove(db, k, &id)?;
                    if k == "types" {
                        cfg["typeIcons"]
                            .as_object_mut()
                            .context("Invalid icons")?
                            .remove(string(&id)?);
                    }
                } else {
                    cfg["categoryIds"][k][new] = id;
                }
            }
        }
    }
    cfg[k] = json!(items);
    db.execute("UPDATE settings SET data=?", [&cfg])?;
    Ok(cfg)
}
