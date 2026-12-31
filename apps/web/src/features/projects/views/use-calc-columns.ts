/** The drawn columns' calculations (`calc-columns.ts`), one list while nothing it is made from changes. */
import { useMemo } from 'react';
import type { ProjectLabel, SavedCalcs } from '@purlay/types';
import type { FieldColumns } from '../fields/field-cell';
import { calcColumnsOf, type CalcColumnModel } from './calc-columns';

const NONE: readonly CalcColumnModel[] = [];

export const useCalcColumns = (
  drawn: readonly string[] | null,
  fields: FieldColumns,
  labels: readonly ProjectLabel[],
  calcs: SavedCalcs | undefined,
): readonly CalcColumnModel[] =>
  useMemo(
    () => (drawn === null ? NONE : calcColumnsOf(drawn, { fields, labels }, calcs)),
    [drawn, fields, labels, calcs],
  );
