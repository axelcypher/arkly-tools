// Gemeinsame Bausteine der Dateibefehle aller Apps – ohne eigene Tauri-Befehle. In commands.rs eingebunden (also in jeder
// Hülle); darauf bauen die Befehle hier, in umbenennen.rs, oeffnen.rs und die der Apps (apps/formulare, apps/ava) auf.
//
// Grundsätze: ersetzt wird nur atomar (write_atomic), neu angelegt nie überschreibend, und bricht das Anlegen ab, bleibt
// keine halbe Datei liegen. Umbenennen überschreibt nie. Nicht jede App nutzt jeden Baustein (dead_code).

/// Stand einer Datei beim Lesen – geschrieben wird nur, wenn er noch gilt
#[derive(serde::Deserialize, Clone, Copy, Debug, PartialEq)]
struct ErwarteterStand {
    groesse: u64,
    /// letzte Änderung (ms seit 1970)
    geaendert: u64,
}

/// Wortlaut, an dem die Oberfläche „von außen geändert“ erkennt (istGeaendert in packages/core/src/platform/files.ts)
const DATEI_GEAENDERT: &str = "wurde inzwischen geändert – bitte neu einlesen und erneut versuchen";

/// Fehler, wenn die Datei nicht (mehr) den erwarteten Stand hat
fn stand_pruefen(p: &std::path::Path, erwartet: ErwarteterStand) -> Result<(), String> {
    let gleich = match std::fs::metadata(p) {
        Ok(m) => m.is_file() && m.len() == erwartet.groesse && projekt_ms(&m) == erwartet.geaendert,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(format!("{}: {}", p.display(), e)),
    };
    if gleich {
        Ok(())
    } else {
        Err(format!("{}: {DATEI_GEAENDERT}", p.display()))
    }
}

/// Base64-Daten aus der Oberfläche
fn base64_lesen(daten: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD.decode(daten.as_bytes()).map_err(|e| format!("Ungültige Daten: {e}"))
}

/// Hält ein anderes Programm die Datei fest? (Windows: Zugriff verweigert, Freigabe- bzw. Sperrverletzung)
#[allow(dead_code)]
fn datei_belegt(e: &std::io::Error) -> bool {
    matches!(e.raw_os_error(), Some(5) | Some(32) | Some(33))
}

/// Fehlertext mit Pfad; eine belegte Datei in Klartext
#[allow(dead_code)]
fn datei_fehler(p: &std::path::Path, e: &std::io::Error) -> String {
    if datei_belegt(e) {
        format!("{}: Die Datei ist in einem anderen Programm geöffnet – bitte dort schließen", p.display())
    } else {
        format!("{}: {}", p.display(), e)
    }
}

/// Ist das Dokument gerade in Excel oder Word geöffnet? Office legt daneben eine Besitzerdatei „~$…“ an
/// (bei langen Namen ohne die ersten beiden Zeichen).
#[allow(dead_code)]
fn office_offen(p: &std::path::Path) -> bool {
    let (Some(ordner), Some(name)) = (p.parent(), p.file_name().and_then(|n| n.to_str())) else { return false };
    let kurz: String = name.chars().skip(2).collect();
    ordner.join(format!("~${name}")).exists() || (!kurz.is_empty() && ordner.join(format!("~${kurz}")).exists())
}

/// Neue Datei anlegen und mit `fuellen` beschreiben – nie überschreibend (`AlreadyExists`, wenn es sie gibt). Scheitert das
/// Füllen (Datenträger voll, Netz weg), verschwindet die halbe Datei wieder – sonst gälte sie beim nächsten Versuch als
/// „gibt es schon“. (sync_all kann auf manchen SMB-Freigaben scheitern, obwohl die Daten da sind – dann lieber neu versuchen.)
fn neu_anlegen_mit(p: &std::path::Path, fuellen: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>) -> std::io::Result<()> {
    let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(p)?;
    let ergebnis = fuellen(&mut f).and_then(|_| f.sync_all());
    drop(f);
    if ergebnis.is_err() {
        let _ = std::fs::remove_file(p);
    }
    ergebnis
}

/// Neue Datei mit diesem Inhalt anlegen (siehe `neu_anlegen_mit`)
fn neu_anlegen(p: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    neu_anlegen_mit(p, |f| std::io::Write::write_all(f, bytes))
}

/// Zeigen beide Pfade auf dieselbe Datei? (gleicher Pfad ohne Rücksicht auf die Schreibweise und dieselbe Datei auf
/// dem Datenträger – Windows: über die kanonischen Pfade, sonst Gerät und Inode)
#[allow(dead_code)]
fn gleiche_datei(a: &std::path::Path, b: &std::path::Path) -> bool {
    if a.to_string_lossy().to_lowercase() != b.to_string_lossy().to_lowercase() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // symlink_metadata: zwei Verknüpfungen auf dasselbe Ziel sind nicht dieselbe Datei
        match (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
            (Ok(x), Ok(y)) => x == y,
            _ => false,
        }
    }
}

/// Benennt eine Datei um bzw. verschiebt sie; `Ok(false)`, wenn es das Ziel schon gibt (nichts geändert). Nur dieselbe
/// Datei in anderer Schreibweise (Windows, macOS: Groß-/Kleinschreibung egal) zählt nicht als vorhandenes Ziel. Den
/// Zielordner und den Fehlertext (`datei_fehler`) besorgt der Aufrufer.
#[allow(dead_code)]
fn datei_umbenennen(quelle: &std::path::Path, ziel: &std::path::Path) -> std::io::Result<bool> {
    if quelle == ziel {
        return Ok(true);
    }
    if std::fs::symlink_metadata(ziel).is_ok() && !gleiche_datei(quelle, ziel) {
        return Ok(false);
    }
    std::fs::rename(quelle, ziel).map(|_| true)
}

/// Umbenennen für Dokumente der Apps (PERMIO, FABRIO): nicht, solange Excel oder Word sie geöffnet hat; das Ziel darf es
/// nicht geben. Fehlertexte für die Oberfläche.
#[allow(dead_code)]
fn dokument_umbenennen(quelle: &std::path::Path, ziel: &std::path::Path) -> Result<(), String> {
    if !quelle.is_file() {
        return Err(format!("{}: Datei nicht gefunden", quelle.display()));
    }
    if office_offen(quelle) {
        return Err(format!("{}: Die Datei ist gerade in Excel bzw. Word geöffnet – bitte dort schließen", quelle.display()));
    }
    if !datei_umbenennen(quelle, ziel).map_err(|e| datei_fehler(quelle, &e))? {
        return Err(format!("{}: Die Datei gibt es schon", ziel.display()));
    }
    log::info!("Umbenannt: {} → {}", quelle.display(), ziel.display());
    Ok(())
}

/// Darf das Dokument ersetzt werden? Nur, wenn es das gibt, es noch den Stand vom Lesen hat (falls angegeben) und Excel
/// bzw. Word es nicht geöffnet hat.
fn ersetzbar(p: &std::path::Path, stand: Option<ErwarteterStand>) -> Result<(), String> {
    if !p.is_file() {
        return Err(format!("{}: Datei nicht gefunden", p.display()));
    }
    if let Some(s) = stand {
        stand_pruefen(p, s)?;
    }
    if office_offen(p) {
        return Err(format!("{}: Die Datei ist gerade in Excel bzw. Word geöffnet – bitte dort schließen", p.display()));
    }
    Ok(())
}

/// Prüfen, sichern, noch einmal prüfen, schreiben: Die Sicherung kann dauern (große Datei, Netzlaufwerk) – wurde das
/// Dokument währenddessen geändert oder geöffnet, bleibt es unberührt. Ergebnis: der Pfad der Sicherung.
fn gesichert_ersetzen(
    p: &std::path::Path,
    bytes: &[u8],
    stand: Option<ErwarteterStand>,
    sichern: impl FnOnce() -> Result<std::path::PathBuf, String>,
) -> Result<std::path::PathBuf, String> {
    ersetzbar(p, stand)?;
    let kopie = sichern()?;
    ersetzbar(p, stand)?;
    write_atomic(p, bytes).map_err(|e| {
        log::error!("Speichern fehlgeschlagen: {}: {}", p.display(), e);
        datei_fehler(p, &e)
    })?;
    Ok(kopie)
}

/// Ersetzt ein vorhandenes Dokument atomar: nur, wenn es noch den Stand vom Lesen hat (falls angegeben), nicht, solange
/// Excel oder Word es geöffnet hat, und erst nach einer Sicherungskopie im App-Ordner (`gesichert_ersetzen`). Ob die Datei ersetzt werden darf
/// (Endung, Ordner), prüft der Aufrufer.
async fn dokument_ersetzen(app: &tauri::AppHandle, p: &std::path::Path, bytes: Vec<u8>, stand: Option<ErwarteterStand>) -> Result<(), String> {
    let (app, ziel) = (app.clone(), p.to_path_buf());
    let laenge = bytes.len();
    let kopie = tauri::async_runtime::spawn_blocking(move || gesichert_ersetzen(&ziel, &bytes, stand, || projekt_sicherung(&app, &ziel)))
        .await
        .map_err(|e| e.to_string())??;
    log::info!("Ersetzt: {} ({} Bytes, Sicherung {})", p.display(), laenge, kopie.display());
    Ok(())
}

/// Datei mit ihrem Standardprogramm bzw. einen Ordner im Dateimanager öffnen – über die Shell des Systems
/// (tauri-plugin-opener, unter Windows ShellExecute), nie über eine Kommandozeile: „&“, „%“ und Kommas in Namen lösen
/// dort nichts aus. `pfad` muss ein vorhandener vollständiger Pfad sein.
fn system_oeffnen(p: &std::path::Path) -> Result<(), String> {
    if !p.is_absolute() || !p.exists() {
        return Err(format!("Nicht gefunden: {}", p.display()));
    }
    tauri_plugin_opener::open_path(p, None::<&str>).map_err(|e| format!("{}: {}", p.display(), e))
}

#[cfg(test)]
mod dateien_tests {
    use super::*;

    fn ordner(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("dateien-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn stand(p: &std::path::Path) -> ErwarteterStand {
        let m = std::fs::metadata(p).unwrap();
        ErwarteterStand { groesse: m.len(), geaendert: projekt_ms(&m) }
    }

    #[test]
    fn ersetzen_prueft_nach_der_sicherung_noch_einmal() {
        let d = ordner("ersetzen");
        let p = d.join("a.xlsx");
        let kopie = d.join("kopie");
        std::fs::write(&p, b"alt").unwrap();
        let gelesen = stand(&p);
        // jemand speichert, während die Sicherung läuft: dessen Stand bleibt
        let e = gesichert_ersetzen(&p, b"neu", Some(gelesen), || {
            std::fs::write(&p, b"von aussen").unwrap();
            Ok(kopie.clone())
        });
        assert!(e.unwrap_err().contains(DATEI_GEAENDERT));
        assert_eq!(std::fs::read(&p).unwrap(), b"von aussen");
        // Excel öffnet die Datei während der Sicherung
        let besitzer = d.join("~$a.xlsx");
        let e = gesichert_ersetzen(&p, b"neu", None, || {
            std::fs::write(&besitzer, b"").unwrap();
            Ok(kopie.clone())
        });
        assert!(e.unwrap_err().contains("geöffnet"));
        assert_eq!(std::fs::read(&p).unwrap(), b"von aussen");
        // ohne Störung wird ersetzt; ohne Sicherung nicht
        std::fs::remove_file(&besitzer).unwrap();
        assert!(gesichert_ersetzen(&p, b"neu", Some(stand(&p)), || Err("voll".into())).is_err());
        assert_eq!(std::fs::read(&p).unwrap(), b"von aussen");
        assert_eq!(gesichert_ersetzen(&p, b"neu", Some(stand(&p)), || Ok(kopie.clone())), Ok(kopie.clone()));
        assert_eq!(std::fs::read(&p).unwrap(), b"neu");
        std::fs::remove_dir_all(&d).unwrap();
    }

    // nur Linux: macOS (APFS) unterscheidet Groß-/Kleinschreibung standardmäßig nicht
    #[cfg(target_os = "linux")]
    #[test]
    fn gleiche_datei_nur_bei_derselben_datei() {
        let d = ordner("gleich");
        std::fs::write(d.join("Mail.msg"), "a").unwrap();
        assert!(gleiche_datei(&d.join("Mail.msg"), &d.join("Mail.msg")));
        // andere Schreibweise: auf einem Dateisystem mit Groß-/Kleinschreibung eine andere Datei
        std::fs::write(d.join("mail.msg"), "b").unwrap();
        assert!(!gleiche_datei(&d.join("Mail.msg"), &d.join("mail.msg")));
        assert!(!gleiche_datei(&d.join("Mail.msg"), &d.join("x.msg")));
        // Umbenennen darf die andere Datei deshalb nicht ersetzen
        assert!(dokument_umbenennen(&d.join("Mail.msg"), &d.join("mail.msg")).unwrap_err().contains("gibt es schon"));
        assert_eq!(std::fs::read(d.join("mail.msg")).unwrap(), b"b");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn umbenennen_ueberschreibt_nie_und_nicht_bei_offenem_office() {
        let d = ordner("umbenennen");
        let (a, b) = (d.join("LV A.xlsx"), d.join("LV B.xlsx"));
        std::fs::write(&a, "a").unwrap();
        std::fs::write(&b, "b").unwrap();
        assert!(dokument_umbenennen(&a, &b).unwrap_err().contains("gibt es schon"));
        assert_eq!(std::fs::read(&b).unwrap(), b"b");
        std::fs::remove_file(&b).unwrap();
        std::fs::write(d.join("~$LV A.xlsx"), "x").unwrap();
        assert!(dokument_umbenennen(&a, &b).unwrap_err().contains("geöffnet"));
        std::fs::remove_file(d.join("~$LV A.xlsx")).unwrap();
        dokument_umbenennen(&a, &b).unwrap();
        assert!(!a.exists() && b.is_file());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn abgebrochenes_anlegen_hinterlaesst_keine_teildatei() {
        let d = ordner("teil");
        let p = d.join("Rechnung.pdf");
        let r = neu_anlegen_mit(&p, |f| {
            std::io::Write::write_all(f, b"halb")?;
            Err(std::io::Error::other("Datenträger voll"))
        });
        assert!(r.is_err() && !p.exists());
        neu_anlegen(&p, b"ganz").unwrap();
        // vorhanden: nie überschreiben, und auch nicht löschen
        assert_eq!(neu_anlegen(&p, b"anders").unwrap_err().kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&p).unwrap(), b"ganz");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn schreiben_nur_mit_dem_stand_vom_lesen() {
        let d = ordner("stand");
        let p = d.join("Haus.oap");
        std::fs::write(&p, "alt").unwrap();
        let s = stand(&p);
        assert!(stand_pruefen(&p, s).is_ok());
        std::fs::write(&p, "von außen").unwrap();
        assert!(stand_pruefen(&p, s).unwrap_err().contains("inzwischen geändert"));
        std::fs::remove_file(&p).unwrap();
        assert!(stand_pruefen(&p, s).unwrap_err().contains("inzwischen geändert"));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn gleichzeitiges_atomares_schreiben_vermischt_nichts() {
        let d = ordner("atomar");
        let p = d.join("allgemein.json");
        let faeden: Vec<_> = (0..8u8)
            .map(|i| {
                let p = p.clone();
                std::thread::spawn(move || {
                    for _ in 0..20 {
                        write_atomic(&p, &vec![b'a' + i; 40_000]).unwrap();
                    }
                })
            })
            .collect();
        for f in faeden {
            f.join().unwrap();
        }
        let inhalt = std::fs::read(&p).unwrap();
        assert_eq!(inhalt.len(), 40_000);
        assert!(inhalt.iter().all(|b| *b == inhalt[0]));
        // keine temporären Dateien übrig
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[cfg(unix)]
    #[test]
    fn nicht_lesbarer_unterordner_leert_die_liste_nicht() {
        use std::os::unix::fs::PermissionsExt;
        let d = ordner("liste");
        std::fs::create_dir_all(d.join("2026-014 EFH Muster")).unwrap();
        let zu = d.join("System Volume Information");
        std::fs::create_dir_all(&zu).unwrap();
        std::fs::set_permissions(&zu, std::fs::Permissions::from_mode(0o000)).unwrap();
        let mut out = Vec::new();
        let r = projekt_sammle(&d, "", 2, &mut out);
        std::fs::set_permissions(&zu, std::fs::Permissions::from_mode(0o755)).unwrap();
        r.unwrap();
        assert!(out.iter().any(|e| e.pfad == "2026-014 EFH Muster"));
        // die Wurzel selbst nicht lesbar: weiter ein Fehler
        assert!(projekt_sammle(&d.join("fehlt"), "", 2, &mut Vec::new()).is_err());
        // auch ohne Rechteprüfung (root): ein fehlender Unterordner überspringt, statt zu scheitern
        assert!(projekt_sammle(&d.join("fehlt"), "fehlt", 2, &mut Vec::new()).is_ok());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn konfigurationsordner_aus_dem_zeiger() {
        let basis = std::path::Path::new("/lokal/arch-tools");
        let netz = |t: &str| konfig_ordner_aus(basis, Some(t)).map(|p| p.to_string_lossy().into_owned());
        assert_eq!(konfig_ordner_aus(basis, None).unwrap(), basis);
        assert_eq!(netz(r#"{"ordner":" /netz/buero "}"#).unwrap(), "/netz/buero");
        assert_eq!(netz(r#"{"modus":"netzwerk","ordner":"/netz/buero"}"#).unwrap(), "/netz/buero");
        assert_eq!(netz(r#"{"modus":"einzelplatz","ordner":"/netz/buero"}"#).unwrap(), "/lokal/arch-tools");
        assert_eq!(netz(r#"{"ordner":""}"#).unwrap(), "/lokal/arch-tools");
        assert!(netz("{").is_err());
    }
}
