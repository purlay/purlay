/** Where the focus goes back to when New item closes: what opened it, or what is drawn in its place since. */
import { useState } from 'react';
import { openerOf } from '../../ui/focus-home';

export const useOpener = (): (() => HTMLElement | null) => {
  // What opened it, read as it first draws: the title's autofocus moves the focus into the dialog before Radix's open
  // focus runs, so asking then would find the title, and the focus went nowhere when it closed.
  const [opener] = useState(() => openerOf(document.activeElement));
  // How to find the opener again if what drew it drew a new one meanwhile (the toolbar's split button does): the same kind of
  // control with the same name, where the opener was (audit F11).
  const [openerName] = useState(() =>
    opener === null
      ? null
      : {
          tag: opener.tagName,
          label: opener.getAttribute('aria-label'),
          words: opener.textContent.trim(),
          within: opener.closest('[data-screen], aside, main'),
        },
  );
  return (): HTMLElement | null => {
    if (opener?.isConnected === true) return opener;
    if (openerName === null) return null;
    const scope = openerName.within?.isConnected === true ? openerName.within : document;
    return (
      [...scope.querySelectorAll<HTMLElement>(openerName.tag)].find(
        (each) =>
          each.getAttribute('aria-label') === openerName.label &&
          each.textContent.trim() === openerName.words,
      ) ?? null
    );
  };
};
