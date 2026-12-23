/**
 * What an open editor offers once another person deletes an option of its field (#2179): the field as it is now, the value's
 * places read in it, and one sentence that says what went. A field with no option gone is offered as the editor opened it, so
 * nothing else that changes meanwhile redraws it.
 */
import { createContext, use, useEffect, useRef, useState } from 'react';
import type { ProjectField, SnapshotFieldValue } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { goneOptionWords } from './gone-option';

/** The project's fields as they are now, for an editor drawn once as it opened (the List's, D-457). */
export const LiveFields = createContext<readonly ProjectField[] | null>(null);

type Option = Extract<ProjectField, { readonly options: unknown }>['options'][number];

const optionsIn = (field: ProjectField): readonly Option[] =>
  'options' in field ? field.options : [];

/** A value's places among `was`, as places among `now`; an option that is gone is left out. */
const movedTo = (
  was: readonly Option[],
  now: readonly Option[],
  value: SnapshotFieldValue | undefined,
): SnapshotFieldValue | undefined => {
  const at = (place: number): number => now.findIndex((each) => each.id === was[place]?.id);
  if (typeof value === 'number') return at(value) < 0 ? undefined : at(value);
  return Array.isArray(value) ? value.map(at).filter((place) => place >= 0) : value;
};

export const useOfferedField = (
  field: ProjectField,
  value: SnapshotFieldValue | undefined,
): {
  /** The field as the editor opened, which decides its shape. */
  readonly opened: ProjectField;
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue | undefined;
} => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const [opened] = useState(field);
  const now = use(LiveFields)?.find((each) => each.id === field.id) ?? field;
  const left = new Set(optionsIn(now).map((option) => option.id));
  const gone = optionsIn(opened).filter((option) => !left.has(option.id));
  const said = useRef(new Set<string>());
  useEffect(() => {
    const fresh = gone.filter((option) => !said.current.has(option.id));
    const [first, ...more] = fresh;
    if (first === undefined) return;
    for (const option of fresh) said.current.add(option.id);
    show({ message: goneOptionWords(t, [first, ...more], now.name) });
  });
  if (gone.length === 0 || now === field) return { opened, field, value };
  return { opened, field: now, value: movedTo(optionsIn(field), optionsIn(now), value) };
};
