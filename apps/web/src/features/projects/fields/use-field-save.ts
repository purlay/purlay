/**
 * Saving what the field dialog holds (D-457): a new field made, or an edit sent as the calls it takes, with the refusal in words
 * where the server gives one. A field an earlier press had made, whose answer was lost, is said to be that one. The fields are
 * read anew before an edit is sent, so what somebody else changed in the same place is said first and nothing is sent until
 * Save is pressed again (#2483).
 */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
  savedViewName,
  type ProjectField,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { useWorkToast } from '../parts/work-toast';
import { putFieldInSnapshot, putFieldsInSnapshot, reloadSnapshot } from '../project-store';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import type { SaveRefusal } from './field-dialog';
import { valuesOf, type FieldSaving } from './field-form';
import { createRequestOf, editStepsOf, madeOtherwise } from './field-rules';
import { fieldFailureOf, runEditSteps } from './field-save';

type Saving<Mode extends FieldSaving['mode']> = Extract<FieldSaving, { readonly mode: Mode }>;

/** Everything an edit may change: what a save that was taken ends. */
const EDITED = ['name', 'number', 'options'] as const;

export const useFieldSave = (
  projectId: string,
): ((saving: FieldSaving) => Promise<SaveRefusal | null>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const toast = useWorkToast();
  const describe = useDescribeWorkFailure();

  const refusalOf = useCallback(
    (error: unknown, name: string): SaveRefusal => {
      switch (fieldFailureOf(error)) {
        case 'nameTaken':
          return { onName: true, message: t('projects.fields.problem.taken', { name }) };
        case 'optionTaken':
          return { onName: false, message: t('projects.fields.failure.optionTaken') };
        case 'limit':
          return {
            onName: false,
            message: t('projects.fields.failure.limit', { max: FIELDS_PER_PROJECT_MAX }),
          };
        case 'optionsLimit':
          return {
            onName: false,
            message: t('projects.fields.failure.optionsLimit', { max: FIELD_OPTIONS_MAX }),
          };
        case 'changed':
          return { onName: false, message: t('projects.fields.failure.changed') };
        case 'other':
          return {
            onName: false,
            message: `${t('projects.fields.failure.save')} ${describe(error)}`,
          };
      }
    },
    [t, describe],
  );

  const create = useCallback(
    async ({ draft, making }: Saving<'create'>): Promise<void> => {
      const { answer: field, made } = await api.createField(
        workspace.id,
        projectId,
        createRequestOf(making.id, draft, new Set()),
      );
      putFieldInSnapshot(client, workspace.id, projectId, field);
      if (made) {
        making.made();
        toast.show({
          message: t('projects.fields.done.created', { name: field.name }),
          glyph: 'check',
        });
        return;
      }
      const otherwise = madeOtherwise(draft, field);
      making.made({ next: false, as: otherwise });
      toast.show({
        message: t('projects.fields.done.madeEarlier', { name: field.name }),
        detail: t(
          Object.keys(otherwise).length > 0
            ? 'projects.fields.done.madeEarlierKept'
            : 'projects.fields.done.madeEarlierAsFirst',
        ),
        glyph: 'check',
      });
    },
    [api, client, projectId, t, toast, workspace.id],
  );

  const edit = useCallback(
    async ({ fieldId, draft, against }: Saving<'edit'>): Promise<SaveRefusal | null> => {
      const { fields } = await api.projectFields(workspace.id, projectId);
      putFieldsInSnapshot(client, workspace.id, projectId, fields);
      const fresh = fields.find((field) => field.id === fieldId);
      if (fresh === undefined)
        return { onName: false, message: t('projects.fields.failure.changed') };
      const values = valuesOf(fresh);
      const sending = against(values);
      if (sending.unsaid.length > 0)
        return { onName: false, message: t('projects.edit.changedMeanwhile') };
      const wanted = { kind: draft.kind, ...values, ...sending.changes };
      const steps = editStepsOf(fresh, wanted);
      let reached: ProjectField = fresh;
      const outcome = await runEditSteps(api, workspace.id, projectId, fresh, steps, (field) => {
        reached = field;
      }).catch((failure: unknown) => {
        sending.partly(valuesOf(reached));
        throw failure;
      });
      if (outcome.reread) await reloadSnapshot(client, workspace.id, projectId);
      else putFieldInSnapshot(client, workspace.id, projectId, outcome.field);
      // Once the screen has it: ended before, the form would show the field as it was.
      sending.saved(EDITED, valuesOf(outcome.field));
      if (steps.length === 0) return null;
      toast.show({
        message: t('projects.fields.done.saved', { name: savedViewName(wanted.name) }),
        glyph: 'check',
      });
      return null;
    },
    [api, client, projectId, t, toast, workspace.id],
  );

  return useCallback(
    async (saving) => {
      try {
        if (saving.mode === 'edit') return await edit(saving);
        await create(saving);
        return null;
      } catch (failure) {
        // What was done before the refusal is the project's: read it again, so the screen and a save tried again start from it.
        await reloadSnapshot(client, workspace.id, projectId);
        return refusalOf(failure, savedViewName(saving.draft.name));
      }
    },
    [client, create, edit, projectId, refusalOf, workspace.id],
  );
};
