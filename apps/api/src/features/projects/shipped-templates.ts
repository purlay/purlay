/**
 * The templates every workspace has (design §6.2): constants in code, not rows, named in both languages, so a project made
 * from one has its type and status names in the words of the one who made it. Generic by design: nothing in them names a
 * company, an industry or a way of working that is not everyone's. A template carries a field only where its own shape asks a
 * question an item has no place to answer (D-523).
 */
import { STAGED_DELIVERY_STAGE_DUE_DAYS, type PushLocale } from '@purlay/types';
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
      {
        key: 'to-do',
        name: { en: 'To do', tr: 'Yapılacak' },
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
      {
        key: 'done',
        name: { en: 'Done', tr: 'Bitti' },
        category: 'done',
        tone: 'green',
        glyph: 'check',
      },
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
    // Waiting and not started are grey; under way blue, in review violet; finished green, and not done a grey check.
    statuses: [
      {
        key: 'backlog',
        name: { en: 'Backlog', tr: 'Bekleme listesi' },
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
      {
        key: 'to-do',
        name: { en: 'To do', tr: 'Yapılacak' },
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
      {
        key: 'in-progress',
        name: { en: 'In progress', tr: 'Sürüyor' },
        category: 'open',
        tone: 'blue',
        glyph: 'half',
      },
      {
        key: 'in-review',
        name: { en: 'In review', tr: 'İncelemede' },
        category: 'open',
        tone: 'violet',
        glyph: 'three_quarters',
      },
      {
        key: 'done',
        name: { en: 'Done', tr: 'Bitti' },
        category: 'done',
        tone: 'green',
        glyph: 'check',
      },
      {
        key: 'wont-do',
        name: { en: "Won't do", tr: 'Yapılmayacak' },
        category: 'done',
        tone: 'neutral',
        glyph: 'check',
      },
    ],
    items: [],
    // Where a bug is seen, which nothing on an item says. How bad it is stays the priority's to say.
    fields: [
      {
        key: 'environment',
        name: { en: 'Environment', tr: 'Ortam' },
        kind: 'select',
        options: [
          { name: { en: 'Production', tr: 'Canlı' }, tone: 'red' },
          { name: { en: 'Test', tr: 'Test' }, tone: 'amber' },
          { name: { en: 'Development', tr: 'Geliştirme' }, tone: 'teal' },
        ],
      },
    ],
  },
};

/** Work delivered in stages, each a gate its lead signs off: five of them, dated from the project's start. */
/** The stages' days from the start, shared with New project's check against the due date. */
const STAGE_DUE = STAGED_DELIVERY_STAGE_DUE_DAYS;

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
    // Waiting on somebody else is amber: under way, and not moving.
    statuses: [
      {
        key: 'not-started',
        name: { en: 'Not started', tr: 'Başlamadı' },
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
      {
        key: 'in-progress',
        name: { en: 'In progress', tr: 'Sürüyor' },
        category: 'open',
        tone: 'blue',
        glyph: 'half',
      },
      {
        key: 'waiting',
        name: { en: 'Waiting', tr: 'Bekliyor' },
        category: 'open',
        tone: 'amber',
        glyph: 'half',
      },
      {
        key: 'done',
        name: { en: 'Done', tr: 'Bitti' },
        category: 'done',
        tone: 'green',
        glyph: 'check',
      },
      {
        key: 'not-needed',
        name: { en: 'Not needed', tr: 'Gerekmiyor' },
        category: 'done',
        tone: 'neutral',
        glyph: 'check',
      },
    ],
    // Due 14, 42, 70, 84 and 98 days from the start; each stage starts where the one before is due.
    items: [
      {
        key: 'plan',
        title: { en: 'Plan', tr: 'Planlama' },
        startOffsetDays: 0,
        dueOffsetDays: STAGE_DUE[0],
      },
      {
        key: 'prepare',
        title: { en: 'Prepare', tr: 'Hazırlık' },
        startOffsetDays: STAGE_DUE[0],
        dueOffsetDays: STAGE_DUE[1],
      },
      {
        key: 'trial',
        title: { en: 'Trial', tr: 'Deneme' },
        startOffsetDays: STAGE_DUE[1],
        dueOffsetDays: STAGE_DUE[2],
      },
      {
        key: 'approval',
        title: { en: 'Approval', tr: 'Onay' },
        startOffsetDays: STAGE_DUE[2],
        dueOffsetDays: STAGE_DUE[3],
      },
      {
        key: 'handover',
        title: { en: 'Handover', tr: 'Teslim' },
        startOffsetDays: STAGE_DUE[3],
        dueOffsetDays: STAGE_DUE[4],
      },
    ].map((stage) => ({ ...stage, typeKey: 'stage' })),
    // Each stage waits on the one before it (plan G2): it cannot finish while that one is open, but by the lead's word.
    links: [
      { kind: 'blocks', fromKey: 'plan', toKey: 'prepare' },
      { kind: 'blocks', fromKey: 'prepare', toKey: 'trial' },
      { kind: 'blocks', fromKey: 'trial', toKey: 'approval' },
      { kind: 'blocks', fromKey: 'approval', toKey: 'handover' },
    ],
    // Whom work in Waiting waits for is often nobody of the workspace (a customer, a supplier, an office), so it is words and
    // not a person; and a Document is kept somewhere else, which its item had no place to say.
    fields: [
      { key: 'waiting-for', name: { en: 'Waiting for', tr: 'Kimden bekleniyor' }, kind: 'text' },
      { key: 'document-link', name: { en: 'Document link', tr: 'Belge bağlantısı' }, kind: 'url' },
    ],
  },
};

/**
 * A project to shape from nothing (design §6.33): one type and the four statuses most teams start with, three open and one done,
 * and nothing ready-made. Its words are Software team's, so one status reads the same in every project.
 */
const BLANK: ShippedTemplate = {
  id: 'blank',
  name: { en: 'Blank', tr: 'Boş' },
  definition: {
    types: [{ key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false }],
    statuses: [
      {
        key: 'to-do',
        name: { en: 'To do', tr: 'Yapılacak' },
        category: 'open',
        tone: 'neutral',
        glyph: 'dashed',
      },
      {
        key: 'in-progress',
        name: { en: 'In progress', tr: 'Sürüyor' },
        category: 'open',
        tone: 'blue',
        glyph: 'half',
      },
      {
        key: 'in-review',
        name: { en: 'In review', tr: 'İncelemede' },
        category: 'open',
        tone: 'violet',
        glyph: 'three_quarters',
      },
      {
        key: 'done',
        name: { en: 'Done', tr: 'Bitti' },
        category: 'done',
        tone: 'green',
        glyph: 'check',
      },
    ],
    items: [],
  },
};

const SHIPPED_TEMPLATES: readonly ShippedTemplate[] = [
  SIMPLE_LIST,
  SOFTWARE_TEAM,
  STAGED_DELIVERY,
  BLANK,
];

/** Every shipped template's key, in the order a person is offered them. */
export const SHIPPED_TEMPLATE_IDS: readonly string[] = SHIPPED_TEMPLATES.map(
  (template) => template.id,
);

export const shippedTemplate = (id: string): ShippedTemplate | undefined =>
  SHIPPED_TEMPLATES.find((template) => template.id === id);

/**
 * The key of the shipped template a project was made from, by the name it kept: a project keeps its template's name in the
 * words of the one who made it, so "Staged delivery" and "Aşamalı teslim" are the same template. `null` for no template, or a
 * name no shipped template has in any language.
 */
export const shippedTemplateNamed = (name: string | null): string | null =>
  name === null
    ? null
    : (SHIPPED_TEMPLATES.find((template) => Object.values(template.name).includes(name))?.id ??
      null);
