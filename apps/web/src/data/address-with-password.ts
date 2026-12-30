/**
 * Whether a text holds an address with a user in it, as `https://ayse:s3cret@example.com` or `ayse:s3cret@example.com` (D-520, rule
 * 12). A form that asks for a link keeps no such text of what was begun in it, in whichever field it was pasted.
 *
 * What follows a `:` in the host is a port, or a password that is not typed to its end yet. A `@` further on is a page's own (`https://example.com/@ayse`), unless a `:` stands before it in the host: a password may hold a
 * `/`, and would be read as the start of a path.
 */
const IN_ADDRESS = /\/\/[^\s/?#\\]*(?:@|:\S*@|:(?!\d*(?:[\s/?#\\]|$)))/;
const WITHOUT_SCHEME = /(?:^|\s)[^\s/?#:@]+:(?!\/\/)\S+@/;

export const holdsPassword = (text: string): boolean =>
  IN_ADDRESS.test(text) || WITHOUT_SCHEME.test(text);

/** For the `mayKeep` of such a form (`use-begun-form.ts`, `use-begun-draft.ts`). */
export const withoutPassword = (_field: string, value: unknown): boolean =>
  typeof value !== 'string' || !holdsPassword(value);
