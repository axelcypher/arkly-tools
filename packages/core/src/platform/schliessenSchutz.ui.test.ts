// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { schliessenSchutz, useSchliessenSchutz } from './schliessenSchutz';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
/** true, wenn das Verlassen der Seite aufgehalten wird */
const verlassen = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('Schutz vor dem Verlassen mit ungespeicherten Änderungen', () => {
  it('fragt erst beim Verlassen nach dem Stand; abgemeldet ohne Wirkung', () => {
    let geaendert = false;
    const ab = schliessenSchutz(() => geaendert);
    expect(verlassen()).toBe(false);
    geaendert = true;
    expect(verlassen()).toBe(true);
    ab();
    expect(verlassen()).toBe(false);
  });

  it('als Hook folgt er dem Zustand und endet mit der Komponente', async () => {
    const App = ({ geaendert }: { geaendert: boolean }) => (useSchliessenSchutz(geaendert), null);
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(App, { geaendert: true })));
    expect(verlassen()).toBe(true);
    await act(async () => root.render(createElement(App, { geaendert: false })));
    expect(verlassen()).toBe(false);
    await act(async () => root.render(createElement(App, { geaendert: true })));
    await act(async () => root.unmount());
    expect(verlassen()).toBe(false);
  });
});
