import type { Rule } from 'eslint';

export type Measure =
  | 'lines'
  | 'functions'
  | 'complexity'
  | 'depth'
  | 'waits'
  | 'bounds'
  | 'roles'
  | 'transactions'
  | 'publishes'
  | 'queries'
  | 'uncontracted';

/** The places the API is counted in (D-538): all of it, its doors, and the list of routes without a contract. */
export type ApiKind = 'roles' | 'doors' | 'contracts';

/** What a measure is taken of: what ships, tests and what only tests use, or a place of the API. */
export type Kind = 'source' | 'tests' | ApiKind;

/** A file's sizes over the limits, or their ceilings, largest first; a measure with none is left out. */
export type Sizes = Readonly<Partial<Record<Measure, readonly number[]>>>;

export interface SizeList {
  readonly limits: Readonly<Record<Measure, number>>;
  /** Files whose length is not limited, each with the reason and the issue that ends it. */
  readonly exemptFromLines: Readonly<Record<string, string>>;
  readonly ceilings: Readonly<Record<string, Sizes>>;
}

/** What one measure found in a file: the sites, and the numbers the list would hold for them. */
export interface Reading {
  readonly over: readonly { readonly value: number; readonly what: string }[];
  readonly sizes: readonly number[];
}

export const LIST: string;
export const TESTS: { readonly files: string[]; readonly ignores: string[] };
export const PLACES: Readonly<Record<Kind, typeof TESTS>>;
export const MEASURE_NAMES: readonly Measure[];
export function readList(): SizeList;
export function ceilingOf(name: Measure, size: number): number;
export function allowanceOf(
  list: Pick<SizeList, 'exemptFromLines' | 'ceilings'>,
  path: string,
): Sizes;
export function fits(sizes?: readonly number[], ceilings?: readonly number[]): boolean;
export function measuring(
  of: Kind,
  limits: SizeList['limits'],
  done: (context: Rule.RuleContext, found: Readonly<Partial<Record<Measure, Reading>>>) => void,
): Rule.RuleModule;
export function sizeCeiling(list: SizeList, root?: string): Rule.RuleModule;
export function clockWait(list: SizeList, root?: string): Rule.RuleModule;
export function apiCount(of: ApiKind, list: SizeList, root?: string): Rule.RuleModule;
