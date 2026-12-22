/**
 * Feste Farben von Lageplan, Ausdruck und 3D-Ansicht an einer Stelle: Bildschirm, Papier und Legende zeigen dasselbe.
 * Zeichenfläche und Papier bleiben in jedem Schema hell, deshalb keine Variablen; Schrift, Rahmen und Auswahl kommen
 * weiter aus `.canvas` bzw. `.report`, die Farben der Versiegelung aus `@core/lageplan`.
 */

/** Umriss von Hauptanlage und Gebäudeteilen */
export const GEBAEUDE_RAND = '#1d3f96';
/** Gebäudeteil als Garage oder Nebenanlage (Füllung) */
export const ANLAGE_FUELLUNG = '#8a8f99';
/** Umriss der eigenen Flächen und der Flächen des Nachbarn im Ausdruck */
export const FLAECHE_RAND = '#5b6068';
export const NACHBAR_RAND = '#9aa0a6';

/** 3D: Geschosse nach Einstufung, Gelände aus der IFC, Ebene der gemittelten Geländeoberfläche */
export const VOLLGESCHOSS = '#2e9d58';
export const KEIN_VOLLGESCHOSS = '#8a8f99';
/** Einstufung offen („prüfen“) */
export const VOLLGESCHOSS_OFFEN = '#d9912b';
export const GELAENDE = '#9cbf7a';
export const GELAENDE_MITTEL = '#2a5bd7';
