/**
 * An item's words made for elsewhere (D-524): the name of the git branch it is worked on, and the item as Markdown. Pure: what is
 * read for them and the clipboard are `use-copy-item-words.ts`'.
 */
import {
  itemReferencesOf,
  itemReferenceUrl,
  parseMarkdown,
  unwrapEmptyLinks,
} from '@purlay/markdown';
import { searchFold } from '@purlay/types';

/** The longest branch name made: short enough to be read whole in a terminal and in a list of branches. */
export const BRANCH_NAME_MAX = 60;

/** Latin letters that are a letter of their own and not one with a mark, which `searchFold` leaves as they are. */
const SPELT: Readonly<Record<string, string>> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
};

/** The words of a title in plain small letters and digits; none for a title written in another script. */
const plainWords = (title: string): readonly string[] =>
  searchFold(title)
    .replace(/[ßæœøłđðþ]/gu, (letter) => SPELT[letter] ?? '')
    .split(/[^a-z0-9]+/u)
    .filter((word) => word !== '');

/**
 * `kmy-7-odeme-ekrani`: the key, then as many whole words of the title as there is room for. Its characters are ones git and every
 * shell take as they are. A first word longer than the room is cut, so the name never says nothing of a title that has words.
 */
export const branchNameOf = (key: string, title: string): string => {
  const start = key.toLowerCase();
  const [first, ...rest] = plainWords(title);
  if (first === undefined) return start;
  let name = `${start}-${first}`.slice(0, BRANCH_NAME_MAX);
  for (const word of rest) {
    if (name.length + 1 + word.length > BRANCH_NAME_MAX) break;
    name += `-${word}`;
  }
  return name;
};

/** What of an item is copied: its key (empty in no project), its title and its description, which is Markdown. */
interface CopiedItem {
  readonly key: string;
  readonly title: string;
  readonly body: string;
}

/** The title's own characters, kept from being read as marks. */
const escaped = (title: string): string =>
  title.replace(/[\\*_`~[\]<>]/gu, (character) => `\\${character}`);

/**
 * `# KMY-7 Title`, then the description. A reference to an item (D-391) is written with an address only this product reads, so it is
 * given the web address that opens the item.
 */
export const itemMarkdown = (
  { key, title, body }: CopiedItem,
  addressOf: (itemId: string) => string,
): string => {
  const heading = `# ${key === '' ? '' : `${key} `}${escaped(title)}`;
  if (body === '') return heading;
  const words = itemReferencesOf(parseMarkdown(body)).reduce(
    (text, itemId) => text.replaceAll(`](${itemReferenceUrl(itemId)})`, `](${addressOf(itemId)})`),
    unwrapEmptyLinks(body),
  );
  return `${heading}\n\n${words}`;
};
