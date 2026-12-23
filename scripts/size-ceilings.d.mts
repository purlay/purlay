import type { Rule } from 'eslint';

export type Measure = 'lines' | 'functions' | 'complexity' | 'depth';

/** A file's sizes over the limits, or their ceilings, largest first; a measure with none is left out. */
export type Sizes = Readonly<Partial<Record<Measure, readonly number[]>>>;

export interface SizeList {
  readonly limits: Readonly<Record<Measure, number>>;
  /** Files whose length is not limited, each with the reason and the issue that ends it. */
  readonly exemptFromLines: Readonly<Record<string, string>>;
  readonly ceilings: Readonly<Record<string, Sizes>>;
}

export interface Site {
  readonly value: number;
  readonly what: string;
}

export const LIST: string;
export const MEASURE_NAMES: readonly Measure[];
export function readList(): SizeList;
export function ceilingOf(name: Measure, size: number): number;
export function allowanceOf(list: SizeList, path: string): Sizes;
export function fits(sizes?: readonly number[], ceilings?: readonly number[]): boolean;
export function measuring(
  limits: SizeList['limits'],
  done: (context: Rule.RuleContext, found: Readonly<Record<Measure, readonly Site[]>>) => void,
): Rule.RuleModule;
export function sizeCeiling(list: SizeList, root?: string): Rule.RuleModule;
