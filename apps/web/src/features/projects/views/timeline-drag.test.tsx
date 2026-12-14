import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { daysDragged, startBarDrag } from './timeline-drag';

installDom();

describe('daysDragged', () => {
  test('is the nearest whole day, and never -0', () => {
    expect(daysDragged(10, 24)).toBe(0);
    expect(Object.is(daysDragged(-10, 24), 0)).toBe(true);
    expect(daysDragged(13, 24)).toBe(1);
    expect(daysDragged(-37, 24)).toBe(-2);
    expect(daysDragged(60, 24)).toBe(3);
  });
});

const point = (type: string, x: number): Event =>
  Object.assign(new Event(type, { bubbles: true }), { clientX: x });

describe('startBarDrag', () => {
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });

  const hold = (): {
    element: HTMLElement;
    started: number[];
    dropped: number[];
  } => {
    const element = document.createElement('span');
    document.body.append(element);
    const started: number[] = [];
    const dropped: number[] = [];
    ends.push(
      startBarDrag({
        element,
        event: point('pointerdown', 100) as PointerEvent,
        dayWidth: 20,
        onStart: () => started.push(1),
        onDrop: (days) => dropped.push(days),
      }),
    );
    return { element, started, dropped };
  };

  test('a press that moves under 4px is no drag, and drops nothing', () => {
    const { element, started, dropped } = hold();
    window.dispatchEvent(point('pointermove', 103));
    window.dispatchEvent(point('pointerup', 103));
    expect(started).toEqual([]);
    expect(dropped).toEqual([]);
    expect(element.hasAttribute('data-dragging')).toBe(false);
  });

  test('the bar follows the pointer a whole day at a time and the drop says how many', () => {
    const { element, started, dropped } = hold();
    window.dispatchEvent(point('pointermove', 145));
    expect(started).toEqual([1]);
    expect(element.hasAttribute('data-dragging')).toBe(true);
    expect(element.style.marginLeft).toBe('40px');
    window.dispatchEvent(point('pointermove', 59));
    expect(element.style.marginLeft).toBe('-40px');
    window.dispatchEvent(point('pointerup', 59));
    expect(dropped).toEqual([-2]);
    expect(element.style.marginLeft).toBe('');
    expect(element.hasAttribute('data-dragging')).toBe(false);
  });

  test('Escape, or a drag back to where it began, writes nothing', () => {
    const first = hold();
    window.dispatchEvent(point('pointermove', 160));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(point('pointerup', 160));
    expect(first.dropped).toEqual([]);
    expect(first.element.style.marginLeft).toBe('');
    const second = hold();
    window.dispatchEvent(point('pointermove', 160));
    window.dispatchEvent(point('pointermove', 104));
    window.dispatchEvent(point('pointerup', 104));
    expect(second.dropped).toEqual([]);
  });

  test('a cancelled pointer writes nothing, and a drag ended from outside (an unmount) puts the bar back', () => {
    const cancelled = hold();
    window.dispatchEvent(point('pointermove', 160));
    window.dispatchEvent(point('pointercancel', 160));
    expect(cancelled.dropped).toEqual([]);
    expect(cancelled.element.style.marginLeft).toBe('');
    expect(document.body.style.userSelect).toBe('');
    const unmounted = hold();
    window.dispatchEvent(point('pointermove', 160));
    expect(unmounted.element.style.marginLeft).toBe('60px');
    for (const end of ends.splice(0)) end();
    expect(unmounted.element.style.marginLeft).toBe('');
    expect(unmounted.dropped).toEqual([]);
    window.dispatchEvent(point('pointerup', 160));
    expect(unmounted.dropped).toEqual([]);
  });

  test('the click that ends a drag is swallowed, and the next one is not', async () => {
    const { element, dropped } = hold();
    const clicks: number[] = [];
    document.body.addEventListener('click', () => clicks.push(1));
    window.dispatchEvent(point('pointermove', 145));
    window.dispatchEvent(point('pointerup', 145));
    element.dispatchEvent(new Event('click', { bubbles: true }));
    expect(dropped).toEqual([2]);
    expect(clicks).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    element.dispatchEvent(new Event('click', { bubbles: true }));
    expect(clicks).toEqual([1]);
  });
});
