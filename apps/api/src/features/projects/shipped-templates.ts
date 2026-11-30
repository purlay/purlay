/**
 * The templates every workspace has (design §6.2): constants in code, not rows, named in both languages, so a project made
 * from one has its type and status names in the words of the one who made it. Generic by design: nothing in them names a
 * company, an industry or a way of working that is not everyone's.
 */
import type { PushLocale } from '@purlay/types';
import type { CopiedDefinition } from './template-copy';

export interface ShippedTemplate {
  /** Its key, which a client names it by: shipped templates have no row, so no UUID. */
  readonly id: string;
  readonly name: Readonly<Record<PushLocale, string>>;
  readonly definition: CopiedDefinition;
}

/** The shape of a plain list of things to do: one type, open or done, and nothing ready-made. */
const SIMPLE_LIST: ShippedTemplate = {
  id: 'simple-list',
  name: { en: 'Simple list', tr: 'Basit liste' },
  definition: {
    types: [{ key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false }],
    statuses: [
      { key: 'to-do', name: { en: 'To do', tr: 'Yapılacak' }, category: 'open' },
      { key: 'done', name: { en: 'Done', tr: 'Bitti' }, category: 'done' },
    ],
    items: [],
  },
};

/**
 * A software team's shape: epics and milestones that hold the work, tasks and bugs, a backlog before the board's columns, and
 * nothing ready-made, since every team's epics are its own.
 */
const SOFTWARE_TEAM: ShippedTemplate = {
  id: 'software-team',
  name: { en: 'Software team', tr: 'Yazılım ekibi' },
  definition: {
    types: [
      { key: 'epic', name: { en: 'Epic', tr: 'Epik' }, glyph: 'epic', contains: true },
      {
        key: 'milestone',
        name: { en: 'Milestone', tr: 'Kilometre taşı' },
        glyph: 'milestone',
        contains: true,
      },
      { key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false },
      { key: 'bug', name: { en: 'Bug', tr: 'Hata' }, glyph: 'bug', contains: false },
    ],
    statuses: [
      { key: 'backlog', name: { en: 'Backlog', tr: 'Bekleme listesi' }, category: 'open' },
      { key: 'to-do', name: { en: 'To do', tr: 'Yapılacak' }, category: 'open' },
      { key: 'in-progress', name: { en: 'In progress', tr: 'Sürüyor' }, category: 'open' },
      { key: 'in-review', name: { en: 'In review', tr: 'İncelemede' }, category: 'open' },
      { key: 'done', name: { en: 'Done', tr: 'Bitti' }, category: 'done' },
      { key: 'wont-do', name: { en: "Won't do", tr: 'Yapılmayacak' }, category: 'done' },
    ],
    items: [],
  },
};

/** Work delivered in stages, each a gate its lead signs off: five of them, dated from the project's start. */
const STAGED_DELIVERY: ShippedTemplate = {
  id: 'staged-delivery',
  name: { en: 'Staged delivery', tr: 'Aşamalı teslim' },
  definition: {
    types: [
      { key: 'stage', name: { en: 'Stage', tr: 'Aşama' }, glyph: 'stage', contains: true },
      { key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false },
      {
        key: 'document',
        name: { en: 'Document', tr: 'Belge' },
        glyph: 'document',
        contains: false,
      },
    ],
    statuses: [
      { key: 'not-started', name: { en: 'Not started', tr: 'Başlamadı' }, category: 'open' },
      { key: 'in-progress', name: { en: 'In progress', tr: 'Sürüyor' }, category: 'open' },
      { key: 'waiting', name: { en: 'Waiting', tr: 'Bekliyor' }, category: 'open' },
      { key: 'done', name: { en: 'Done', tr: 'Bitti' }, category: 'done' },
      { key: 'not-needed', name: { en: 'Not needed', tr: 'Gerekmiyor' }, category: 'done' },
    ],
    // Due 14, 42, 70, 84 and 98 days from the start; each stage starts where the one before is due.
    items: [
      { key: 'plan', title: { en: 'Plan', tr: 'Planlama' }, startOffsetDays: 0, dueOffsetDays: 14 },
      {
        key: 'prepare',
        title: { en: 'Prepare', tr: 'Hazırlık' },
        startOffsetDays: 14,
        dueOffsetDays: 42,
      },
      {
        key: 'trial',
        title: { en: 'Trial', tr: 'Deneme' },
        startOffsetDays: 42,
        dueOffsetDays: 70,
      },
      {
        key: 'approval',
        title: { en: 'Approval', tr: 'Onay' },
        startOffsetDays: 70,
        dueOffsetDays: 84,
      },
      {
        key: 'handover',
        title: { en: 'Handover', tr: 'Teslim' },
        startOffsetDays: 84,
        dueOffsetDays: 98,
      },
    ].map((stage) => ({ ...stage, typeKey: 'stage' })),
  },
};

const SHIPPED_TEMPLATES: readonly ShippedTemplate[] = [SIMPLE_LIST, SOFTWARE_TEAM, STAGED_DELIVERY];

/** Every shipped template's key, in the order a person is offered them. */
export const SHIPPED_TEMPLATE_IDS: readonly string[] = SHIPPED_TEMPLATES.map(
  (template) => template.id,
);

export const shippedTemplate = (id: string): ShippedTemplate | undefined =>
  SHIPPED_TEMPLATES.find((template) => template.id === id);
