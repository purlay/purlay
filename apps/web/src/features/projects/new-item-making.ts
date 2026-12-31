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
 * person lets those words go: emptied and closed, or cleared. Another project or another template lets nothing go: the next press
 * asks first what became of it. What was refused while the next title was being written waits `behind` it, and comes back with
 * all that was chosen for it once that one is made.
 */
import type { ItemTemplate, WorkItem } from '@purlay/types';
import { bareWords, type ItemWindowFields, type ItemWords } from './item-templates/template-fill';

/** What a press sent of the item itself, as the window showed it. */
export interface SentItem extends ItemWindowFields {
  readonly projectId: string | null;
  readonly parentId: string | null;
}

/** Where its work goes in a project: the current stage until the person chooses a parent, or the top (`null`). */
export type Placing = 'current-stage' | { readonly parentId: string | null };

/** All a person writes and chooses in the window; `null` in a type or a status is the project's default. */
export interface Shown extends ItemWindowFields {
  readonly projectId: string;
  readonly place: Placing;
  readonly template: ItemTemplate | null;
}

/** One item asked for: the id it is under, what each press said of it, and the window as it stood at the last. */
export interface Making {
  readonly id: string;
  /** The first press first; there is always one. */
  readonly sent: readonly [SentItem, ...SentItem[]];
  readonly shown: Shown;
}

type Course =
  | { readonly at: 'idle' }
  | { readonly at: 'sent'; readonly making: Making }
  /** `returned`: it waited behind another, and that one is made. */
  | { readonly at: 'unknown'; readonly making: Making; readonly returned?: true };

/** What stands in a window, open or closed, and what became of what was sent. */
export interface Held extends Shown {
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

/** Whether the person has written anything themselves: a title or a description that is not the template's. */
export const written = (shown: Shown): boolean => {
  const bare = bareWords(shown.template);
  return (
    (shown.title.trim() !== '' && shown.title !== bare.title) ||
    (shown.body.trim() !== '' && shown.body !== bare.body)
  );
};

/** What was pressed, whatever id it is under by now. */
export type AsPressed = Pick<Making, 'sent' | 'shown'>;

const lastOf = ({ sent }: AsPressed): SentItem => sent.at(-1) ?? sent[0];

const said = (
  item: Pick<SentItem, (typeof FIELDS)[number]>,
  field: (typeof FIELDS)[number],
): unknown => (field === 'body' ? item.body.trim() : item[field]);

/** What was changed between an earlier press, which made the item, and the last, and so is not in it. */
export type NotInIt = 'words' | 'choices';

/**
 * Whether `item` is what an earlier press made, by what of the last is not in it; `null` where all of it is. The person's
 * words are a draft of another item; a choice alone is not, nor another template: those are made on the item, which is opened.
 */
export const madeEarlier = (item: WorkItem, making: AsPressed): NotInIt | null => {
  const last = lastOf(making);
  const missing = FIELDS.filter(
    (field) =>
      said(item, field) !== said(last, field) &&
      making.sent.some((earlier) => said(earlier, field) !== said(last, field)),
  );
  if (missing.length === 0) return null;
  return (missing.includes('title') || missing.includes('body')) && written(making.shown)
    ? 'words'
    : 'choices';
};

/** Whether a title was typed since Create took the one before it out of the field. */
const nextTyped = (held: Held): boolean =>
  held.title !== '' && held.title !== bareWords(held.template).title;

/** What was sent in the fields again, with all that was chosen for it; a description written since stays. */
const putBack = (held: Held, { shown }: Making): Held => ({
  ...held,
  ...shown,
  body: held.body === bareWords(held.template).body ? shown.body : held.body,
  bodyFormat: held.body === bareWords(held.template).body ? shown.bodyFormat : held.bodyFormat,
});

/** The next one's words: the description of the item sent goes with it. */
const nextWords = (held: Held, sent: ItemWords): Held => {
  const bare = bareWords(held.template);
  return {
    ...held,
    title: held.title === '' ? bare.title : held.title,
    body: held.body === sent.body ? bare.body : held.body,
    bodyFormat: held.body === sent.body ? bare.bodyFormat : held.bodyFormat,
  };
};

/** With nothing written, what waited behind it is what the window is on. */
const broughtBack = (held: Held): Held => {
  const [first, ...behind] = held.behind;
  if (first === undefined || held.course.at !== 'idle' || written(held)) return held;
  return { ...first.shown, course: { at: 'unknown', making: first, returned: true }, behind };
};

const makingsOf = ({ course, behind }: Held): readonly Making[] =>
  course.at === 'idle' ? behind : [course.making, ...behind];

const isUnder = (held: Held, id: string): boolean =>
  held.course.at !== 'idle' && held.course.making.id === id;

/** The title of the one in sight, where it was refused and waited behind another; `null` for any other. */
export const returnedTitle = ({ course }: Held): string | null =>
  course.at === 'unknown' && course.returned === true ? course.making.shown.title : null;

/** Create: the title out of its field, sent under `freeId` unless the words are those of an item asked for before. */
export const pressed = (
  held: Held,
  sent: SentItem,
  freeId: string,
): { readonly held: Held; readonly making: Making } => {
  const { course, behind, ...fields } = held;
  const shown: Shown = { ...fields, title: sent.title };
  const making: Making =
    course.at === 'unknown'
      ? { ...course.making, sent: [...course.making.sent, sent], shown }
      : { id: freeId, sent: [sent], shown };
  return {
    making,
    held: {
      ...held,
      title: '',
      course: { at: 'sent', making },
      // Its own answer is still to come.
      behind: course.at === 'sent' ? [...behind, course.making] : behind,
    },
  };
};

/** The id is taken for good, by one in the trash: the item goes on under `freeId`. */
export const renamed = (held: Held, id: string, freeId: string): Held => {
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
export const made = (held: Held, id: string, item: WorkItem, freeId: string): Held => {
  const left = (making: Making): readonly Making[] =>
    madeEarlier(item, making) === 'words'
      ? [{ ...making, id: freeId, sent: [lastOf(making)] }]
      : [];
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
      : putBack(idle, making);
  }
  return broughtBack(
    nextWords(at === 'unknown' && held.title === last.title ? { ...idle, title: '' } : idle, last),
  );
};

/** Not made, or not known to be: its words are in the fields again, or wait behind the title typed since. */
export const refused = (held: Held, id: string): Held => {
  if (held.course.at !== 'sent' || !isUnder(held, id)) return held;
  const { making } = held.course;
  return nextTyped(held)
    ? {
        ...nextWords(held, lastOf(making)),
        course: NOTHING_SENT.course,
        behind: [...held.behind, making],
      }
    : { ...putBack(held, making), course: { at: 'unknown', making } };
};

/** Whether the item asked for under `id` waits behind another. */
export const waitsBehind = (held: Held, id: string): boolean =>
  held.behind.some((each) => each.id === id);

/** Clear lets go of the words in sight. An item on its way is not among them: its answer is still to come. */
export const cleared = (held: Held): Held => ({
  ...held,
  ...bareWords(held.template),
  course: held.course.at === 'sent' ? held.course : NOTHING_SENT.course,
});

/** What a window leaves for the next one as it closes, or `null`. */
export const closed = (held: Held): Held | null => {
  const { course } = held;
  const stands = (sent: ItemWords): boolean =>
    held.title.trim() !== '' && (written(held) || held.title === sent.title);
  let left = held;
  if (course.at === 'sent' && !nextTyped(held))
    left = {
      ...putBack(held, course.making),
      course: { at: 'unknown', making: course.making },
    };
  else if (course.at === 'unknown' && !stands(lastOf(course.making)))
    left = { ...held, course: NOTHING_SENT.course };
  left = broughtBack(left);
  return left.course.at === 'idle' && !written(left) ? null : left;
};
