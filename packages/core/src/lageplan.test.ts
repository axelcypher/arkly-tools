import { describe, expect, it } from 'vitest';
import { nutzungAusText, versiegelungAusText } from './lageplan';

describe('Vorschläge aus Bauteilnamen', () => {
  it('Versiegelung: „teil“ zählt nur am Wortanfang, Gartenhaus und Gartenweg sind keine Grünfläche', () => {
    expect(versiegelungAusText('Bauteil 3')).toBe('voll');
    expect(versiegelungAusText('Fertigteil Podest')).toBe('voll');
    expect(versiegelungAusText('Teilfläche Splitt')).toBe('teil');
    expect(versiegelungAusText('Schotterrasen teilversiegelt')).toBe('teil');
    expect(versiegelungAusText('Gartenhaus')).toBe('voll');
    expect(versiegelungAusText('Gartenweg')).toBe('voll');
    expect(versiegelungAusText('Gartenweg Kies')).toBe('teil');
    expect(versiegelungAusText('Garten')).toBe('gruen');
    expect(versiegelungAusText('Vorgarten Rasen')).toBe('gruen');
    expect(versiegelungAusText('Rasengittersteine')).toBe('teil');
  });

  it('Nutzung', () => {
    expect(nutzungAusText('Gartenhaus')).toBe('nebenanlage');
    expect(nutzungAusText('Garagenzufahrt')).toBe('zufahrt');
  });
});
