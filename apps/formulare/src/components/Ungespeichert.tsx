/** Punkt an einem Eintrag mit ungespeicherten Eingaben (Navigation, Gliederung, Blattreiter) */
export function Ungespeichert({ titel = 'Nicht gespeicherte Eingaben' }: { titel?: string }) {
  return <span className="fo-ungespeichert" role="img" aria-label={titel} title={titel} />;
}
