/** The item panel's description (`item-panel.tsx`): saved by its button and when the person leaves it. */
import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { useWorkspace } from '../shell/workspace';
import { WorkButton } from './parts/work-button';
import { patchSnapshot, snapshotItemOf } from './project-store';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { bodyProblem, characters } from './work-item-text';

/** How many times a save goes again against a write that did not touch what it saves, before it says it failed. */
const STALE_RETRIES = 3;

/** How long the toast saying somebody else's change stays: long enough to read it and reach Use mine. */
export const CONFLICT_TOAST_MS = 7000;

/**
 * Descriptions a person wrote that could not be saved as they left them (too long, or refused by the network), by item: the
 * panel opens with the text again rather than the saved one, until it is saved (G0c UX-H1). Held for the page's life only.
 */
const unsavedDescriptions = new Map<
  string,
  {
    readonly text: string;
    /** The item's time of change, and its description, as the text was written against them. */
    readonly against: string;
    readonly base: string;
  }
>();

/**
 * The description, as text: saved by its button, not on every key, against the item as it was read, and saved as well when
 * the person leaves it, by moving the focus away, closing the panel or opening another item (G0c UX-H1): every other field
 * of the panel is saved as it is changed, and a description left unsaved was silently lost. Somebody else's write since
 * refuses the save (nothing is lost): their description is shown, the toast says who changed it, and Use mine saves the
 * person's text again.
 */
export const Description = ({
  item,
  people,
  readOnly,
}: {
  readonly item: WorkItem;
  readonly people: readonly User[];
  readonly readOnly: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const id = useId();
  // A text kept from an earlier opening is saved against the item as it was then: a change of the description by somebody
  // else since is refused, shown and offered as Use mine, never written over unseen.
  const [kept] = useState(() => unsavedDescriptions.get(item.id));
  const against = kept?.against ?? item.updatedAt;
  const base = kept?.base ?? item.body;
  const [body, setBody] = useState(() => kept?.text ?? item.body);
  const [busy, setBusy] = useState(false);
  const tooLong = bodyProblem(body) === 'tooLong';
  // The last text a save was asked for: leaving does not send it again, nor a text the server already answered for (after a
  // conflict, theirs is shown and Use mine is the person's choice, never an automatic write over it).
  const asked = useRef<string | null>(null);
  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] });
  // A save on its way, read at once: a press of Save right after the blur that saved is not a second write.
  const saving = useRef(false);
  const save = async (text: string, against: string): Promise<void> => {
    if (saving.current) return;
    saving.current = true;
    asked.current = text;
    setBusy(true);
    try {
      let expected = against;
      // A write between that left the description alone (the person's own change of a field, or another's) is no
      // conflict for it: the save goes again against the item as it is, a few times at most.
      for (let attempt = 0; attempt < STALE_RETRIES; attempt += 1) {
        try {
          const answer = await api.updateWorkItem(workspace.id, item.id, {
            body: text,
            expectedUpdatedAt: expected,
          });
          unsavedDescriptions.delete(item.id);
          // The row's time follows, so the panel's next change is not taken for somebody else's.
          const answered = snapshotItemOf(answer);
          if (answered !== null && answer.projectId !== null)
            patchSnapshot(client, workspace.id, answer.projectId, answered);
          await reread();
          return;
        } catch (failure) {
          if (!isApiError(failure) || failure.code !== 'WORK_ITEM_CHANGED') {
            // Kept for the panel's next opening, which may be after it closed.
            unsavedDescriptions.set(item.id, { text, against: expected, base });
            show({
              message: `${t('projects.items.updateFailed')} ${describe(failure)}`,
              ...requestDetail(t, failure),
            });
            return;
          }
          const current = await api.workItem(workspace.id, item.id).catch(() => null);
          if (current === null) {
            show({
              message: `${t('projects.items.updateFailed')} ${describe(failure)}`,
              ...requestDetail(t, failure),
            });
            await reread();
            return;
          }
          if (current.body === base) {
            expected = current.updatedAt;
            continue;
          }
          // Somebody else changed the description itself: theirs is shown, and Use mine saves the person's text again. A text
          // kept from an earlier opening goes: Use mine holds it now, and theirs is what the next opening shows.
          unsavedDescriptions.delete(item.id);
          await reread();
          const by = people.find((person) => person.id === current.updatedBy);
          const name = by?.displayName ?? t('projects.comments.former');
          show({
            message: t('projects.panel.conflict', {
              name,
              fields: t('projects.work.field.description'),
            }),
            ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
            durationMs: CONFLICT_TOAST_MS,
            actionLabel: t('projects.panel.useMine'),
            onAction: (): void => {
              void save(text, current.updatedAt);
            },
          });
          return;
        }
      }
      show({ message: t('projects.items.updateFailed') });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  /** The text as the person left it: saved when it changed and may be, kept for the next opening when it may not. */
  const leave = (): void => {
    if (readOnly || body === item.body || body === asked.current) return;
    if (tooLong) {
      unsavedDescriptions.set(item.id, { text: body, against, base });
      return;
    }
    void save(body, against);
  };
  // Leaving by closing the panel or opening another item unmounts the field without a blur: the latest text is left then.
  const leaveLatest = useRef(leave);
  leaveLatest.current = leave;
  useEffect(
    () => (): void => {
      leaveLatest.current();
    },
    [],
  );
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="mb-2-5 flex items-center gap-2">
        <h3 id={id} className="m-0 text-row font-semibold text-ink">
          {t('projects.panel.description')}
        </h3>
      </div>
      {readOnly ? (
        <p
          aria-labelledby={id}
          className={cn(
            'm-0 text-prose break-words whitespace-pre-wrap',
            item.body === '' ? 'text-ink-tertiary' : 'text-ink-secondary',
          )}
        >
          {item.body === '' ? '—' : item.body}
        </p>
      ) : (
        <textarea
          aria-labelledby={id}
          value={body}
          placeholder={t('projects.panel.description.placeholder')}
          aria-invalid={tooLong ? true : undefined}
          aria-describedby={tooLong ? `${id}-hint` : undefined}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          onBlur={leave}
          className={cn(
            '-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 text-prose text-ink-secondary outline-none placeholder:text-ink-tertiary transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus',
            tooLong && 'shadow-title-focus',
          )}
        />
      )}
      {tooLong && (
        <p id={`${id}-hint`} role="alert" className="mt-1-5 text-meta text-pill-red-ink">
          {t('projects.items.body.tooLong', { max: WORK_ITEM_BODY_MAX, count: characters(body) })}
        </p>
      )}
      {!readOnly && body !== item.body && (
        <div className="mt-2 flex justify-end">
          <WorkButton
            tier="primary"
            height="small"
            disabled={tooLong || busy}
            aria-busy={busy || undefined}
            // A press keeps the focus in the text, so the press is the one save, not a blur's save and then the press's.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              void save(body, against);
            }}
          >
            {t('projects.panel.description.save')}
          </WorkButton>
        </div>
      )}
    </section>
  );
};
