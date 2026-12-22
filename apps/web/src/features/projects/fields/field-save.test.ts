import { describe, expect, test } from 'bun:test';
import type { ProjectField } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { currenciesFound, numberAsShown } from './field-currency';
import type { EditStep } from './field-rules';
import { fieldFailureOf, runEditSteps, type FieldCalls } from './field-save';

const FIELD: ProjectField = {
  id: 'f1',
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: 'o1', name: 'Teklif', tone: 'blue' },
    { id: 'o2', name: 'Sözleşme', tone: 'green' },
  ],
};

/** The calls of an API that answers as the server does, writing what it was asked to a list. */
const recording = (
  log: string[],
  refuse?: { readonly on: string; readonly with: ApiError },
): FieldCalls => {
  const call = <T>(name: string, answer: T): Promise<T> => {
    log.push(name);
    return refuse?.on === name ? Promise.reject(refuse.with) : Promise.resolve(answer);
  };
  return {
    updateField: (_w, _p, _f, change) =>
      call('updateField', { ...FIELD, name: change.name ?? FIELD.name }),
    createFieldOption: (_w, _p, _f, input) =>
      call('createOption', { id: input.id, name: input.name, tone: input.tone ?? 'neutral' }),
    updateFieldOption: (_w, _p, _f, optionId, change) =>
      call('updateOption', { id: optionId, name: change.name ?? 'x', tone: change.tone ?? 'blue' }),
    deleteFieldOption: () => call('deleteOption', undefined),
    reorderFieldOptions: () => call('reorder', FIELD),
  };
};

const STEPS: readonly EditStep[] = [
  { step: 'deleteOption', optionId: 'o2' },
  { step: 'updateField', change: { name: 'Safha' } },
  { step: 'createOption', option: { id: 'o3', name: 'Teslim', tone: 'amber' } },
  { step: 'reorderOptions', ids: ['o3', 'o1'] },
];

describe('an edit as a run of calls', () => {
  test('makes them in order and answers the field as the last call left it', async () => {
    const log: string[] = [];
    const outcome = await runEditSteps(recording(log), 'w', 'p', FIELD, STEPS.slice(0, 3));
    expect(log).toEqual(['deleteOption', 'updateField', 'createOption']);
    expect(outcome.field.name).toBe('Safha');
    // The field the rename answered holds both options, then the new one is put last.
    expect('options' in outcome.field ? outcome.field.options.map((each) => each.id) : []).toEqual([
      'o1',
      'o2',
      'o3',
    ]);
  });

  test('an option removed or the options reordered say the project is to be read again; a rename alone does not', async () => {
    const rereadAfter = async (step: EditStep): Promise<boolean> =>
      (await runEditSteps(recording([]), 'w', 'p', FIELD, [step])).reread;
    expect(await rereadAfter(STEPS[1]!)).toBe(false);
    expect(await rereadAfter(STEPS[0]!)).toBe(true);
    expect(await rereadAfter(STEPS[3]!)).toBe(true);
    // An option made is read again too: the project may have moved the places meanwhile.
    expect(await rereadAfter(STEPS[2]!)).toBe(true);
  });

  test('stops at the first refusal and says it as it was, the calls after it never made', async () => {
    const log: string[] = [];
    const refusal = new ApiError(409, 'FIELD_NAME_TAKEN', 'Taken.');
    const calls = recording(log, { on: 'updateField', with: refusal });
    const failure = await runEditSteps(calls, 'w', 'p', FIELD, STEPS).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBe(refusal);
    expect(log).toEqual(['deleteOption', 'updateField']);
  });
});

describe('why a write of the fields was refused', () => {
  const code = (
    value: ConstructorParameters<typeof ApiError>[1],
  ): ReturnType<typeof fieldFailureOf> => fieldFailureOf(new ApiError(409, value, 'Refused.'));

  test('names and limits have their own words, a change under the screen is read again, the rest is told as anywhere', () => {
    expect(code('FIELD_NAME_TAKEN')).toBe('nameTaken');
    expect(code('FIELD_OPTION_NAME_TAKEN')).toBe('optionTaken');
    expect(code('FIELDS_LIMIT')).toBe('limit');
    expect(code('FIELD_OPTIONS_LIMIT')).toBe('optionsLimit');
    for (const changed of [
      'FIELDS_CHANGED',
      'FIELD_OPTIONS_CHANGED',
      'FIELD_NOT_FOUND',
      'FIELD_OPTION_NOT_FOUND',
    ] as const)
      expect(code(changed)).toBe('changed');
    expect(code('FORBIDDEN')).toBe('other');
    expect(fieldFailureOf(new Error('offline'))).toBe('other');
  });
});

describe('the currencies a number field is offered', () => {
  const codes = ['EUR', 'GBP', 'JPY', 'TRY', 'USD'];

  test('a search finds a code by its start and a name by its words, whatever the letter case', () => {
    expect(currenciesFound('tr', codes, 'en')).toEqual(['TRY']);
    expect(currenciesFound('yen', codes, 'en')).toEqual(['JPY']);
    expect(currenciesFound('LİRA', codes, 'tr')).toEqual(['TRY']);
    expect(currenciesFound('zzz', codes, 'en')).toEqual([]);
  });

  test('a sample reads as the field will show it, in the person’s language', () => {
    expect(numberAsShown(45, { style: 'percent', decimals: 0 }, 'en')).toBe('45%');
    expect(numberAsShown(1250.5, { style: 'plain', decimals: 1 }, 'tr')).toBe('1.250,5');
    expect(numberAsShown(1000, { style: 'currency', currency: 'EUR', decimals: 2 }, 'en')).toBe(
      '€1,000.00',
    );
  });
});
