/** The item panel's description (`item-panel.tsx`), written formatted (D-384): saved by its button and when the person leaves it. */
import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { MarkdownText } from './markdown-text';
import { DescriptionEditor, type DescriptionText } from './description-editor';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { useWorkspace } from '../shell/workspace';
import { WorkButton } from './parts/work-button';
import { answeredRowOf, patchSnapshot, projectSnapshotKey } from './project-store';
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
    readonly written: DescriptionText;
    /** The item's time of change, and its description, as the text was written against them. */
    readonly against: string;
    readonly base: string;
  }
>();

/** How long the toast saying a description over the limit was not saved stays: long enough to copy it. */
const TOO_LONG_TOAST_MS = 12_000;

/** One description is another when both its words and its format are: a list made a paragraph is a change to save. */
const sameDescription = (one: DescriptionText, other: DescriptionText): boolean =>
  one.text === other.text && one.format === other.format;

/**
 * The description: saved by its button, not on every key, against the item as it was read, and saved as well when the person
 * leaves it, by moving the focus away, closing the panel or opening another item (G0c UX-H1). Somebody else's write since
 * refuses the save (nothing is lost): their description is shown, the toast says who changed it, and Use mine saves the
 * person's text again.
 *
 * - **Nothing typed is lost to a save on its way** (audit F3): a save asked for while one is out is held, and sent, the latest
 *   text, against the item as the first left it, once the first has its answer, whether or not the panel is still open. The
 *   field stays the person's until the item read back holds what they wrote; their own save is never taken for somebody else's.
 * - **A description over the limit is never dropped unsaid** (audit F4): leaving it says it was not saved, offers to copy it,
 *   and keeps it for the item's next opening.
 */
export const Description = ({
  item,
  people,
  readOnly,
  onEscape,
}: {
  readonly item: WorkItem;
  readonly people: readonly User[];
  readonly readOnly: boolean;
  /** Escape in the text closes the panel, as Escape anywhere in it does; what was written is saved as it closes. */
  readonly onEscape: () => void;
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
  const [draft, setDraft] = useState<DescriptionText | null>(kept?.written ?? null);
  const [busy, setBusy] = useState(false);
  // What the draft was written against: the item's time of change and its description when the person began, and after
  // each of their own saves, the time that save gave the item.
  const against = useRef(kept?.against ?? item.updatedAt);
  const base = useRef(kept?.base ?? item.body);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const tooLong = draft !== null && bodyProblem(draft.text) === 'tooLong';

  // A draft begins against the item as it is then.
  const change = (written: DescriptionText | null): void => {
    if (written !== null && latestDraft.current === null) {
      against.current = item.updatedAt;
      base.current = item.body;
    }
    setDraft(written);
  };

  // The item read back holds what the person wrote (their save landed): the field is the item's again.
  useEffect(() => {
    const written = latestDraft.current;
    if (written !== null && written.text === item.body && written.format === item.bodyFormat)
      setDraft(null);
  }, [item.body, item.bodyFormat]);

  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] });
  // A save on its way, read at once; and the latest text asked for meanwhile, sent when it has its answer.
  const saving = useRef(false);
  const held = useRef<DescriptionText | null>(null);
  const sent = useRef<DescriptionText | null>(null);
  const save = async (written: DescriptionText): Promise<void> => {
    if (saving.current) {
      held.current = written;
      return;
    }
    saving.current = true;
    sent.current = written;
    setBusy(true);
    try {
      let expected = against.current;
      // A write between that left the description alone (the person's own change of a field, or another's) is no
      // conflict for it: the save goes again against the item as it is, a few times at most.
      for (let attempt = 0; attempt < STALE_RETRIES; attempt += 1) {
        try {
          const answer = await api.updateWorkItem(workspace.id, item.id, {
            body: written.text,
            bodyFormat: written.format,
            expectedUpdatedAt: expected,
          });
          unsavedDescriptions.delete(item.id);
          // What the next save is against: the item as this one left it, the person's own write.
          against.current = answer.updatedAt;
          base.current = written.text;
          // The row's time follows, so the panel's next change is not taken for somebody else's.
          if (answer.projectId !== null) {
            const { row, unknownRefs } = answeredRowOf(
              client,
              workspace.id,
              answer.projectId,
              answer,
            );
            if (row !== null) patchSnapshot(client, workspace.id, answer.projectId, row);
            // A label, a field or an option made since the snapshot was read is learnt by reading it again.
            if (unknownRefs)
              void client.invalidateQueries({
                queryKey: projectSnapshotKey(workspace.id, answer.projectId),
              });
          }
          await reread();
          return;
        } catch (failure) {
          if (!isApiError(failure) || failure.code !== 'WORK_ITEM_CHANGED') {
            // Kept for the panel's next opening, which may be after it closed.
            unsavedDescriptions.set(item.id, { written, against: expected, base: base.current });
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
          if (current.body === base.current) {
            expected = current.updatedAt;
            continue;
          }
          // Somebody else changed the description itself: theirs is shown, and Use mine saves the person's text again. A text
          // kept from an earlier opening goes: Use mine holds it now, and theirs is what the next opening shows.
          unsavedDescriptions.delete(item.id);
          held.current = null;
          // Not saved: the same words typed again over theirs are a change to send, not one already sent.
          sent.current = null;
          setDraft(null);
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
              against.current = current.updatedAt;
              base.current = current.body;
              void save(written);
            },
          });
          return;
        }
      }
      show({ message: t('projects.items.updateFailed') });
    } finally {
      saving.current = false;
      setBusy(false);
      // What was asked for while this save was out goes now, against the item as this one left it.
      const next = held.current;
      held.current = null;
      if (next !== null && !sameDescription(next, written)) void save(next);
    }
  };

  /** The text as the person left it: saved when it changed, kept and said when it may not be. */
  const leave = (): void => {
    const written = latestDraft.current;
    if (readOnly || written === null) return;
    if (sent.current !== null && sameDescription(written, sent.current) && !saving.current) return;
    if (bodyProblem(written.text) === 'tooLong') {
      unsavedDescriptions.set(item.id, { written, against: against.current, base: base.current });
      show({
        tone: 'error',
        message: t('projects.panel.description.tooLongKept', {
          max: WORK_ITEM_BODY_MAX,
          count: characters(written.text),
        }),
        durationMs: TOO_LONG_TOAST_MS,
        actionLabel: t('projects.panel.description.copy'),
        onAction: (): void => {
          void navigator.clipboard.writeText(written.text).catch(() => undefined);
        },
      });
      return;
    }
    void save(written);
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
  const heading = (
    <h3 id={id} className="m-0 text-row font-semibold text-ink">
      {t('projects.panel.description')}
    </h3>
  );
  return (
    <section aria-labelledby={id} className="mt-8">
      {readOnly ? (
        <>
          <div className="mb-3 flex min-h-control items-center gap-2">{heading}</div>
          {item.body === '' ? (
            <p aria-labelledby={id} className="m-0 text-prose text-ink-tertiary">
              —
            </p>
          ) : item.bodyFormat === 'markdown' ? (
            // Drawn by the one renderer every written text goes through: no markup from the text, a link only to http,
            // https or mailto (D-101).
            <div data-description-body="" className="text-prose text-ink-secondary">
              <MarkdownText text={item.body} />
            </div>
          ) : (
            // Written plain, before the editor: drawn as typed, every mark a character, every line break kept.
            <p
              data-description-body=""
              className="m-0 text-prose break-words whitespace-pre-wrap text-ink-secondary"
            >
              {item.body}
            </p>
          )}
        </>
      ) : (
        <DescriptionEditor
          heading={heading}
          source={{ text: item.body, format: item.bodyFormat }}
          draft={draft}
          maxLength={WORK_ITEM_BODY_MAX}
          label={t('projects.panel.description')}
          placeholder={t('projects.panel.description.placeholder')}
          invalid={tooLong}
          describedBy={tooLong ? `${id}-hint` : undefined}
          onChange={change}
          onLeave={leave}
          onEscape={onEscape}
        />
      )}
      {tooLong && (
        <p id={`${id}-hint`} role="alert" className="mt-2 text-meta text-pill-red-ink">
          {t('projects.items.body.tooLong', {
            max: WORK_ITEM_BODY_MAX,
            count: characters(draft.text),
          })}
        </p>
      )}
      {!readOnly && draft !== null && (
        <div className="mt-2 flex justify-end">
          <WorkButton
            tier="primary"
            height="control"
            disabled={tooLong}
            aria-busy={busy || undefined}
            // A press keeps the focus in the text, so the press is the one save, not a blur's save and then the press's.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              void save(draft);
            }}
          >
            {t('projects.panel.description.save')}
          </WorkButton>
        </div>
      )}
    </section>
  );
};
