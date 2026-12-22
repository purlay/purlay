/**
 * What each kind of a project's field is to the screens (D-457): its name, the line the kind menu says under it, and its glyph.
 * One table, so the kind menu, the dialog and the Fields popover say a kind alike.
 */
import type { FieldKind, ProjectField } from '@purlay/types';
import type { PlainKey } from '../../../i18n/types';
import type { WorkGlyphName } from '../parts/work-glyph';

interface KindLook {
  readonly name: PlainKey;
  /** One line under the name in the kind menu: what it holds. */
  readonly about: PlainKey;
  readonly glyph: WorkGlyphName;
}

export const KIND: Readonly<Record<FieldKind, KindLook>> = {
  select: {
    name: 'projects.fields.kind.select',
    about: 'projects.fields.kind.select.about',
    glyph: 'field-select',
  },
  multi_select: {
    name: 'projects.fields.kind.multi_select',
    about: 'projects.fields.kind.multi_select.about',
    glyph: 'field-multi',
  },
  number: {
    name: 'projects.fields.kind.number',
    about: 'projects.fields.kind.number.about',
    glyph: 'hash',
  },
  date: {
    name: 'projects.fields.kind.date',
    about: 'projects.fields.kind.date.about',
    glyph: 'calendar',
  },
  person: {
    name: 'projects.fields.kind.person',
    about: 'projects.fields.kind.person.about',
    glyph: 'user',
  },
  checkbox: {
    name: 'projects.fields.kind.checkbox',
    about: 'projects.fields.kind.checkbox.about',
    glyph: 'field-check',
  },
  text: {
    name: 'projects.fields.kind.text',
    about: 'projects.fields.kind.text.about',
    glyph: 'field-text',
  },
  url: {
    name: 'projects.fields.kind.url',
    about: 'projects.fields.kind.url.about',
    glyph: 'link',
  },
  email: {
    name: 'projects.fields.kind.email',
    about: 'projects.fields.kind.email.about',
    glyph: 'mentions',
  },
};

/** The kind menu's groups, in the order a person reaches for them. */
export const KIND_GROUPS: readonly {
  readonly label: PlainKey;
  readonly kinds: readonly FieldKind[];
}[] = [
  { label: 'projects.fields.group.choices', kinds: ['select', 'multi_select', 'checkbox'] },
  { label: 'projects.fields.group.numbersDates', kinds: ['number', 'date'] },
  { label: 'projects.fields.group.people', kinds: ['person', 'email', 'url'] },
  { label: 'projects.fields.group.text', kinds: ['text'] },
];

/** A glyph for a kind of number field's look: a currency, a percentage, or a plain number. */
export const glyphOfNumber = (style: 'plain' | 'percent' | 'currency'): WorkGlyphName =>
  style === 'currency' ? 'field-currency' : style === 'percent' ? 'field-percent' : 'hash';

/** A field's glyph: its kind's, a number field's by its look. */
export const glyphOf = (field: ProjectField): WorkGlyphName =>
  field.kind === 'number' ? glyphOfNumber(field.number.style) : KIND[field.kind].glyph;
