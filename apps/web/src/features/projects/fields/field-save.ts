/**
 * Saving a field's edit and saying why the server refused a write of the fields (D-457). The API changes a field and each of its
 * options on its own, so an edit is a run of calls (`editStepsOf`): made one after another, stopped at the first refusal, and
 * answering the field as the last call left it.
 */
import type { ProjectField, ProjectFieldOption } from '@purlay/types';
import { codeOf, type FailureCode } from '../../../data/failure';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import type { EditStep } from './field-rules';

/** The calls an edit makes. */
export type FieldCalls = Pick<
  ProjectsApi,
  | 'updateField'
  | 'createFieldOption'
  | 'updateFieldOption'
  | 'deleteFieldOption'
  | 'reorderFieldOptions'
>;

export interface EditOutcome {
  /** The field as the last call left it. */
  readonly field: ProjectField;
  /**
   * Whether an option was taken away, made or the options reordered: an item's value in a choice is the option's place, and
   * somebody else's change may have moved the places meanwhile, so the project is read again, not patched.
   */
  readonly reread: boolean;
}

const withOptions = (
  field: ProjectField,
  change: (options: ProjectFieldOption[]) => ProjectFieldOption[],
): ProjectField =>
  field.kind === 'select' || field.kind === 'multi_select'
    ? { ...field, options: change(field.options) }
    : field;

/**
 * Runs the steps in order against the field as it stands. A refusal ends the run where it is, with the steps before it made:
 * the caller reads the project again, and a save tried once more is planned against what is left. `reached` is told the field
 * as each step leaves it, so a run that ends half way is known by what it made.
 */
export const runEditSteps = async (
  calls: FieldCalls,
  workspaceId: string,
  projectId: string,
  field: ProjectField,
  steps: readonly EditStep[],
  reached: (field: ProjectField) => void = () => undefined,
): Promise<EditOutcome> => {
  let latest = field;
  let reread = false;
  for (const step of steps) {
    switch (step.step) {
      case 'deleteOption':
        await calls.deleteFieldOption(workspaceId, projectId, field.id, step.optionId);
        latest = withOptions(latest, (options) =>
          options.filter((option) => option.id !== step.optionId),
        );
        reread = true;
        break;
      case 'updateField':
        latest = await calls.updateField(workspaceId, projectId, field.id, step.change);
        break;
      case 'updateOption': {
        const answered = await calls.updateFieldOption(
          workspaceId,
          projectId,
          field.id,
          step.optionId,
          step.change,
        );
        latest = withOptions(latest, (options) =>
          options.map((option) => (option.id === answered.id ? answered : option)),
        );
        break;
      }
      case 'createOption': {
        const answered = await calls.createFieldOption(
          workspaceId,
          projectId,
          field.id,
          step.option,
        );
        latest = withOptions(latest, (options) => [...options, answered]);
        reread = true;
        break;
      }
      case 'reorderOptions':
        latest = await calls.reorderFieldOptions(workspaceId, projectId, field.id, {
          ids: [...step.ids],
        });
        reread = true;
        break;
    }
    reached(latest);
  }
  return { field: latest, reread };
};

/** Why a write of the fields was refused, as far as the screens say it in words of their own. */
export type FieldFailure =
  | 'nameTaken'
  | 'optionTaken'
  | 'limit'
  | 'optionsLimit'
  /** Somebody changed the project's fields meanwhile, or the field is gone: read again, and say so. */
  | 'changed'
  | 'other';

const FAILURE_OF_CODE: ReadonlyMap<FailureCode, FieldFailure> = new Map([
  ['FIELD_NAME_TAKEN', 'nameTaken'],
  ['FIELD_OPTION_NAME_TAKEN', 'optionTaken'],
  ['FIELDS_LIMIT', 'limit'],
  ['FIELD_OPTIONS_LIMIT', 'optionsLimit'],
  ['FIELDS_CHANGED', 'changed'],
  ['FIELD_OPTIONS_CHANGED', 'changed'],
  ['FIELD_NOT_FOUND', 'changed'],
  ['FIELD_OPTION_NOT_FOUND', 'changed'],
]);

export const fieldFailureOf = (error: unknown): FieldFailure =>
  FAILURE_OF_CODE.get(codeOf(error)) ?? 'other';
