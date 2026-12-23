/**
 * A choice the server refuses because its option was deleted unseen (#2179): no field change is broadcast, so an editor can
 * offer an option another person has since deleted. The server answers it as any invalid value, so the project's fields are
 * read again to know: the person is told in one sentence which option went, a select's editor is opened again over what is
 * left, and a multi-select's other ticks are saved.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  isOptionFieldKind,
  type FieldValueInput,
  type ProjectField,
  type ProjectSnapshot,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { useWorkspace } from '../../shell/workspace';
import { useDescribeWorkFailure } from '../projects-api';
import { projectSnapshotKey, reloadSnapshot } from '../project-store';
import { useWorkToast } from '../parts/work-toast';

const optionIdsSent = (value: FieldValueInput): readonly string[] => {
  if (Array.isArray(value)) return value;
  return typeof value === 'string' ? [value] : [];
};

/** The one sentence that says which of a field's options went. */
export const goneOptionWords = (
  t: Translate,
  gone: readonly [{ readonly name: string }, ...(readonly { readonly name: string }[])],
  field: string,
): string =>
  gone.length === 1
    ? t('projects.fields.editor.gone', { option: gone[0].name, field })
    : t('projects.fields.editor.goneMany', { count: gone.length, field });

/**
 * Whether the person is still where their choice was made: on that cell or button, or nowhere. A late answer opens nothing
 * over what they have gone on to do.
 */
export const stayedAt = (place: Element | null | undefined): boolean => {
  const focused = document.activeElement;
  return focused === null || focused === document.body || place?.contains(focused) === true;
};

/** Whether a refusal of this write may be a deleted option's, and so is this module's to say. */
export const claimsGoneOption = (
  field: ProjectField | undefined,
  value: FieldValueInput,
  failure: unknown,
): boolean =>
  field !== undefined &&
  isOptionFieldKind(field.kind) &&
  optionIdsSent(value).length > 0 &&
  codeOf(failure) === 'VALIDATION_FAILED';

/** What the view does once the fields are read again and an option is found gone. */
export interface GoneOptionRecovery {
  /** Saves a multi-select's ticks that are left; `null` where none are. */
  readonly resend: (value: FieldValueInput) => void;
  /** Opens a select's editor again, over what is left. */
  readonly reopen: () => void;
}

export const useRecoverGoneOption = (
  projectId: string,
  /** The fields as the screen draws them now. */
  fields: readonly ProjectField[],
): ((
  field: ProjectField,
  value: FieldValueInput,
  failure: unknown,
  recovery: GoneOptionRecovery,
) => Promise<void>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  // Done once the screen draws the fields without the gone options, so the save or the editor it makes reads them as they are.
  const [due, setDue] = useState<{ readonly gone: string; readonly run: () => void } | null>(null);
  const drawn = fields.some(
    (field) => 'options' in field && field.options.some((option) => option.id === due?.gone),
  );
  useEffect(() => {
    if (due === null || drawn) return;
    setDue(null);
    due.run();
  }, [due, drawn]);
  return async (field, value, failure, recovery) => {
    await reloadSnapshot(client, workspace.id, projectId);
    const snapshot = client.getQueryData<ProjectSnapshot>(
      projectSnapshotKey(workspace.id, projectId),
    );
    const now = snapshot?.fields?.find((each) => each.id === field.id);
    const held = new Set(
      now !== undefined && 'options' in now ? now.options.map((option) => option.id) : [],
    );
    const sent = optionIdsSent(value);
    const gone =
      now === undefined || !('options' in field)
        ? []
        : field.options.filter((option) => sent.includes(option.id) && !held.has(option.id));
    const [first, ...more] = gone;
    // Refused for something else after all: said as any refusal is.
    if (first === undefined) {
      show({ tone: 'error', message: describe(failure) });
      return;
    }
    show({ message: goneOptionWords(t, [first, ...more], field.name) });
    const left = sent.filter((id) => held.has(id));
    setDue({
      gone: first.id,
      run:
        field.kind === 'multi_select'
          ? (): void => {
              recovery.resend(left.length === 0 ? null : left);
            }
          : recovery.reopen,
    });
  };
};
