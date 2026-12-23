import { describe, expect, it } from 'vitest';
import { entschluesseln } from './text';

describe('Entitäten in Normtexten', () => {
  it('eine ungültige Zeichennummer wird ersetzt, statt den ganzen Text zu verwerfen', () => {
    expect(entschluesseln('&#167;&#xA7; 6 Abst&auml;nde')).toBe('§§ 6 Abstände');
    expect(entschluesseln('a&#1114112;b&#xFFFFFFF;c')).toBe('a\ufffdb\ufffdc');
  });
});
