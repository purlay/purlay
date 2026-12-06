/**
 * The dashboard's small per-device memory (a remembered view, hidden widgets, the week's meeting notes): read and written
 * through `localStorage`, and a refused storage (a private window) leaves the page working with its defaults.
 */
export const readStored = <T>(key: string, fallback: T): T => {
  try {
    const text = localStorage.getItem(key);
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
};

export const writeStored = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage refused: the choice lives for this page only.
  }
};
