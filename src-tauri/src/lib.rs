use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tiny_http::{Header, Method, Response, Server};

const PORT: u16 = 43110;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Pos {
    x: i32,
    y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    roam_enabled: bool,
    sound_enabled: bool,
    perch_enabled: bool,
    pet_size: i32,
    pomodoro_minutes: i32,
    last_pos: Option<Pos>,
    custom_model_path: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            roam_enabled: true,
            sound_enabled: true,
            perch_enabled: true,
            pet_size: 210,
            pomodoro_minutes: 0,
            last_pos: None,
            custom_model_path: None,
        }
    }
}

struct SharedState {
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    overlay_origin: Mutex<(f64, f64)>,
    pet_rect: Mutex<(f64, f64, f64)>, // (x, y, size) in logical overlay coords
    dragging: Mutex<bool>,
    visible: Mutex<bool>,
    pomodoro_ends_at: Mutex<Option<std::time::Instant>>,
}

impl SharedState {
    fn save(&self) {
        if let Ok(s) = self.settings.lock() {
            if let Some(parent) = self.settings_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&*s) {
                let _ = fs::write(&self.settings_path, format!("{json}\n"));
            }
        }
    }
}

fn load_settings(path: &Path) -> Settings {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "glb" => "model/gltf-binary",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn sanitize_rel_path(url_path: &str) -> Option<PathBuf> {
    let raw = if url_path == "/" { "/desktop/pet.html" } else { url_path };
    let trimmed = raw.split('?').next().unwrap_or(raw).trim_start_matches('/');
    let mut clean = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(c) => clean.push(c),
            _ => return None,
        }
    }
    Some(clean)
}

fn resolve_asset_root(app: &AppHandle) -> PathBuf {
    if let Ok(res_dir) = app.path().resource_dir() {
        if res_dir.join("assets").exists() {
            return res_dir;
        }
        // Tauri preserves ../ relative resource dirs under _up_
        let up = res_dir.join("_up_");
        if up.join("assets").exists() {
            return up;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap_or(Path::new(".")).to_path_buf()
}

fn map_focus_app(name: &str) -> String {
    match name.trim().to_ascii_lowercase().as_str() {
        "claude" | "antigravity" | "terminal" => "Terminal".into(),
        "iterm" | "iterm2" => "iTerm".into(),
        "warp" => "Warp".into(),
        "cursor" => "Cursor".into(),
        "vscode" | "code" | "visual studio code" => "Visual Studio Code".into(),
        "xcode" => "Xcode".into(),
        other if !other.is_empty() && other.len() <= 40 && other.chars().all(|c| c.is_ascii_alphanumeric() || " ._-".contains(c)) => name.trim().into(),
        _ => "Terminal".into(),
    }
}

#[tauri::command]
fn set_ignore_mouse(app: AppHandle, state: State<'_, Arc<SharedState>>, ignore: bool) {
    if let Ok(mut d) = state.dragging.lock() {
        *d = !ignore;
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(ignore);
    }
}

#[tauri::command]
fn set_pet_rect(state: State<'_, Arc<SharedState>>, x: f64, y: f64, size: f64) {
    if let Ok(mut r) = state.pet_rect.lock() {
        *r = (x, y, size.max(80.0));
    }
}

fn start_cursor_hit_monitor(app: AppHandle, state: Arc<SharedState>) {
    thread::spawn(move || {
        let mut last_ignore: Option<bool> = None;
        loop {
            thread::sleep(Duration::from_millis(32));
            let dragging = state.dragging.lock().map(|d| *d).unwrap_or(false);
            if dragging {
                if last_ignore != Some(false) {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.set_ignore_cursor_events(false);
                    }
                    last_ignore = Some(false);
                }
                continue;
            }
            if let Some(win) = app.get_webview_window("main") {
                if let (Ok(cursor), Ok(scale), Ok(win_pos)) = (win.cursor_position(), win.scale_factor(), win.outer_position()) {
                    let cx = (cursor.x - win_pos.x as f64) / scale;
                    let cy = (cursor.y - win_pos.y as f64) / scale;
                    let (px, py, ps) = *state.pet_rect.lock().unwrap_or_else(|e| e.into_inner());
                    // Generous 16px grab margin so hovering near BENI immediately enables dragging
                    let pad = 16.0;
                    let inside = cx >= px - pad && cx <= px + ps + pad && cy >= py - pad && cy <= py + ps + pad;
                    let should_ignore = !inside;
                    if last_ignore != Some(should_ignore) {
                        let _ = win.set_ignore_cursor_events(should_ignore);
                        last_ignore = Some(should_ignore);
                    }
                }
            }
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = (app, state);
}

#[tauri::command]
fn open_context_menu() {
    // Tray menu is accessible from the macOS menu bar icon.
}

#[tauri::command]
fn focus_app(app_name: String) {
    #[cfg(target_os = "macos")]
    {
        let target = map_focus_app(&app_name);
        let _ = Command::new("open").args(["-a", &target]).spawn();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app_name;
}

#[tauri::command]
fn save_position(state: State<'_, Arc<SharedState>>, x: i32, y: i32) {
    if let Ok(mut s) = state.settings.lock() {
        s.last_pos = Some(Pos { x, y });
    }
    state.save();
}

fn start_http_bridge(app: AppHandle, root: PathBuf, state: Arc<SharedState>) {
    thread::spawn(move || {
        let addr = format!("127.0.0.1:{PORT}");
        let server = match Server::http(&addr) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("BENI bridge failed to bind {addr}: {e}");
                return;
            }
        };

        for mut req in server.incoming_requests() {
            let url = req.url().to_string();
            let path_only = url.split('?').next().unwrap_or("/");

            if path_only == "/custom-model.glb" {
                let custom = state.settings.lock().ok().and_then(|s| s.custom_model_path.clone());
                if let Some(p) = custom {
                    let path = PathBuf::from(p);
                    if path.is_file() {
                        if let Ok(bytes) = fs::read(&path) {
                            let ct = Header::from_bytes("Content-Type", "model/gltf-binary").unwrap();
                            let cc = Header::from_bytes("Cache-Control", "no-store").unwrap();
                            let _ = req.respond(Response::from_data(bytes).with_header(ct).with_header(cc));
                            continue;
                        }
                    }
                }
                let _ = req.respond(Response::from_string("No custom model set").with_status_code(404));
                continue;
            }

            if path_only == "/health" {
                let body = format!(r#"{{"ok":true,"name":"BENI","runtime":"rust-tauri","port":{PORT}}}"#);
                let ct = Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(Response::from_string(body).with_header(ct));
                continue;
            }

            if path_only == "/pet-rect" && req.method() == &Method::Post {
                let mut body = String::new();
                if req.as_reader().read_to_string(&mut body).is_ok() {
                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
                        if let (Some(x), Some(y), Some(size)) = (
                            json.get("x").and_then(|v| v.as_f64()),
                            json.get("y").and_then(|v| v.as_f64()),
                            json.get("size").and_then(|v| v.as_f64()),
                        ) {
                            if let Ok(mut r) = state.pet_rect.lock() {
                                *r = (x, y, size.max(80.0));
                            }
                        }
                        if let Some(dragging) = json.get("dragging").and_then(|v| v.as_bool()) {
                            if let Ok(mut d) = state.dragging.lock() {
                                *d = dragging;
                            }
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.set_ignore_cursor_events(!dragging);
                            }
                        }
                    }
                }
                let ct = Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(Response::from_string(r#"{"ok":true}"#).with_header(ct));
                continue;
            }

            if path_only == "/event" && req.method() == &Method::Post {
                let mut body = String::new();
                if req.as_reader().read_to_string(&mut body).is_ok() {
                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
                        let _ = app.emit("agent-event", json);
                        let ct = Header::from_bytes("Content-Type", "application/json").unwrap();
                        let _ = req.respond(Response::from_string(r#"{"ok":true}"#).with_header(ct));
                        continue;
                    }
                }
                let ct = Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(Response::from_string(r#"{"ok":false,"error":"Invalid JSON"}"#).with_status_code(400).with_header(ct));
                continue;
            }

            if let Some(rel) = sanitize_rel_path(path_only) {
                let full = root.join(rel);
                if full.is_file() {
                    if let Ok(bytes) = fs::read(&full) {
                        let ct = Header::from_bytes("Content-Type", mime_for(&full)).unwrap();
                        let _ = req.respond(Response::from_data(bytes).with_header(ct));
                        continue;
                    }
                }
            }
            let _ = req.respond(Response::from_string("Not found").with_status_code(404));
        }
    });
}

fn start_battery_monitor(app: AppHandle) {
    #[cfg(target_os = "macos")]
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        let mut last_charging: Option<bool> = None;
        let mut low_alerted = false;
        let mut full_alerted = false;
        loop {
            if let Ok(out) = Command::new("pmset").args(["-g", "batt"]).output() {
                let text = String::from_utf8_lossy(&out.stdout);
                if let Some(pct_pos) = text.find('%') {
                    let prefix = &text[..pct_pos];
                    let digits: String = prefix.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<String>().chars().rev().collect();
                    if let Ok(pct) = digits.parse::<u32>() {
                        let lower = text.to_ascii_lowercase();
                        let is_charging = (lower.contains("ac power") || lower.contains("charging")) && !lower.contains("discharging");
                        if last_charging == Some(false) && is_charging {
                            let _ = app.emit("agent-event", serde_json::json!({
                                "state": "running", "source": "Mac", "msg": format!("Charging ({pct}%)! Firing up!")
                            }));
                        } else if !is_charging && pct <= 20 && !low_alerted {
                            low_alerted = true;
                            let state = if pct <= 10 { "failed" } else { "sleep" };
                            let _ = app.emit("agent-event", serde_json::json!({
                                "state": state, "source": "Mac", "msg": format!("Low battery ({pct}%)… plug me in!")
                            }));
                        } else if is_charging && pct >= 100 && !full_alerted {
                            full_alerted = true;
                            let _ = app.emit("agent-event", serde_json::json!({
                                "state": "done", "source": "Mac", "msg": "Fully charged! 100%!"
                            }));
                        }
                        if is_charging || pct > 25 { low_alerted = false; }
                        if pct < 98 { full_alerted = false; }
                        last_charging = Some(is_charging);
                    }
                }
            }
            thread::sleep(Duration::from_secs(60));
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

fn start_window_perch_monitor(app: AppHandle, state: Arc<SharedState>) {
    #[cfg(target_os = "macos")]
    thread::spawn(move || {
        let script = r#"
tell application "System Events"
  set frontProc to first process whose frontmost is true
  set procName to name of frontProc
  if procName is "BENI" or procName is "beni-desktop-buddy" then return ""
  if (count of windows of frontProc) is 0 then return ""
  set winPos to position of window 1 of frontProc
  set winSize to size of window 1 of frontProc
  return procName & "|" & (item 1 of winPos) & "|" & (item 2 of winPos) & "|" & (item 1 of winSize) & "|" & (item 2 of winSize)
end tell
"#;
        loop {
            thread::sleep(Duration::from_millis(3500));
            let enabled = state.settings.lock().map(|s| s.perch_enabled).unwrap_or(false);
            if !enabled {
                continue;
            }
            let output = match Command::new("osascript").args(["-e", script]).output() {
                Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).trim().to_string(),
                _ => String::new(),
            };
            if output.is_empty() {
                let _ = app.emit("active-window", serde_json::Value::Null);
                continue;
            }
            let parts: Vec<&str> = output.split('|').collect();
            if parts.len() == 5 {
                if let (Ok(x), Ok(y), Ok(w), Ok(h)) = (
                    parts[1].parse::<f64>(),
                    parts[2].parse::<f64>(),
                    parts[3].parse::<f64>(),
                    parts[4].parse::<f64>(),
                ) {
                    if w >= 120.0 && h >= 80.0 {
                        let (ox, oy) = *state.overlay_origin.lock().unwrap_or_else(|e| e.into_inner());
                        let _ = app.emit("active-window", serde_json::json!({
                            "app": parts[0],
                            "x": x - ox,
                            "y": y - oy,
                            "width": w,
                            "height": h
                        }));
                    }
                }
            }
        }
    });
    #[cfg(not(target_os = "macos"))]
    let _ = (app, state);
}

fn start_pomodoro_monitor(app: AppHandle, state: Arc<SharedState>) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(10));
        let minutes = state.settings.lock().map(|s| s.pomodoro_minutes).unwrap_or(0);
        if minutes <= 0 {
            continue;
        }
        let fired = {
            let mut ends = state.pomodoro_ends_at.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(deadline) = *ends {
                if std::time::Instant::now() >= deadline {
                    *ends = Some(std::time::Instant::now() + Duration::from_secs((minutes as u64) * 60));
                    true
                } else {
                    false
                }
            } else {
                *ends = Some(std::time::Instant::now() + Duration::from_secs((minutes as u64) * 60));
                false
            }
        };
        if fired {
            let _ = app.emit("break-coach", serde_json::json!({
                "msg": "Time to stretch! Take a quick break."
            }));
        }
    });
}

fn setup_tray(app: &AppHandle, state: Arc<SharedState>) -> tauri::Result<()> {
    let toggle_vis = MenuItem::with_id(app, "toggle_vis", "Show / Hide BENI (Cmd+Shift+B)", true, None::<&str>)?;
    let toggle_roam = MenuItem::with_id(app, "roam", "Toggle Roam Screen", true, None::<&str>)?;
    let toggle_perch = MenuItem::with_id(app, "perch", "Toggle Window Perch", true, None::<&str>)?;
    let toggle_sound = MenuItem::with_id(app, "sound", "Toggle Sound Effects", true, None::<&str>)?;
    let size_sm = MenuItem::with_id(app, "size_150", "Tiny (150px)", true, None::<&str>)?;
    let size_md = MenuItem::with_id(app, "size_210", "Medium (210px)", true, None::<&str>)?;
    let size_lg = MenuItem::with_id(app, "size_280", "Large (280px)", true, None::<&str>)?;
    let size_menu = Submenu::with_items(app, "Size", true, &[&size_sm, &size_md, &size_lg])?;
    let pomo_off = MenuItem::with_id(app, "pomo_0", "Off", true, None::<&str>)?;
    let pomo_25 = MenuItem::with_id(app, "pomo_25", "25 min Focus", true, None::<&str>)?;
    let pomo_50 = MenuItem::with_id(app, "pomo_50", "50 min Focus", true, None::<&str>)?;
    let test_break = MenuItem::with_id(app, "test_break", "Test Break Reminder Now", true, None::<&str>)?;
    let pomo_menu = Submenu::with_items(app, "Focus / Pomodoro Timer", true, &[&pomo_off, &pomo_25, &pomo_50, &test_break])?;
    let pick_glb = MenuItem::with_id(app, "pick_glb", "Change Character (.glb)…", true, None::<&str>)?;
    let reset_glb = MenuItem::with_id(app, "reset_glb", "Reset to Default Character", true, None::<&str>)?;
    let test_done = MenuItem::with_id(app, "test_done", "Test: Celebrate (Done)", true, None::<&str>)?;
    let test_run = MenuItem::with_id(app, "test_run", "Test: Battle Ready (Build)", true, None::<&str>)?;
    let reset_pos = MenuItem::with_id(app, "reset", "Reset Position", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit BENI", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&toggle_vis, &toggle_roam, &toggle_perch, &toggle_sound, &size_menu, &pomo_menu, &sep, &pick_glb, &reset_glb, &sep, &test_done, &test_run, &reset_pos, &sep, &quit],
    )?;

    let state_cb = state.clone();
    TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("BENI Desktop Buddy (Rust + Tauri)")
        .icon(app.default_window_icon().cloned().unwrap())
        .on_menu_event(move |app, event| {
            match event.id().as_ref() {
                "toggle_vis" => {
                    let show = {
                        let mut v = state_cb.visible.lock().unwrap();
                        *v = !*v;
                        *v
                    };
                    if let Some(win) = app.get_webview_window("main") {
                        if show { let _ = win.show(); } else { let _ = win.hide(); }
                    }
                }
                "roam" => {
                    let val = {
                        let mut s = state_cb.settings.lock().unwrap();
                        s.roam_enabled = !s.roam_enabled;
                        s.roam_enabled
                    };
                    state_cb.save();
                    let _ = app.emit("set-roam", val);
                }
                "perch" => {
                    let val = {
                        let mut s = state_cb.settings.lock().unwrap();
                        s.perch_enabled = !s.perch_enabled;
                        s.perch_enabled
                    };
                    state_cb.save();
                    let _ = app.emit("set-perch", val);
                }
                "sound" => {
                    let val = {
                        let mut s = state_cb.settings.lock().unwrap();
                        s.sound_enabled = !s.sound_enabled;
                        s.sound_enabled
                    };
                    state_cb.save();
                    let _ = app.emit("set-sound", val);
                }
                "size_150" | "size_210" | "size_280" => {
                    let size = event.id().as_ref().trim_start_matches("size_").parse::<i32>().unwrap_or(210);
                    state_cb.settings.lock().unwrap().pet_size = size;
                    state_cb.save();
                    let _ = app.emit("set-size", size);
                }
                "pomo_0" | "pomo_25" | "pomo_50" => {
                    let mins = event.id().as_ref().trim_start_matches("pomo_").parse::<i32>().unwrap_or(0);
                    state_cb.settings.lock().unwrap().pomodoro_minutes = mins;
                    state_cb.save();
                    let mut ends = state_cb.pomodoro_ends_at.lock().unwrap();
                    *ends = if mins > 0 {
                        Some(std::time::Instant::now() + Duration::from_secs((mins as u64) * 60))
                    } else {
                        None
                    };
                }
                "pick_glb" => {
                    let app_h = app.clone();
                    let st = state_cb.clone();
                    app.dialog()
                        .file()
                        .add_filter("glTF Binary", &["glb"])
                        .pick_file(move |file_path| {
                            if let Some(fp) = file_path {
                                let p = fp.to_string();
                                if Path::new(&p).is_file() {
                                    st.settings.lock().unwrap().custom_model_path = Some(p);
                                    st.save();
                                    let ts = std::time::SystemTime::now()
                                        .duration_since(std::time::UNIX_EPOCH)
                                        .map(|d| d.as_millis())
                                        .unwrap_or(0);
                                    let _ = app_h.emit("reload-model", format!("/custom-model.glb?v={ts}"));
                                }
                            }
                        });
                }
                "reset_glb" => {
                    state_cb.settings.lock().unwrap().custom_model_path = None;
                    state_cb.save();
                    let _ = app.emit("reload-model", "/assets/model.glb");
                }
                "test_done" => {
                    let _ = app.emit("agent-event", serde_json::json!({ "state": "done", "source": "Claude", "msg": "All tests green!" }));
                }
                "test_run" => {
                    let _ = app.emit("agent-event", serde_json::json!({ "state": "running", "source": "Build", "msg": "Running tests…" }));
                }
                "test_break" => {
                    let _ = app.emit("break-coach", serde_json::json!({ "msg": "Time to stretch! Take a quick break." }));
                }
                "reset" => {
                    state_cb.settings.lock().unwrap().last_pos = None;
                    state_cb.save();
                    let _ = app.emit("reset-pos", ());
                }
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            set_ignore_mouse,
            set_pet_rect,
            open_context_menu,
            focus_app,
            save_position
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let config_dir = handle.path().app_config_dir().unwrap_or_else(|_| PathBuf::from("."));
            let settings_path = config_dir.join("settings.json");
            let settings = load_settings(&settings_path);
            let initial_ends = if settings.pomodoro_minutes > 0 {
                Some(std::time::Instant::now() + Duration::from_secs((settings.pomodoro_minutes as u64) * 60))
            } else {
                None
            };
            let state = Arc::new(SharedState {
                settings: Mutex::new(settings.clone()),
                settings_path,
                overlay_origin: Mutex::new((0.0, 0.0)),
                pet_rect: Mutex::new((1000.0, 560.0, settings.pet_size as f64)),
                dragging: Mutex::new(false),
                visible: Mutex::new(true),
                pomodoro_ends_at: Mutex::new(initial_ends),
            });
            app.manage(state.clone());

            // Span overlay across all connected displays
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(monitors) = win.available_monitors() {
                    if !monitors.is_empty() {
                        let mut min_x = i32::MAX;
                        let mut min_y = i32::MAX;
                        let mut max_x = i32::MIN;
                        let mut max_y = i32::MIN;
                        for m in monitors {
                            let p = m.position();
                            let s = m.size();
                            min_x = min_x.min(p.x);
                            min_y = min_y.min(p.y);
                            max_x = max_x.max(p.x + s.width as i32);
                            max_y = max_y.max(p.y + s.height as i32);
                        }
                        let _ = win.set_position(PhysicalPosition::new(min_x, min_y));
                        let _ = win.set_size(PhysicalSize::new((max_x - min_x) as u32, (max_y - min_y) as u32));
                        *state.overlay_origin.lock().unwrap() = (min_x as f64, min_y as f64);
                    }
                }
                let _ = win.set_ignore_cursor_events(true);
            }

            let root = resolve_asset_root(&handle);
            start_http_bridge(handle.clone(), root, state.clone());
            start_battery_monitor(handle.clone());
            start_window_perch_monitor(handle.clone(), state.clone());
            start_cursor_hit_monitor(handle.clone(), state.clone());
            start_pomodoro_monitor(handle.clone(), state.clone());
            setup_tray(&handle, state.clone())?;

            // Global hotkey: Cmd+Shift+B toggles BENI visibility
            let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyB);
            let st_hk = state.clone();
            let _ = handle.global_shortcut().on_shortcut(shortcut, move |app, _sc, ev| {
                if ev.state() == ShortcutState::Pressed {
                    let show = {
                        let mut v = st_hk.visible.lock().unwrap();
                        *v = !*v;
                        *v
                    };
                    if let Some(win) = app.get_webview_window("main") {
                        if show { let _ = win.show(); } else { let _ = win.hide(); }
                    }
                }
            });

            // Point WebView at local HTTP server so ES modules + model.glb load with zero CORS issues
            if let Some(win) = app.get_webview_window("main") {
                let target: tauri::Url = format!("http://127.0.0.1:{PORT}/desktop/pet.html").parse().unwrap();
                let _ = win.navigate(target);
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running BENI Tauri app");
}
