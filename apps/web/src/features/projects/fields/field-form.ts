/**
 * What the field dialog holds, whether the field is new or there already, kept while it is not saved (#2483): a new one by its
 * project and kind (`use-begun-draft.ts`), an edit by its field, only what the person changed (`use-begun-form.ts`). Nothing in it
 * is secret, and nothing gives anybody a right.
 */
import { useState } from 'react';
import { messageId, type FieldKind, type ProjectField } from '@purlay/types';
import { laidList } from '../../../data/laid-list';
import { begunDraft, useBegunDraft, type MakingDraft } from '../../../data/use-begun-draft';
import {
  begunForm,
  useBegunForm,
  type BegunSave,
  type ListField,
} from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import type { SaveRefusal } from './field-dialog';
import {
  draftOf,
  emptyDraft,
  type DraftOption,
  type FieldDraft,
  type OriginalOptionIds,
} from './field-rules';

/** What the person may change of a field; its kind is fixed as the dialog opens. */
export type FieldValues = Omit<FieldDraft, 'kind'>;

/** What the dialog asks to be saved. */
export type FieldSaving =
  | {
      readonly mode: 'create';
      readonly draft: FieldDraft;
      /** The make this press asked for, under the draft's own id. */
      readonly making: MakingDraft<FieldValues>;
    }
  | {
      readonly mode: 'edit';
      readonly fieldId: string;
      readonly draft: FieldDraft;
      /** The edit laid on the field as it is read anew. */
      readonly against: (fresh: FieldValues) => BegunSave<FieldValues>;
    };

export interface FieldForm {
  /** What it is made under, or the field's own: a save sent again after a lost answer is the same make. */
  readonly id: string;
  readonly draft: FieldDraft;
  /** The options the field has: one not among them is new, and is dropped if it is never named. */
  readonly original: OriginalOptionIds;
  /** Whether this opening brought words back. */
  readonly back: boolean;
  /** What changed meanwhile under the person's change, as the form calls it. */
  readonly meanwhile: { readonly fields: readonly string[]; readonly lists: readonly string[] };
  readonly change: (patch: Partial<FieldValues>) => void;
  readonly clear: () => void;
  readonly done: () => void;
  /** The refusal, or `null` once it is saved. */
  readonly save: () => Promise<SaveRefusal | null>;
}

type Save = (saving: FieldSaving) => Promise<SaveRefusal | null>;

const NOTHING_NEW = { fields: [], lists: [] };
const NO_OPTIONS: OriginalOptionIds = new Set();

const makeId = (): string => messageId(systemClock.now());

const NEW_FIELD = begunDraft<FieldValues>({
  keeps: ['name', 'number', 'options'],
  choices: ['number'],
  typed: ({ name = '', options = [] }) =>
    [name, ...options.map((option) => option.name)].some((words) => words.trim() !== ''),
  renewed: ({ options, ...rest }) => ({
    ...rest,
    ...(options === undefined
      ? {}
      : { options: options.map((option) => ({ ...option, id: makeId() })) }),
  }),
});

export const useNewField = (
  kind: FieldKind,
  { userId, projectId }: { readonly userId: string; readonly projectId: string },
  save: Save,
): FieldForm => {
  const [empty, setEmpty] = useState(() => emptyDraft(kind, makeId));
  // Made, the draft goes on under another id: until the dialog closes, the field it was asked for is still its own.
  const [asked, setAsked] = useState<string | null>(null);
  const begun = useBegunDraft(NEW_FIELD, { userId, about: `${projectId}.${kind}`, empty });
  return {
    id: asked ?? begun.id,
    draft: { ...begun.draft, kind },
    original: NO_OPTIONS,
    back: begun.back,
    meanwhile: NOTHING_NEW,
    change: begun.change,
    clear: (): void => {
      begun.clear();
      setAsked(null);
      // Options of their own too: the ones cleared may have been made by a save whose answer was lost.
      setEmpty(emptyDraft(kind, makeId));
    },
    done: begun.done,
    save: (): Promise<SaveRefusal | null> => {
      const making = begun.press();
      setAsked(making.id);
      return save({ mode: 'create', draft: { ...making.draft, kind }, making });
    },
  };
};

/** A choice's options changed by two people at once. One somebody else removed stays gone: its values went with it. */
export const OPTION_LIST: ListField<readonly DraftOption[]> = {
  lay: laidList<DraftOption>({
    keyOf: (option) => option.id,
    rowOf: (over, mine, now) => ({
      ...now,
      ...(mine.name === over.name ? {} : { name: mine.name }),
      ...(mine.tone === over.tone ? {} : { tone: mine.tone }),
    }),
    removed: () => null,
  }),
  // An option keeps the id it was given here.
  adopt: (mine) => mine,
};

const EDITED_FIELD = begunForm<FieldValues>(['name', 'number', 'options'], {
  options: OPTION_LIST,
});

/** Each field as the form calls it. */
const LABEL = {
  name: 'projects.fields.dialog.name',
  number: 'projects.fields.number.format',
  options: 'projects.fields.options.title',
} as const satisfies Readonly<Record<keyof FieldValues, string>>;

export const valuesOf = (field: ProjectField): FieldValues => {
  const { name, number, options } = draftOf(field);
  return { name, number, options };
};

export const useEditedField = (saved: ProjectField, userId: string, save: Save): FieldForm => {
  const { t } = useI18n();
  const now = valuesOf(saved);
  const begun = useBegunForm(EDITED_FIELD, { userId, about: saved.id, now });
  const draft = { ...begun.values, kind: saved.kind };
  return {
    id: saved.id,
    draft,
    original: new Set(now.options.map((option) => option.id)),
    back: begun.back,
    meanwhile: {
      fields: begun.meanwhile.filter((name) => name !== 'options').map((name) => t(LABEL[name])),
      lists: begun.meanwhile.filter((name) => name === 'options').map((name) => t(LABEL[name])),
    },
    change: begun.change,
    clear: begun.clear,
    done: begun.done,
    save: (): Promise<SaveRefusal | null> => {
      const against = begun.press();
      return Object.keys(begun.changes).length === 0
        ? Promise.resolve(null)
        : save({ mode: 'edit', fieldId: saved.id, draft, against });
    },
  };
};
