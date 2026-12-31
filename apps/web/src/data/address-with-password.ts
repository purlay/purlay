/**
 * Whether a text holds an address with a user in it, as `https://ayse:s3cret@example.com` (D-520, rule 12). A form that asks for a
 * link keeps no such text of what was begun in it, in whichever field it was pasted.
 *
 * Only what stands before the first `/` of a whole address is its user: an e-mail address, a time or a page such as
 * `https://example.com/@ayse` is no secret, and a note is not to be lost for one. A password may have a `/` of its own
 * (`postgres://ayse:s3/cret@…`), so after a user and a `:` it goes as far as the `@`, unless a port stands there: a password
 * that begins as `3000/` is not told from the page `http://localhost:3000/@ayse`, and is kept as one.
 */
const ADDRESS_WITH_USER = /[a-z\d+.-]:\/\/(?:[^/?#\\]*$|[^/?#\\:[]*:(?!\d{1,5}[/?#\\]))/i;

/** Asked of each stretch that ends at an `@`, so that a long text is read once and not again from each of its letters. */
export const holdsPassword = (text: string): boolean =>
  text.split(/\s/).some((word) =>
    word
      .split('@')
      .slice(0, -1)
      .some((before) => ADDRESS_WITH_USER.test(before)),
  );

/** For the `mayKeep` of such a form (`use-begun-form.ts`, `use-begun-draft.ts`). */
export const withoutPassword = (_field: string, value: unknown): boolean =>
  typeof value !== 'string' || !holdsPassword(value);
