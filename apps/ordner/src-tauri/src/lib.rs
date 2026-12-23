//! Desktop-Hülle der App „Projekt“ (früher „Projektordner“; Kennung und Installer-Name bleiben). Alle Befehle – Dialoge, Protokoll, Projektordner und
//! Konfigurationsordner – stehen gemeinsam für alle Apps in packages/core/tauri/commands.rs.
//!
//! Grundsatz: In Projektordnern werden nur neue Ordner und Dateien angelegt (und auf Wunsch Mails umbenannt); ersetzt wird allein die
//! Projektdatei (.oap), mit Sicherungskopie. Nichts wird verschoben oder gelöscht, und jeder Pfad bleibt
//! innerhalb des vom Benutzer gewählten Ordners.
//!
//! Mails benennen: Dateien im Projektordner umbenennen (packages/core/tauri/umbenennen.rs) – nur innerhalb des
//! Projektordners, nie überschreibend.
//!
//! Projektbrowser: Dateien des Projektordners mit ihrem Programm öffnen bzw. im Dateimanager zeigen
//! (packages/core/tauri/oeffnen.rs) – nur innerhalb des Projektordners, ohne zu schreiben.
//!
//! Katasterpläne: QGIS im Hintergrund (qgis_process, packages/core/tauri/qgis.rs) – die Pläne werden nur neu
//! angelegt, nie überschrieben.

include!("../../../../packages/core/tauri/commands.rs");
include!("../../../../packages/core/tauri/prozess.rs");
include!("../../../../packages/core/tauri/qgis.rs");
include!("../../../../packages/core/tauri/umbenennen.rs");
include!("../../../../packages/core/tauri/oeffnen.rs");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(log_plugin("projektordner"))
        .plugin(tauri_plugin_dialog::init())
        // Links (Normen, Gesetze) im Standardbrowser öffnen
        .plugin(tauri_plugin_opener::init())
        // automatische Updates: signiertes Manifest je App (tauri.conf.json → plugins.updater)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // die gemeinsamen Befehle (Liste in commands.rs) und die eigenen dieser Hülle
        .invoke_handler(gemeinsame_befehle![
            qgis_suchen,
            qgis_ausfuehren,
            projekt_datei_umbenennen,
            projekt_datei_oeffnen,
            projekt_datei_zeigen
        ])
        .setup(|app| {
            log::info!("{} {} gestartet", app.package_info().name, app.package_info().version);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der Anwendung");
}
