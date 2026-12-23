//! Desktop-Hülle für die Kostenermittlung. Die Befehle (Speichern-Dialoge, Protokoll) sind allen Apps
//! gemeinsam und stehen in packages/core/tauri/commands.rs.

include!("../../../../packages/core/tauri/commands.rs");
include!("../../../../packages/core/tauri/prozess.rs");
include!("../../../../packages/core/tauri/pdf.rs");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(log_plugin("kostenermittlung"))
        .plugin(tauri_plugin_dialog::init())
        // Links (Normen, Gesetze) im Standardbrowser öffnen
        .plugin(tauri_plugin_opener::init())
        // automatische Updates: signiertes Manifest je App (tauri.conf.json → plugins.updater)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // die gemeinsamen Befehle (Liste in commands.rs) und die eigenen dieser Hülle
        .invoke_handler(gemeinsame_befehle![
            excel_als_pdf
        ])
        .setup(|app| {
            log::info!("{} {} gestartet", app.package_info().name, app.package_info().version);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der Anwendung");
}
