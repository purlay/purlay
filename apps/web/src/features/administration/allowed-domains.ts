/**
 * The domains typed into the list of those let in, as they are sent. A name with letters beyond a to z goes in the form mail and
 * the server's own check have it (`xn--`), worked out by the browser's own reading of a name; the server then judges what it is sent.
 */
import { normalisedCompanyDomain } from '@purlay/types/workspace-identity';

interface AllowedDomains {
  readonly taken: readonly string[];
  /** The entries that are no such name, as they were typed. */
  readonly refused: readonly string[];
}

const sentAs = (entry: string): string | undefined =>
  // Capitals of such a name are not guessed: `IŞIK` is ışık to who types it and işik to a browser, two names of two owners.
  /\P{ASCII}/u.test(entry) && entry !== entry.toLowerCase()
    ? undefined
    : normalisedCompanyDomain(entry);

export const allowedDomains = (typed: string): AllowedDomains => {
  const taken = new Set<string>();
  const refused = new Set<string>();
  for (const entry of typed.split(/[,\s]+/).filter((part) => part !== '')) {
    const domain = sentAs(entry);
    if (domain === undefined) refused.add(entry);
    else taken.add(domain);
  }
  return { taken: [...taken], refused: [...refused] };
};
