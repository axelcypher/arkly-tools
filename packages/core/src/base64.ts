/** Bytes ↔ Base64 – ohne Plattform, für Archiv, Dateibefehle und Einstellungen (auch über `platform/files` zu haben) */

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  // in Stücken: sonst zu viele Argumente für einen Aufruf
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
