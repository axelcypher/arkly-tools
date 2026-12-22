// Dateien eines Projektordners mit ihrem Programm öffnen bzw. im Dateimanager zeigen – für den Projektbrowser von
// ATLAS. Per include! in die Hüllen von ATLAS und der Rahmen-App eingebunden (nach commands.rs: projekt_unterhalb).
//
// Nur innerhalb des gewählten Projektordners: kein „..“ und kein absoluter Teilpfad (projekt_unterhalb), und auch nach
// dem Auflösen von Verknüpfungen bzw. Junctions muss das Ziel unter dem Projektordner liegen (kanonisch verglichen).
// Geöffnet wird über die Shell des Systems (tauri-plugin-opener, unter Windows ShellExecute) – ohne Kommandozeile,
// damit Zeichen wie „&“ oder „%“ in Dateinamen nichts auslösen. Es wird nichts geschrieben. Programme und Skripte
// startet der Projektbrowser erst nach einer Rückfrage.

/// `pfad` (relativ zu `root`) als vorhandenen Pfad, der auch aufgelöst unter `root` liegt.
fn projekt_datei_pruefen(root: &str, pfad: &str) -> Result<std::path::PathBuf, String> {
    let p = projekt_unterhalb(root, pfad)?;
    if !p.exists() {
        return Err(format!("Nicht gefunden: {}", p.display()));
    }
    let wurzel = std::fs::canonicalize(root).map_err(|e| format!("{}: {}", root, e))?;
    let ziel = std::fs::canonicalize(&p).map_err(|e| format!("{}: {}", p.display(), e))?;
    if !ziel.starts_with(&wurzel) {
        return Err(format!("Liegt außerhalb des Projektordners: {}", p.display()));
    }
    Ok(p)
}

/// Öffnet `pfad` (relativ zu `root`, mit „/“ getrennt) mit dem Standardprogramm des Systems.
#[tauri::command]
async fn projekt_datei_oeffnen(root: String, pfad: String) -> Result<(), String> {
    system_oeffnen(&projekt_datei_pruefen(&root, &pfad)?)
}

/// Zeigt `pfad` (relativ zu `root`) im Dateimanager – den Ordner, in dem die Datei liegt, mit der Datei markiert.
#[tauri::command]
async fn projekt_datei_zeigen(app: tauri::AppHandle, root: String, pfad: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = projekt_datei_pruefen(&root, &pfad)?;
    app.opener().reveal_item_in_dir(&p).map_err(|e| format!("{}: {}", p.display(), e))
}
