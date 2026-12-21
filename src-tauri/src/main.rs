#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use anyhow::{Context, Result};
use serde_json::{json, Value};
use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::Manager;
type Library = Arc<Mutex<Option<PathBuf>>>;

fn select(choose: bool) -> Result<Option<PathBuf>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if !choose {
        if let Some(index) = args.iter().position(|s| s == "--library") {
            let root = PathBuf::from(args.get(index + 1).context("Missing library path")?);
            benten::init(&root, true)?;
            return Ok(Some(root.canonicalize()?));
        }
    }
    let pref = dirs::data_local_dir()
        .context("Missing user directory")?
        .join("BENTEN-1221/library.json");
    open_library(
        &pref,
        choose || args.iter().any(|s| s == "--choose-library"),
        || {
            rfd::FileDialog::new()
                .set_title("Select a BENTEN library or an empty folder")
                .pick_folder()
        },
    )
}

fn open_library(
    pref: &std::path::Path,
    choose: bool,
    pick: impl FnOnce() -> Option<PathBuf>,
) -> Result<Option<PathBuf>> {
    if !choose {
        if let Some(root) = fs::read(pref)
            .ok()
            .and_then(|s| serde_json::from_slice::<PathBuf>(&s).ok())
        {
            if root.is_absolute() && benten::init(&root, false).is_ok() {
                return Ok(Some(root));
            }
        }
    }
    let Some(root) = pick() else {
        return Ok(None);
    };
    benten::init(&root, true)?;
    let parent = pref.parent().unwrap();
    fs::create_dir_all(parent)?;
    let temp = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer(temp.as_file(), &root)?;
    temp.persist(pref)?;
    Ok(Some(root))
}

fn execute(state: Library, op: String, p: Value) -> Result<Value> {
    let mut current = state.lock().unwrap();
    if matches!(op.as_str(), "start" | "choose") {
        let Some(path) = select(op == "choose")? else {
            return Ok(Value::Null);
        };
        let cfg = benten::run(&path, "configRead", Value::Null)?;
        let info =
            json!({"library":path.file_name().unwrap_or_default().to_string_lossy(),"config":cfg});
        *current = Some(path);
        return Ok(info);
    }
    let root = current.as_ref().context("Choose a library")?;
    if op == "backup" {
        let name = format!("BENTEN-{}.zip", chrono::Local::now().date_naive());
        if let Some(target) = rfd::FileDialog::new()
            .set_file_name(name)
            .add_filter("ZIP", &["zip"])
            .save_file()
        {
            benten::files::backup(root, &target)?;
            return Ok(json!(true));
        }
        return Ok(json!(false));
    }
    benten::run(root, &op, p)
}
#[tauri::command]
async fn archive(state: tauri::State<'_, Library>, op: String, p: Value) -> Result<Value, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || execute(state, op, p))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}
fn main() {
    tauri::Builder::default()
        .manage(Library::default())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("clipping", |ctx, request, responder| {
            let state = ctx.app_handle().state::<Library>().inner().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let response = tauri::http::Response::builder();
                let file = state
                    .lock()
                    .unwrap()
                    .clone()
                    .and_then(|r| benten::files::read(&r, request.uri().path()).ok());
                responder.respond(match file {
                    Some((mime, bytes)) => response
                        .header("Content-Type", mime)
                        .header("Cache-Control", "no-store")
                        .body(bytes)
                        .unwrap(),
                    None => response.status(404).body(vec![]).unwrap(),
                });
            });
        })
        .invoke_handler(tauri::generate_handler![archive])
        .run(tauri::generate_context!())
        .expect("Cannot launch BENTEN");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preference_survives_moves_and_cancellation() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let pref = temp.path().join("config/library.json");
        let original = temp.path().join("original");
        let moved = temp.path().join("移動");
        open_library(&pref, false, || Some(original.clone()))?;
        assert_eq!(
            open_library(&pref, false, || panic!("Unexpected chooser"))?,
            Some(original.clone())
        );
        let previous = fs::read(&pref)?;
        fs::rename(&original, &moved)?;
        assert_eq!(open_library(&pref, false, || None)?, None);
        assert!(!original.exists());
        assert_eq!(fs::read(&pref)?, previous);
        open_library(&pref, false, || Some(moved.clone()))?;
        assert_eq!(open_library(&pref, true, || None)?, None);
        assert_eq!(
            open_library(&pref, false, || panic!("Unexpected chooser"))?,
            Some(moved)
        );
        Ok(())
    }
}
