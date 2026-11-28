/**
 * The address a person typed, carried from one sign-in card to the next in memory (D-363 §9): from the password
 * form to *Forgot your password?*, and from a reset that worked back to the form, so nobody types it a third
 * time. Memory only — never the address bar, the history or storage, where an address would outlive the visit.
 * Read without being taken, so a render that runs twice reads the same; the card that used it releases it.
 */
let held = '';

export const holdAddress = (address: string): void => {
  held = address;
};

export const heldAddress = (): string => held;

export const releaseAddress = (): void => {
  held = '';
};
