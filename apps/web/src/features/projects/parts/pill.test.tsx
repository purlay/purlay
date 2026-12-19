/** A pill and a priority's mark as the List draws them: a pill is a tint with a hairline of its hue; urgent is a red "!" beside its word, no priority a dash. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { Pill, PriorityMark, pillLook, priorityGroupLook, priorityHue, type Hue } from './pill';

installDom();

const classesOf = (element: Element | null): readonly string[] =>
  (element?.getAttribute('class') ?? '').split(' ');

describe('a pill (D-390)', () => {
  test('every hue is a tint, its words in the hue and a hairline of its own hue, so it reads as a shape', () => {
    const hues: readonly Hue[] = ['red', 'amber', 'green', 'blue', 'violet', 'neutral'];
    for (const hue of hues) {
      const { container } = render(<Pill hue={hue}>x</Pill>);
      const classes = classesOf(container.firstElementChild);
      for (const wanted of [
        `bg-pill-${hue}-bg`,
        `text-pill-${hue}-ink`,
        'inset-ring',
        `inset-ring-pill-${hue}-edge`,
      ]) {
        expect(classes).toContain(wanted);
      }
    }
  });
});

describe('a badge’s edge', () => {
  test('carries no shadow class at rest: its edge is its ring alone (D-390)', () => {
    const drawn = [
      render(<Pill hue="blue">x</Pill>).container,
      render(<PriorityMark priority="high" label="High" />).container,
      render(<PriorityMark priority="urgent" label="Urgent" />).container,
    ];
    for (const container of drawn) {
      const rest = classesOf(container.firstElementChild).filter((name) => !name.includes(':'));
      expect(rest.filter((name) => name.startsWith('shadow-'))).toEqual([]);
    }
  });
});

describe('a priority mark', () => {
  test('urgent is a solid red badge, its word beside a "!" kept from a screen reader; none is a dash', () => {
    const urgent = render(<PriorityMark priority="urgent" label="Acil" />);
    expect(urgent.container.textContent).toBe('!Acil');
    expect(urgent.container.querySelector('[aria-hidden="true"]')?.textContent).toBe('!');
    const badge = classesOf(urgent.container.firstElementChild);
    expect(badge).toContain('bg-solid-red-bg');
    expect(badge).toContain('text-solid-red-ink');
    const none = render(<PriorityMark priority="none" label="Yok" />);
    expect(none.container.textContent).toBe('—');
  });

  test('high, medium and low are tinted badges, amber, blue and grey, their bars beside the word', () => {
    const hueOf = { high: 'amber', medium: 'blue', low: 'neutral' } as const;
    for (const [priority, hue] of Object.entries(hueOf)) {
      const { container } = render(
        <PriorityMark priority={priority as keyof typeof hueOf} label={priority} />,
      );
      const badge = container.firstElementChild;
      expect(classesOf(badge)).toContain(`bg-pill-${hue}-bg`);
      expect(badge?.textContent).toBe(priority);
      expect(badge?.querySelectorAll('[aria-hidden="true"] i')).toHaveLength(3);
    }
  });
});

describe('a priority\u2019s group pill (D-445)', () => {
  test('a group reads as the badge on its rows: high amber, medium blue, low grey, urgent red', () => {
    expect(
      (['urgent', 'high', 'medium', 'low'] as const).map((priority) => priorityHue(priority)),
    ).toEqual(['red', 'amber', 'blue', 'neutral']);
  });

  test('high, medium and low take the List\u2019s group pill in their hue; urgent is solid red, as its badge is', () => {
    for (const [priority, hue] of [
      ['high', 'amber'],
      ['medium', 'blue'],
      ['low', 'neutral'],
    ] as const)
      expect(priorityGroupLook(priority)).toBe(pillLook(hue, 'group'));
    const urgent = priorityGroupLook('urgent').split(' ');
    expect(urgent).toContain('bg-solid-red-bg');
    expect(urgent).toContain('text-solid-red-ink');
    expect(urgent).not.toContain('bg-pill-red-bg');
  });
});
