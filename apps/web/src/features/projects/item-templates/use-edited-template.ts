/**
 * A template being changed in the Templates window (D-516). What is written is kept by the shared begun form (D-520): it comes
 * back when the window was closed on it, and only what the person changed is sent, over the template as it was read. Changed by
 * somebody else meanwhile, it is read again and shown before anything of theirs is replaced.
 */
import { useRef, useState } from 'react';
import type { ItemTemplate } from '@purlay/types';
import { useBegunForm, type BegunFields, type BegunSave } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { titleReason } from '../item-change';
import { bodyProblem } from '../work-item-text';
import {
  EDIT_TEMPLATE,
  FIELDS,
  FIELD_LABEL,
  fieldsOf,
  placedOf,
  requestOf,
  retitled,
  type TemplateFields,
} from './template-fields';
import { nameReason } from './template-name';
import type { TemplateChanges } from './use-template-changes';

/** Why it was not saved: about its name, or beside the buttons. */
interface Refusals {
  readonly name?: string;
  readonly whole?: string;
}

/** A save nobody answered, which may have been taken all the same, and what it would have made of the template. */
interface Unanswered {
  readonly sending: BegunSave<TemplateFields>;
  readonly made: TemplateFields;
}

const same = (one: TemplateFields, other: TemplateFields): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export interface EditedTemplate {
  /** The template as it was last read: a save is over this one. */
  readonly over: ItemTemplate;
  /** What is saved, field by field, under the person's changes. */
  readonly saved: TemplateFields;
  readonly begun: BegunFields<TemplateFields>;
  /** What was changed by somebody else under the person's change, as the form calls it: fields theirs replaces, a list it joins. */
  readonly meanwhile: { readonly fields: readonly string[]; readonly lists: readonly string[] };
  /** Which drawing of the fields this is: one that keeps its own words is drawn anew once they were cleared or read again. */
  readonly drawing: string;
  /** Titles written for sub-items the template no longer has. */
  readonly withoutPlace: readonly string[];
  /** Why a title may not be saved, or `null`; a missing one is said once Save was pressed. */
  readonly titleSaid: (title: string) => string | null;
  /** Why its two days may not be saved together, once Save was pressed. */
  readonly daysSaid: string | null;
  readonly nameSaid: string | null;
  /** The server refused the name, so what is said of it may be out of sight. */
  readonly nameRefused: boolean;
  readonly refusal: string | null;
  /** What somebody else changed is shown now: the next press is a save of its own, not the refused one tried again. */
  readonly savesOverTheirs: boolean;
  /** Somebody deleted it: there is nothing left to save it over. */
  readonly gone: boolean;
  /** Save was pressed: whether what is written may be sent. What may not is said by its field from then on. */
  readonly mayBeSaved: () => boolean;
  /** Rejects where it was not saved, its reason said in the form. */
  readonly save: () => Promise<void>;
  /** Whether the person wrote on since they pressed Save: they are not taken away from it. */
  readonly writtenSince: () => boolean;
}

export const useEditedTemplate = (
  opened: ItemTemplate,
  others: readonly { readonly name: string }[],
  changes: TemplateChanges,
  onGone: () => void,
): EditedTemplate => {
  const { t } = useI18n();
  const { user } = useSession();
  const [over, setOver] = useState(opened);
  const saved = fieldsOf(over);
  const begun = useBegunForm(EDIT_TEMPLATE, { userId: user.id, about: opened.id, now: saved });
  const { name, title, description, startAfter, dueAfter } = begun.values;
  const under = placedOf(begun.values.under);
  const [refusals, setRefusals] = useState<Refusals>({});
  const [gone, setGone] = useState(false);
  const [tried, setTried] = useState(false);
  const [savesOverTheirs, setSavesOverTheirs] = useState(false);
  const [drawing, setDrawing] = useState(0);
  const written = useRef(false);
  const unanswered = useRef<readonly Unanswered[]>([]);
  const nameSaid = nameReason(t, name, others);
  const titles = [title, ...under.map((each) => each.title)];
  const daysCross = startAfter !== null && dueAfter !== null && startAfter > dueAfter;
  const drawAnew = (): void => {
    setDrawing((was) => was + 1);
  };

  const refuse = (said: Refusals): Error => {
    setRefusals(said);
    return new Error(said.name ?? said.whole);
  };

  const send = async (base: ItemTemplate): Promise<void> => {
    const sending = begun.press()(fieldsOf(base));
    const request = requestOf(base, sending.changes);
    if (Object.keys(request).length === 0) {
      begun.clear();
      return;
    }
    const answer = await changes.update(base, request);
    switch (answer.kind) {
      case 'saved':
        unanswered.current = [];
        setOver(answer.template);
        sending.saved(FIELDS, fieldsOf(answer.template));
        return;
      case 'nameTaken':
        throw refuse({ name: t('projects.itemTemplates.nameTaken') });
      case 'changed': {
        const { now } = answer;
        if (now === null) throw refuse({ whole: t('projects.itemTemplates.changedByAnother') });
        setOver(now);
        const own = unanswered.current.find(({ made }) => same(made, fieldsOf(now)));
        if (own !== undefined) {
          // Their own save, whose answer was lost: no news to them (D-520). What was written since goes over it.
          unanswered.current = [];
          own.sending.saved(FIELDS, fieldsOf(now));
          await send(now);
          return;
        }
        drawAnew();
        setSavesOverTheirs(true);
        throw refuse({ whole: t('projects.itemTemplates.changedKept') });
      }
      case 'gone':
        // Nothing to come back to: its words are not kept for another opening.
        begun.done();
        setGone(true);
        onGone();
        throw refuse({ whole: t('projects.itemTemplates.deletedMeanwhile') });
      case 'failed':
        unanswered.current = [
          ...unanswered.current,
          { sending, made: fieldsOf({ ...base, ...request }) },
        ];
        throw refuse({ whole: answer.words });
    }
  };

  return {
    over,
    saved,
    begun: {
      ...begun,
      change: (patch): void => {
        written.current = true;
        setRefusals({});
        begun.change(patch);
      },
      clear: (): void => {
        setRefusals({});
        drawAnew();
        begun.clear();
      },
    },
    meanwhile: {
      fields: begun.meanwhile
        .filter((field) => field !== 'under')
        .map((field) => t(FIELD_LABEL[field])),
      lists:
        begun.meanwhile.includes('under') && retitled(saved.under, under).length > 0
          ? [t(FIELD_LABEL.under)]
          : [],
    },
    drawing: String(drawing),
    withoutPlace: begun.values.under
      .filter(({ homeless }) => homeless === true)
      .map((each) => each.title),
    titleSaid: (typed) => titleReason(t, typed, tried),
    daysSaid: tried && daysCross ? t('projects.panel.startAfterDue') : null,
    nameSaid: refusals.name ?? nameSaid,
    nameRefused: refusals.name !== undefined,
    refusal: refusals.whole ?? null,
    savesOverTheirs,
    gone,
    mayBeSaved: (): boolean => {
      setTried(true);
      return (
        nameSaid === null &&
        !daysCross &&
        titles.every((typed) => titleReason(t, typed, true) === null) &&
        bodyProblem(description.text) === null
      );
    },
    save: async (): Promise<void> => {
      setRefusals({});
      setSavesOverTheirs(false);
      written.current = false;
      await send(over);
    },
    writtenSince: () => written.current,
  };
};
