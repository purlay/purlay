/**
 * What New item's window holds of the items asked for and not yet known to be made (#2483, D-520), pure. The same rules move the
 * words of a window that is open and the draft of one that is closed, so it is no matter which is there when an answer comes.
 *
 * An id is of one making, and lives with the words that were sent under it:
 *
 * - **idle**: nothing was asked for. What is written is a new item.
 * - **sent**: the title was taken out of its field by Create. A title typed since is the next item's, the same words too.
 * - **unknown**: the words sent stand in the fields again, as the answer was lost or the window closed before it. Create asks for
 *   the same item, with other words too: one is made.
 * - **known**: made, so it is idle again, and only what is not in the item stays.
 *
 * The id goes where the outcome is known (made; or taken by one in the trash, and the words go on under another), or where the
 * person lets those words go: emptied and closed, cleared, or another template's. What was refused while the next title was
 * being written waits `behind` it, and comes back once that one is made.
 */
import type { ItemTemplate, WorkItem } from '@purlay/types';
import { bareWords, type ItemWindowFields, type ItemWords } from './item-templates/template-fill';

/** What a press sent of the item itself, as the window showed it. */
export interface SentItem extends ItemWindowFields {
  readonly projectId: string | null;
  readonly parentId: string | null;
}

/** One item asked for: the id it is under, what each press said of it, and its template (`null` for a plain item). */
export interface Making {
  readonly id: string;
  readonly templateId: string | null;
  /** The first press first; there is always one. */
  readonly sent: readonly [SentItem, ...SentItem[]];
}

export type Course =
  | { readonly at: 'idle' }
  | { readonly at: 'sent'; readonly making: Making }
  | { readonly at: 'unknown'; readonly making: Making };

/** The words of a window, open or closed, and what became of the ones sent. */
export interface Held extends ItemWords {
  readonly template: ItemTemplate | null;
  readonly course: Course;
  /** Not made, and another title was being written: the oldest first. */
  readonly behind: readonly Making[];
}

export const NOTHING_SENT: Pick<Held, 'course' | 'behind'> = {
  course: { at: 'idle' },
  behind: [],
};

const FIELDS = [
  'title',
  'body',
  'priority',
  'assigneeId',
  'dueOn',
  'typeId',
  'statusId',
  'parentId',
  'projectId',
] as const satisfies readonly (keyof SentItem)[];

const lastOf = ({ sent }: Making): SentItem => sent.at(-1) ?? sent[0];

const said = (item: Pick<SentItem, (typeof FIELDS)[number]>, field: keyof SentItem): unknown =>
  field === 'body' ? item.body.trim() : item[field];

/** Whether `item` is what an earlier press made: something written between that press and the last is not in it. */
export const madeEarlier = (item: WorkItem, sent: readonly SentItem[]): boolean => {
  const last = sent.at(-1);
  if (last === undefined) return false;
  return sent.some((earlier) =>
    FIELDS.some(
      (field) =>
        said(earlier, field) !== said(last, field) && said(item, field) !== said(last, field),
    ),
  );
};

/** Whether the person has written anything themselves: a title or a description that is not the template's. */
export const written = (held: Held): boolean => {
  const bare = bareWords(held.template);
  return (
    (held.title.trim() !== '' && held.title !== bare.title) ||
    (held.body.trim() !== '' && held.body !== bare.body)
  );
};

/** Whether a title was typed since Create took the one before it out of the field. */
const nextTyped = (held: Held): boolean =>
  held.title !== '' && held.title !== bareWords(held.template).title;

/** The words of a press in the fields again, each where nothing was written since. */
const putBack = <T extends Held>(held: T, sent: ItemWords): T => ({
  ...held,
  title: nextTyped(held) ? held.title : sent.title,
  body: held.body === bareWords(held.template).body ? sent.body : held.body,
});

/** The next one's words: the description of the item sent goes with it. */
const nextWords = <T extends Held>(held: T, sent: ItemWords): T => {
  const bare = bareWords(held.template);
  return {
    ...held,
    title: held.title === '' ? bare.title : held.title,
    body: held.body === sent.body ? bare.body : held.body,
  };
};

/** With nothing written, what waited behind it is what the window is on. */
const broughtBack = <T extends Held>(held: T): T => {
  const [first, ...behind] = held.behind;
  if (first === undefined || held.course.at !== 'idle' || written(held)) return held;
  const { title, body } = lastOf(first);
  return { ...held, title, body, course: { at: 'unknown', making: first }, behind };
};

const makingsOf = ({ course, behind }: Held): readonly Making[] =>
  course.at === 'idle' ? behind : [course.making, ...behind];

const isUnder = (held: Held, id: string): boolean =>
  held.course.at !== 'idle' && held.course.making.id === id;

/** Create: the title out of its field, sent under `freeId` unless the words are those of an item asked for before. */
export const pressed = <T extends Held>(
  held: T,
  sent: SentItem,
  templateId: string | null,
  freeId: string,
): { readonly held: T; readonly making: Making } => {
  const { course } = held;
  const again =
    course.at === 'unknown' && course.making.templateId === templateId ? course.making : null;
  const making: Making =
    again === null
      ? { id: freeId, templateId, sent: [sent] }
      : { ...again, sent: [...again.sent, sent] };
  return {
    making,
    held: {
      ...held,
      title: '',
      course: { at: 'sent', making },
      // Its own answer is still to come.
      behind: course.at === 'sent' ? [...held.behind, course.making] : held.behind,
    },
  };
};

/** The id is taken for good, by one in the trash: the item goes on under `freeId`. */
export const renamed = <T extends Held>(held: T, id: string, freeId: string): T => {
  if (!makingsOf(held).some((each) => each.id === id)) return held;
  const under = (making: Making): Making => (making.id === id ? { ...making, id: freeId } : making);
  return {
    ...held,
    course:
      held.course.at === 'idle'
        ? held.course
        : { ...held.course, making: under(held.course.making) },
    behind: held.behind.map(under),
  };
};

/** Made: only what the item does not have stays. Words of its last press that are not in it go under `freeId`. */
export const made = <T extends Held>(held: T, id: string, item: WorkItem, freeId: string): T => {
  const left = (making: Making): readonly Making[] =>
    madeEarlier(item, making.sent) ? [{ ...making, id: freeId, sent: [lastOf(making)] }] : [];
  if (held.course.at === 'idle' || held.course.making.id !== id) {
    if (!held.behind.some((each) => each.id === id)) return held;
    return broughtBack({
      ...held,
      behind: held.behind.flatMap((each) => (each.id === id ? left(each) : [each])),
    });
  }
  const { at, making } = held.course;
  const last = lastOf(making);
  const idle = { ...held, course: NOTHING_SENT.course };
  const [unmade] = left(making);
  if (unmade !== undefined) {
    if (at === 'unknown') return idle;
    return nextTyped(held)
      ? { ...nextWords(idle, last), behind: [...held.behind, unmade] }
      : putBack(idle, last);
  }
  return broughtBack(
    nextWords(at === 'unknown' && held.title === last.title ? { ...idle, title: '' } : idle, last),
  );
};

/** Not made, or not known to be: its words are in the fields again, or wait behind the title typed since. */
export const refused = <T extends Held>(held: T, id: string): T => {
  if (held.course.at !== 'sent' || !isUnder(held, id)) return held;
  const { making } = held.course;
  return nextTyped(held)
    ? {
        ...nextWords(held, lastOf(making)),
        course: NOTHING_SENT.course,
        behind: [...held.behind, making],
      }
    : { ...putBack(held, lastOf(making)), course: { at: 'unknown', making } };
};

/** Whether the item asked for under `id` waits behind another. */
export const waitsBehind = (held: Held, id: string): boolean =>
  held.behind.some((each) => each.id === id);

/** Clear lets go of the words in sight. An item on its way is not among them: its answer is still to come. */
export const cleared = <T extends Held>(held: T): T => ({
  ...held,
  ...bareWords(held.template),
  course: held.course.at === 'sent' ? held.course : NOTHING_SENT.course,
});

/** What a window leaves for the next one as it closes, or `null`. */
export const closed = <T extends Held>(held: T): T | null => {
  const { course } = held;
  const stands = (sent: ItemWords): boolean =>
    held.title.trim() !== '' && (written(held) || held.title === sent.title);
  let left = held;
  if (course.at === 'sent' && !nextTyped(held))
    left = {
      ...putBack(held, lastOf(course.making)),
      course: { at: 'unknown', making: course.making },
    };
  else if (course.at === 'unknown' && !stands(lastOf(course.making)))
    left = { ...held, course: NOTHING_SENT.course };
  left = broughtBack(left);
  return left.course.at === 'idle' && !written(left) ? null : left;
};
