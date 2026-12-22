#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use anyhow::{Context, Result};
use serde_json::{json, Value};
use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::Manager;
#[derive(Default)]
struct LibraryState {
    root: Option<PathBuf>,
    editor: Option<seshat_1221::EditSession>,
}
type Library = Arc<Mutex<LibraryState>>;

fn select(choose: bool) -> Result<Option<PathBuf>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if !choose {
        if let Some(index) = args.iter().position(|s| s == "--library") {
            let root = PathBuf::from(args.get(index + 1).context("Missing library path")?);
            seshat_1221::init(&root, true)?;
            return Ok(Some(root.canonicalize()?));
        }
    }
    // Keep the saved library selection across the project rename.
    let pref = dirs::data_local_dir()
        .context("Missing user directory")?
        .join("BENTEN-1221/library.json");
    open_library(
        &pref,
        choose || args.iter().any(|s| s == "--choose-library"),
        || {
            rfd::FileDialog::new()
                .set_title("Select a SESHAT-1221 library or an empty folder")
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
            if root.is_absolute() && seshat_1221::init(&root, false).is_ok() {
                return Ok(Some(root));
            }
        }
    }
    let Some(root) = pick() else {
        return Ok(None);
    };
    seshat_1221::init(&root, true)?;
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
        let cfg = seshat_1221::run(&path, "configRead", Value::Null)?;
        let info =
            json!({"library":path.file_name().unwrap_or_default().to_string_lossy(),"config":cfg});
        *current = LibraryState {
            root: Some(path),
            editor: None,
        };
        return Ok(info);
    }
    if op == "importImage" {
        let root = current.root.clone().context("Choose a library")?;
        drop(current);
        return seshat_1221::run(&root, &op, p);
    }
    let LibraryState { root, editor } = &mut *current;
    let root = root.as_ref().context("Choose a library")?;
    if op == "backup" {
        let name = format!("SESHAT-1221-{}.zip", chrono::Local::now().date_naive());
        if let Some(target) = rfd::FileDialog::new()
            .set_file_name(name)
            .add_filter("ZIP", &["zip"])
            .save_file()
        {
            seshat_1221::files::backup(root, &target)?;
            return Ok(json!(true));
        }
        return Ok(json!(false));
    }
    seshat_1221::run_with_editor(root, &op, p, editor)
}
#[tauri::command]
async fn archive(state: tauri::State<'_, Library>, op: String, p: Value) -> Result<Value, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || execute(state, op, p))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}
fn update_minimum(window: &tauri::WebviewWindow) {
    if let Ok(Some(screen)) = window.current_monitor() {
        let width = screen.size().width as f64 / screen.scale_factor();
        let _ = window.set_min_size(Some(tauri::LogicalSize::new(width / 2., 480.)));
    }
}
fn main() {
    tauri::Builder::default()
        .manage(Library::default())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                update_minimum(&window);
                let handle = window.clone();
                window.on_window_event(move |event| {
                    if matches!(
                        event,
                        tauri::WindowEvent::Moved(_)
                            | tauri::WindowEvent::ScaleFactorChanged { .. }
                    ) {
                        update_minimum(&handle);
                    }
                });
            }
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("clipping", |ctx, request, responder| {
            let state = ctx.app_handle().state::<Library>().inner().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let response = tauri::http::Response::builder();
                let file = state
                    .lock()
                    .unwrap()
                    .root
                    .clone()
                    .and_then(|r| seshat_1221::files::read(&r, request.uri().path()).ok());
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
        .expect("Cannot launch SESHAT-1221");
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
