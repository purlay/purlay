/**
 * The moment of a Yap (`decision-moment.ts`, D-468): what closes into the tick is a copy of what the decision took off the page —
 * the window where it went with the decision, the form alone where the window stayed.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { holdingAnimations, withLessMotion } from '../../../testing/moments';
import { endMoment } from '../../../ui/moment';
import { DECISION_SHARES, witnessDecision } from './decision-moment';

installDom();

let animations: ReturnType<typeof holdingAnimations>;
beforeEach(() => {
  animations = holdingAnimations();
  document.body.innerHTML =
    '<aside data-idea-panel=""><h2>Şablon</h2><div id="form"><button>Save</button></div></aside>';
});
afterEach(() => {
  endMoment();
  animations.stop();
  document.body.replaceChildren();
});

const drawn = (): { panel: HTMLElement; form: HTMLElement; save: HTMLElement } => {
  const panel = document.querySelector<HTMLElement>('aside');
  const form = document.querySelector<HTMLElement>('#form');
  const save = document.querySelector<HTMLElement>('button');
  if (panel === null || form === null || save === null) throw new Error('no form');
  return { panel, form, save };
};
const layer = (): Element | null => document.querySelector('.moment-layer');

test('the window that went with the decision closes', () => {
  const { panel, form, save } = drawn();
  const play = witnessDecision(form, save);
  expect(layer()).toBeNull();
  panel.remove();
  play();
  expect(layer()?.querySelector('aside h2')?.textContent).toBe('Şablon');
  // Nothing that looks for the idea's panel finds the copy.
  expect(document.querySelector('[data-idea-panel]')).toBeNull();
});

test('a piece is seen only while it flies: merged, it is not drawn again where Save was', () => {
  const { form, save } = drawn();
  witnessDecision(form, save)();
  // The disc and the tick come after the ten pieces, on sheets of their own.
  const pieces = [...(layer()?.querySelectorAll<SVGSVGElement>(':scope > svg') ?? [])];
  expect(pieces).toHaveLength(10);
  // Its own look, which it has back once its animation is over.
  expect(pieces.map((piece) => piece.style.opacity)).toEqual(pieces.map(() => '0'));
});

test('the form alone closes where the window stayed', () => {
  const { form, save } = drawn();
  const play = witnessDecision(form, save);
  form.remove();
  play();
  expect(layer()?.querySelector('aside')).toBeNull();
  expect(layer()?.querySelector('button')?.textContent).toBe('Save');
});

test('a scroll ends it: it is drawn where the window was', () => {
  const { form, save } = drawn();
  witnessDecision(form, save)();
  window.dispatchEvent(new Event('scroll'));
  expect(layer()).toBeNull();
});

test('under reduced motion nothing is copied and nothing plays', () => {
  const { form, save } = drawn();
  withLessMotion(() => {
    witnessDecision(form, save)();
  });
  expect(layer()).toBeNull();
});

test('the disc lands as the pieces meet, and the tick is whole as it starts to go', () => {
  const { burst, gather, discAt, tickAt, tick, leave } = DECISION_SHARES;
  expect(discAt).toBeLessThan(burst + gather);
  expect(tickAt + tick).toBeCloseTo(1 - leave);
});
