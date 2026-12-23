/**
 * The List or the panel over a project with option fields, served as the server serves them (#2179): a write against a stale
 * item is refused before its values are read, a choice of an option the project no longer holds is refused as any invalid
 * value, and no change of a field is broadcast.
 */
import { expect } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/react';
import type {
  FieldValueInput,
  ProjectField,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import {
  ITEMS,
  PROJECT_ID,
  id,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  type World,
} from './project-world';

type Options = Extract<ProjectField, { readonly options: unknown }>['options'];

const optionsNamed = (from: number, names: readonly string[]): Options =>
  names.map((name, at) => ({ id: id(from + at), name, tone: 'blue' as const }));

export const STAGE: ProjectField = {
  id: id(950),
  name: 'Aşama',
  kind: 'select',
  options: optionsNamed(951, ['Keşif', 'Sözleşme', 'Teslim']),
};
export const CITY: ProjectField = {
  id: id(1000),
  name: 'Şehir',
  kind: 'select',
  options: optionsNamed(1001, [
    'Adana',
    'Ankara',
    'Antalya',
    'Bursa',
    'Denizli',
    'İstanbul',
    'İzmir',
    'Kayseri',
    'Konya',
    'Mersin',
    'Samsun',
    'Trabzon',
  ]),
};
export const TAGS: ProjectField = {
  id: id(1100),
  name: 'Etiketler',
  kind: 'multi_select',
  options: optionsNamed(1101, ['Acil', 'Şantiye', 'Depo']),
};
const ROW = 'Tadilat firması seçimi';
export const ROW_ID = must(ITEMS.find((each) => each.title === ROW)).id;

/** The other person of the workspace, who writes meanwhile. */
const OTHER = id(2);

export interface Scene {
  readonly world: World;
  readonly sent: UpdateWorkItemRequest[];
  /** Another person deletes an option of a field, and the screen reads its snapshot again. */
  readonly remove: (field: ProjectField, name: string) => Promise<void>;
  /** The same, with the screen not told: no change of a field is broadcast. */
  readonly erase: (field: ProjectField, name: string) => void;
  /** Another person writes the row, with the screen not told. */
  readonly write: (over: Partial<SnapshotItem>) => void;
  /** Runs once, as the next refusal of a deleted option leaves: what another person did meanwhile. */
  readonly meanwhile: (act: () => void) => void;
  /** Holds the next write's answer back until the returned release is called. */
  readonly hold: () => () => void;
  /** What the server holds of the row's value of a field, as option ids. */
  readonly stored: (field: ProjectField) => FieldValueInput;
}

export const optionScene = async (
  fields: readonly ProjectField[],
  {
    path = '',
    values,
    refuses = false,
  }: { path?: string; values?: SnapshotItem['values']; refuses?: boolean } = {},
): Promise<Scene> => {
  let held = [...fields];
  let items = ITEMS.map((each) =>
    each.id === ROW_ID && values !== undefined ? { ...each, values } : each,
  );
  const sent: UpdateWorkItemRequest[] = [];
  const deleted = new Set<string>();
  let writes = 0;
  let onRefusal: (() => void) | null = null;
  let gate: Promise<void> | null = null;

  const rowNow = (): SnapshotItem => must(items.find((each) => each.id === ROW_ID));
  const stored = (field: ProjectField): FieldValueInput => {
    const at = held.findIndex((each) => each.id === field.id);
    const now = held[at];
    const value = rowNow().values?.[String(at)];
    if (now === undefined || !('options' in now) || value === undefined) return null;
    const idAt = (place: number): string => must(now.options[place]).id;
    if (Array.isArray(value)) return value.map(idAt);
    return typeof value === 'number' ? idAt(value) : null;
  };
  const recordNow = (itemId: string): ReturnType<typeof recordOf> => ({
    ...recordOf(must(items.find((each) => each.id === itemId))),
    ...(itemId === ROW_ID
      ? {
          fieldValues: Object.fromEntries(
            held.flatMap((field) => {
              const value = stored(field);
              return value === null ? [] : [[field.id, value]];
            }),
          ),
        }
      : {}),
  });

  const write = (over: Partial<SnapshotItem>): void => {
    writes += 1;
    const updatedAt = `2026-12-28T10:00:${String(writes).padStart(2, '0')}.000Z`;
    items = items.map((each) =>
      each.id === ROW_ID ? { ...each, ...over, updatedAt, updatedBy: OTHER } : each,
    );
  };
  /** The option off its field and every value's places read again without it, as the server holds them afterwards. */
  const erase = (field: ProjectField, name: string): void => {
    const at = held.findIndex((each) => each.id === field.id);
    const now = must(held[at]);
    const options = 'options' in now ? now.options : [];
    const gone = options.findIndex((each) => each.name === name);
    deleted.add(must(options[gone]).id);
    held = held.map((each) =>
      each.id === field.id && 'options' in each
        ? { ...each, options: each.options.filter((option) => option.name !== name) }
        : each,
    );
    const moved = (place: number): number => (place > gone ? place - 1 : place);
    items = items.map((item) => {
      const value = item.values?.[String(at)];
      if (value === undefined) return item;
      const left = Array.isArray(value)
        ? value.filter((place) => place !== gone).map(moved)
        : typeof value === 'number'
          ? moved(value)
          : value;
      return { ...item, values: { ...item.values, [String(at)]: left } };
    });
  };
  const over: Partial<Api> = {
    projectSnapshot: () =>
      Promise.resolve<ProjectSnapshot>({
        projectId: PROJECT_ID,
        items: [...items],
        links: [],
        linkedItems: [],
        fields: held,
      }),
    workItem: (_workspace, itemId) => Promise.resolve(recordNow(itemId)),
    updateWorkItem: async (_workspace, itemId, request) => {
      sent.push(request);
      const waited = gate;
      gate = null;
      await waited;
      const was = must(items.find((each) => each.id === itemId));
      if (request.expectedUpdatedAt !== undefined && request.expectedUpdatedAt !== was.updatedAt)
        throw new ApiError(409, 'WORK_ITEM_CHANGED', 'The item has changed.');
      const named = Object.values(request.fieldValues ?? {}).flat();
      if (refuses || named.some((each) => typeof each === 'string' && deleted.has(each))) {
        const act = onRefusal;
        onRefusal = null;
        act?.();
        throw new ApiError(400, 'VALIDATION_FAILED', 'Choose options of the field.');
      }
      return { ...recordNow(itemId), previousUpdatedBy: null };
    },
  };
  const world = await open({ path, over });
  await settle();
  return {
    world,
    sent,
    erase,
    write,
    stored,
    meanwhile: (act): void => {
      onRefusal = act;
    },
    hold: (): (() => void) => {
      let release = (): void => undefined;
      gate = new Promise((resolve) => {
        release = resolve;
      });
      return (): void => {
        release();
      };
    },
    remove: async (field, name): Promise<void> => {
      erase(field, name);
      await world.elsewhere(() => items);
    },
  };
};

export const openCell = async (world: World, field: ProjectField): Promise<void> => {
  const cell = must(rowOf(world, ROW).querySelector<HTMLElement>(`[data-cell="f:${field.id}"]`));
  cell.focus();
  fireEvent.keyDown(cell, { key: 'Enter' });
  await settle();
};

export const said = (words: string): Promise<void> =>
  waitFor(() => {
    expect(document.body.textContent).toContain(words);
  });
