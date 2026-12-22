use super::*;
const TYPES: [&str; 7] = ["SNS", "NEWS", "INTV", "REVW", "JOUR", "REF", "Other"];
const TYPE_RENAMES: [(&str, &str); 4] = [
    ("News", "NEWS"),
    ("Interview", "INTV"),
    ("Journal", "JOUR"),
    ("Reference", "REF"),
];

fn register(cfg: &mut Value, k: &str, name: &str) {
    let id = token();
    if k == "types" && (TYPES.contains(&name) || TYPE_RENAMES.iter().any(|(old, _)| *old == name)) {
        cfg["typeIcons"][&id] = json!(name)
    }
    cfg["categoryIds"][k][name] = json!(id);
}

pub fn migrate(db: &Connection, mut cfg: Value) -> Result<()> {
    if cfg.get("categoryIds").is_some() {
        return migrate_type_labels(db, cfg);
    }
    if cfg["types"].is_null() {
        cfg["types"] = json!(["SNS", "News", "Interview", "Journal", "Reference", "Other"])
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
    migrate_type_labels(db, cfg)
}

fn migrate_type_labels(db: &Connection, mut cfg: Value) -> Result<()> {
    if cfg["typeLabelsVersion"] == 1 {
        return Ok(());
    }
    let mut types = array(&cfg["types"])?.clone();
    for (old, new) in TYPE_RENAMES {
        let id = cfg["categoryIds"]["types"][old].clone();
        if !id.is_null()
            && cfg["typeIcons"][string(&id)?] == old
            && cfg["categoryIds"]["types"][new].is_null()
        {
            let names = cfg["categoryIds"]["types"]
                .as_object_mut()
                .context("Invalid types")?;
            names.remove(old);
            names.insert(new.into(), id);
            if let Some(name) = types.iter_mut().find(|name| **name == old) {
                *name = json!(new);
            }
        }
    }
    if !types.contains(&json!("REVW")) {
        let index = types
            .iter()
            .position(|name| name == "JOUR" || name == "Journal")
            .unwrap_or(types.len());
        types.insert(index, json!("REVW"));
        register(&mut cfg, "types", "REVW");
    }
    for name in TYPES {
        if let Some(id) = cfg["categoryIds"]["types"][name]
            .as_str()
            .map(str::to_owned)
        {
            cfg["typeIcons"][&id] = json!(name);
        }
    }
    cfg["types"] = json!(types);
    cfg["typeLabelsVersion"] = json!(1);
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
        } else if a["primaryId"] == *id || array(&a["extraIds"])?.contains(id) {
            changed.push(i)
        }
    }
    for i in changed {
        let mut a = get(db, i)?;
        if a["primaryId"] == *id {
            a["primaryId"] = json!("");
        }
        a["extraIds"]
            .as_array_mut()
            .context("Invalid tags")?
            .retain(|v| v != id);
        write_doc(db, &mut a)?;
    }
    Ok(())
}

pub fn configure(db: &Connection, mut cfg: Value, p: Value) -> Result<Value> {
    let k = string(&p["kind"])?;
    ensure!(
        matches!(k, "types" | "topics" | "sources" | "platforms"),
        "Unknown setting"
    );
    let mut items = array(&cfg[k])?.clone();
    if let Some(source) = p["platform"].as_str() {
        ensure!(
            k == "platforms" && items.contains(&json!(source)),
            "Unknown platform"
        );
        if let Some(icon) = p["icon"].as_str() {
            ensure!(icon.is_empty() || files::valid(icon), "Invalid icon");
            cfg["platformIcons"][source] = json!(icon);
        } else {
            let mut accounts = cfg["accounts"].as_array().cloned().unwrap_or_default();
            let id = p["accountId"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(token);
            let prefix = text(&p["prefix"]).trim();
            ensure!(
                prefix.is_empty()
                    || matches!(tauri::Url::parse(prefix), Ok(u) if matches!(u.scheme(),"https"|"http") && u.host().is_some()),
                "Enter an HTTP or HTTPS publication prefix."
            );
            let handle = text(&p["handle"]).trim();
            ensure!(!handle.is_empty(), "Enter a handle.");
            accounts.retain(|a| a["id"] != id);
            ensure!(
                !accounts
                    .iter()
                    .any(|a| a["source"] == source && a["handle"] == handle),
                "Account already exists."
            );
            accounts.push(
                json!({"id":id,"source":source,"handle":handle,"prefix":prefix,"retired":p["retired"]==true}),
            );
            cfg["accounts"] = json!(accounts);
        }
    } else if let Some(order) = p.get("order") {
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
        if k == "platforms" && !old.is_empty() {
            if let Some(accounts) = cfg["accounts"].as_array_mut() {
                for account in accounts.iter_mut().filter(|a| a["source"] == old) {
                    ensure!(!new.is_empty(), "Move this platform’s accounts first.");
                    account["source"] = json!(new);
                }
            }
            if let Some(icons) = cfg["platformIcons"].as_object_mut() {
                if let Some(icon) = icons.remove(old) {
                    if !new.is_empty() {
                        icons.insert(new.into(), icon);
                    }
                }
            }
        }
        if matches!(k, "types" | "topics") {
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
