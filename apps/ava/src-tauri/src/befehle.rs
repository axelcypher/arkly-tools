// Befehle der AVA-App: LV-Dateien, Kostenkontrolle und Rechnungen in den Gewerkeordnern, Scans übernehmen,
// Mailentwürfe öffnen. Per include! in die Hülle der App (lib.rs) und in die Rahmen-App (apps/suite) eingebunden.
// Voraussetzung: packages/core/tauri/commands.rs ist davor eingebunden (projekt_unterhalb, projekt_sicherung und die
// Bausteine aus dateien.rs: dokument_ersetzen, dokument_umbenennen, neu_anlegen, system_oeffnen …). Lesen,
// Auflisten und neue Dateien anlegen laufen über die gemeinsamen Befehle (projekt_liste, projekt_lesen, projekt_datei_anlegen, projekt_ordner_anlegen).
//
// Grundsatz: Überschrieben wird nur eine vorhandene Datei der App (LV, Projekt, Kostenkontrolle) – atomar, nach
// einer Sicherungskopie und nur, wenn sie seit dem Lesen niemand geändert hat. Verschieben und Umbenennen
// überschreiben nie. Gelöscht wird nur ein übernommener Scan im Scanordner, nachdem er sicher im Projekt liegt.

/// Dateien, die die App ersetzen darf
const AVA_ERSETZBAR: [&str; 7] = ["aslv", "asproj", "oalv", "xlsx", "xlsm", "pdf", "json"];

fn ava_endung(p: &std::path::Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Ersetzt eine vorhandene Datei der App (LV, Projekt, Kostenkontrolle …) atomar – nur, wenn sie noch Größe und
/// Änderungszeit vom Lesen hat, nicht, solange Excel sie geöffnet hat, und erst nach einer Sicherungskopie.
#[tauri::command]
async fn ava_ersetzen(app: tauri::AppHandle, root: String, pfad: String, contents_base64: String, groesse: u64, geaendert: u64) -> Result<(), String> {
    let p = projekt_unterhalb(&root, &pfad)?;
    let endung = ava_endung(&p);
    if !AVA_ERSETZBAR.contains(&endung.as_str()) {
        return Err(format!("{}: Diese Datei darf die App nicht ersetzen", p.display()));
    }
    dokument_ersetzen(&app, &p, base64_lesen(&contents_base64)?, Some(ErwarteterStand { groesse, geaendert })).await
}

/// Ist die Datei gerade in Excel geöffnet?
#[tauri::command]
async fn ava_office_offen(root: String, pfad: String) -> Result<bool, String> {
    Ok(office_offen(&projekt_unterhalb(&root, &pfad)?))
}

/// Benennt eine Datei unter `root` um bzw. verschiebt sie (z. B. ins Archiv); das Ziel wird nie überschrieben.
#[tauri::command]
async fn ava_umbenennen(root: String, von: String, nach: String) -> Result<(), String> {
    let quelle = projekt_unterhalb(&root, &von)?;
    let ziel = projekt_unterhalb(&root, &nach)?;
    // vor dem Anlegen des Zielordners prüfen – sonst bliebe bei einem Fehler ein leerer Ordner zurück
    if quelle.is_file() && !office_offen(&quelle) {
        if let Some(ordner) = ziel.parent() {
            std::fs::create_dir_all(ordner).map_err(|e| format!("{}: {}", ordner.display(), e))?;
        }
    }
    dokument_umbenennen(&quelle, &ziel)
}

/// Übernimmt eine Datei aus dem Scanordner ins Projekt: legt sie unter `ziel` an (nie überschreibend) – mit dem
/// Inhalt `contents_base64`, falls angegeben (z. B. mit vorangestelltem Deckblatt), sonst unverändert – und
/// entfernt sie erst danach aus dem Scanordner. Vorher kommt eine Sicherungskopie in den App-Ordner.
#[tauri::command]
async fn ava_scan_uebernehmen(
    app: tauri::AppHandle,
    scan_ordner: String,
    scan_datei: String,
    root: String,
    ziel: String,
    contents_base64: Option<String>,
) -> Result<(), String> {
    let quelle = projekt_unterhalb(&scan_ordner, &scan_datei)?;
    let ziel_pfad = projekt_unterhalb(&root, &ziel)?;
    if !quelle.is_file() {
        return Err(format!("{}: Scan nicht gefunden", quelle.display()));
    }
    if ziel_pfad.exists() {
        return Err(format!("{}: Die Datei gibt es schon", ziel_pfad.display()));
    }
    if let Some(ordner) = ziel_pfad.parent() {
        std::fs::create_dir_all(ordner).map_err(|e| format!("{}: {}", ordner.display(), e))?;
    }
    let kopie = projekt_sicherung(&app, &quelle)?;
    let bytes = match contents_base64 {
        Some(b) => base64_lesen(&b)?,
        None => std::fs::read(&quelle).map_err(|e| format!("{}: {}", quelle.display(), e))?,
    };
    // bricht das Schreiben ab, verschwindet die Teildatei wieder (neu_anlegen) – sonst gälte sie beim nächsten Versuch als
    // übernommen und eine abgeschnittene Rechnung würde eingetragen
    neu_anlegen(&ziel_pfad, &bytes).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => format!("{}: Die Datei gibt es schon", ziel_pfad.display()),
        _ => format!("{}: {}", ziel_pfad.display(), e),
    })?;
    // erst wenn die Datei vollständig im Projekt liegt, verschwindet der Scan
    let angekommen = std::fs::metadata(&ziel_pfad).map(|m| m.len() == bytes.len() as u64).unwrap_or(false);
    if !angekommen {
        let _ = std::fs::remove_file(&ziel_pfad);
        return Err(format!("{}: unvollständig geschrieben – der Scan bleibt im Scanordner", ziel_pfad.display()));
    }
    if let Err(e) = std::fs::remove_file(&quelle) {
        log::warn!("Scan übernommen, aber nicht aus dem Scanordner entfernt: {}: {}", quelle.display(), e);
        return Err(format!("Übernommen nach {}, aber der Scan ließ sich nicht aus dem Scanordner entfernen: {}", ziel_pfad.display(), e));
    }
    log::info!("Scan übernommen: {} → {} (Sicherung {})", quelle.display(), ziel_pfad.display(), kopie.display());
    Ok(())
}

/// Öffnet eine Datei mit dem zugehörigen Programm.
#[tauri::command]
async fn ava_oeffnen(pfad: String) -> Result<(), String> {
    system_oeffnen(std::path::Path::new(&pfad))
}

/// Erzeugte Datei im Temp-Ordner `unterordner` ablegen (Name gesäubert, Zeit davor) und mit ihrem Programm öffnen
fn ava_temp(unterordner: &str, name: &str, endung: &str, bytes: &[u8]) -> Result<String, String> {
    let sauber: String = name
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let ordner = std::env::temp_dir().join(unterordner);
    std::fs::create_dir_all(&ordner).map_err(|e| format!("{}: {}", ordner.display(), e))?;
    let zeit = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let p = ordner.join(format!("{zeit} {}{endung}", sauber.trim()));
    std::fs::write(&p, bytes).map_err(|e| format!("{}: {}", p.display(), e))?;
    system_oeffnen(&p)?;
    Ok(p.display().to_string())
}

/// Legt einen Mailentwurf (.eml mit „X-Unsent: 1“, Anhänge eingebettet) im Temp-Ordner ab und öffnet ihn mit dem
/// Mailprogramm – Outlook zeigt ihn als neue, ungesendete Nachricht: nur noch „Senden“.
#[tauri::command]
async fn ava_mail_entwurf(name: String, contents_base64: String) -> Result<String, String> {
    let p = ava_temp("arch-tools-mails", &name, ".eml", &base64_lesen(&contents_base64)?)?;
    log::info!("Mailentwurf geöffnet: {p}");
    Ok(p)
}

/// Erzeugte Datei (z. B. Deckblatt zum Drucken) im Temp-Ordner ablegen und mit ihrem Programm öffnen.
#[tauri::command]
async fn ava_temp_oeffnen(name: String, contents_base64: String) -> Result<String, String> {
    ava_temp("arch-tools-ava", &name, "", &base64_lesen(&contents_base64)?)
}
