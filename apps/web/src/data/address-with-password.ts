/**
 * Whether a text holds an address with a user in it, as `https://ayse:s3cret@example.com` (D-520, rule 12). A form that asks for a
 * link keeps no such text of what was begun in it, in whichever field it was pasted.
 *
 * Only what stands before the first `/` of a whole address is its user: an e-mail address, a time or a page such as
 * `https://example.com/@ayse` is no secret, and a note is not to be lost for one.
 */
const USER_IN_ADDRESS = /[a-z][a-z\d+.-]*:\/\/[^\s/?#\\]*@/i;

export const holdsPassword = (text: string): boolean => USER_IN_ADDRESS.test(text);

/** For the `mayKeep` of such a form (`use-begun-form.ts`, `use-begun-draft.ts`). */
export const withoutPassword = (_field: string, value: unknown): boolean =>
  typeof value !== 'string' || !holdsPassword(value);
