/**
 * The lines of the assigned work's list, in the order drawn: each section's heading, its items, the line saying it is empty and
 * its add line, then Done lately. With them what the list keeps of how it is looked at: the search, the folded sections, the
 * add line that is open.
 */
import { useCallback, useMemo, useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { barRoomPixels } from '../parts/selection-bar';
import { tokenPixels } from '../views/row-parts';
import { doneLinesOf, type DoneLine } from './done-lately';
import type { RowProject } from './my-work-data';
import { rowKeyOf } from './my-work-row';
import { SECTION_KEYS, matchesSearch, type SectionKey } from './model';

export type Line =
  | {
      readonly kind: 'head';
      readonly section: SectionKey;
      readonly count: number;
      readonly first: boolean;
      readonly collapsed: boolean;
    }
  | {
      readonly kind: 'item';
      readonly section: SectionKey;
      readonly item: WorkItem;
      readonly index: number;
      readonly of: number;
    }
  | { readonly kind: 'empty'; readonly section: SectionKey }
  | { readonly kind: 'add'; readonly section: SectionKey }
  | DoneLine;

export const keyOfLine = (line: Line): string => {
  switch (line.kind) {
    case 'item':
      return `item:${line.item.id}`;
    case 'done':
      return `done:${line.item.id}`;
    case 'doneHead':
    case 'doneNote':
      return line.kind;
    case 'head':
    case 'empty':
    case 'add':
      return `${line.kind}:${line.section}`;
  }
};

interface LinesOf {
  readonly sections: Readonly<Record<SectionKey, readonly WorkItem[]>>;
  readonly collapsed: ReadonlySet<SectionKey>;
  readonly search: string;
  readonly canEdit: boolean;
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly done: { readonly items: readonly WorkItem[] | undefined; readonly failed: boolean };
  readonly doneCollapsed: boolean;
}

export const linesOf = ({
  sections,
  collapsed,
  search,
  canEdit,
  projectOf,
  done,
  doneCollapsed,
}: LinesOf): readonly Line[] => {
  const matches = (item: WorkItem): boolean =>
    matchesSearch(item, rowKeyOf(item, projectOf(item)), search);
  const out: Line[] = [];
  SECTION_KEYS.forEach((section, at) => {
    const rows = sections[section].filter(matches);
    const shut = collapsed.has(section);
    out.push({
      kind: 'head',
      section,
      count: sections[section].length,
      first: at === 0,
      collapsed: shut,
    });
    if (shut) return;
    rows.forEach((item, index) => {
      out.push({ kind: 'item', section, item, index, of: rows.length });
    });
    if (rows.length === 0) out.push({ kind: 'empty', section });
    if (canEdit) out.push({ kind: 'add', section });
  });
  out.push(...doneLinesOf(done, doneCollapsed, search, matches));
  return out;
};

export interface Folds {
  readonly collapsed: ReadonlySet<SectionKey>;
  readonly setShut: (section: SectionKey, shut: boolean) => void;
  readonly toggle: (section: SectionKey) => void;
  readonly doneCollapsed: boolean;
  readonly setDoneCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useFolds = (): Folds => {
  const [collapsed, setCollapsed] = useState<ReadonlySet<SectionKey>>(new Set());
  const [doneCollapsed, setDoneCollapsed] = useState(false);
  const setShut = useCallback((section: SectionKey, shut: boolean): void => {
    setCollapsed((was) => {
      const next = new Set(was);
      if (shut) next.add(section);
      else next.delete(section);
      return next;
    });
  }, []);
  const toggle = useCallback((section: SectionKey): void => {
    setCollapsed((was) => {
      const next = new Set(was);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  }, []);
  return { collapsed, setShut, toggle, doneCollapsed, setDoneCollapsed };
};

/** ← folds a heading and → opens it: the line the focus stays on, or `null` for a key that is not the list's. */
export const foldByKey =
  (lines: readonly Line[], folds: Folds) =>
  (key: string, at: number): number | null => {
    const line = lines[at];
    if (line?.kind !== 'head' && line?.kind !== 'doneHead') return null;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
    const shut = key === 'ArrowLeft';
    if (line.kind === 'doneHead') folds.setDoneCollapsed(shut);
    else if (line.collapsed !== shut) folds.setShut(line.section, shut);
    return at;
  };

export interface Adding {
  /** The section whose add line is open. */
  readonly section: SectionKey | null;
  readonly setSection: (section: SectionKey | null) => void;
  /** How tall what is said under the open add line is: its reason, or the question of a pasted list. */
  readonly said: number;
  readonly setSaid: (height: number) => void;
  /** The project of what is added next. */
  readonly project: string | null;
  readonly setProject: (projectId: string | null) => void;
}

export const useAdding = (): Adding => {
  const [section, setSection] = useState<SectionKey | null>(null);
  const [said, setSaid] = useState(0);
  const [project, setProject] = useState<string | null>(null);
  return { section, setSection, said, setSaid, project, setProject };
};

export interface LineHeights {
  readonly row: number;
  /** The room the list keeps under its rows for the chosen rows' bar. */
  readonly bar: number;
  readonly heightOf: (line: Line) => number;
}

export const useLineHeights = (phone: boolean, adding: Adding): LineHeights => {
  const sizes = useMemo(
    () => ({
      row: tokenPixels(phone ? '--size-row-phone' : '--size-row-comfortable'),
      head: tokenPixels(phone ? '--size-touch' : '--size-row-comfortable'),
      gap: tokenPixels('--space-8'),
      line: tokenPixels('--size-touch'),
      bar: barRoomPixels(),
    }),
    [phone],
  );
  const { section, said } = adding;
  const heightOf = useCallback(
    (line: Line): number =>
      line.kind === 'item' || line.kind === 'done'
        ? sizes.row
        : line.kind === 'head'
          ? sizes.head + (line.first ? 0 : sizes.gap)
          : line.kind === 'doneHead'
            ? sizes.head + sizes.gap
            : sizes.line + (line.kind === 'add' && line.section === section ? said : 0),
    [sizes, section, said],
  );
  return { row: sizes.row, bar: sizes.bar, heightOf };
};
