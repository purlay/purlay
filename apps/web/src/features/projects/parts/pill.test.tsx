/** A pill and a priority's mark as the List draws them: a pill is a tint with a hairline of its hue; urgent is a red "!" beside its word, no priority a dash. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { Pill, PriorityMark, type Hue } from './pill';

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
  test('is never wiped at rest by a shadow class, which would replace the whole box-shadow and its ring (D-390)', () => {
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
