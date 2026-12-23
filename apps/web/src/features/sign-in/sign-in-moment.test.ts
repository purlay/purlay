/**
 * The moment of signing in (`sign-in-moment.ts`, D-468): the card, the button, the point and the mark's three parts on a layer
 * over the page, from the button pressed, which is hidden while its stand-in moves and is back however the moment ends.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { holdingAnimations } from '../../testing/moments';
import { endMoment } from '../../ui/moment';
import { playSignInMoment, SIGN_IN_SHARES } from './sign-in-moment';

installDom();

let animations: ReturnType<typeof holdingAnimations>;
beforeEach(() => {
  animations = holdingAnimations();
});
afterEach(() => {
  endMoment();
  animations.stop();
  document.body.replaceChildren();
});

test('the button gathers and the mark’s three parts join over the page, and the button is back at the end', () => {
  document.body.innerHTML =
    '<main><section id="card"><h1>Sign in</h1><button type="submit">Sign in</button></section></main>';
  const card = document.querySelector<HTMLElement>('#card');
  const button = document.querySelector('button');
  if (card === null || button === null) throw new Error('no card');
  playSignInMoment(button, card);
  const layer = document.querySelector('.moment-layer');
  expect(button.style.opacity).toBe('0');
  // Three parts, the last of two paths: the ribbon's end flies with the ribbon.
  expect([...(layer?.querySelectorAll('g') ?? [])].map((part) => part.childElementCount)).toEqual([
    1, 1, 2,
  ]);
  // Every part's fill is a gradient the layer carries, once, under a name no other drawing has.
  const gradients = [...(layer?.querySelectorAll('defs [id]') ?? [])].map((each) => each.id);
  expect(new Set(gradients).size).toBe(gradients.length);
  for (const part of layer?.querySelectorAll('path') ?? [])
    expect(gradients.map((name) => `url(#${name})`)).toContain(part.getAttribute('fill') ?? '');
  // The card's copy keeps its button's place, hidden: only the gathering one is seen.
  const copies = [...(layer?.querySelectorAll('button') ?? [])];
  expect(copies.filter((copy) => copy.style.opacity !== '0')).toHaveLength(1);
  endMoment();
  expect(button.style.opacity).toBe('');
});

test('each part sets out before the one ahead has arrived, and the joined mark rests before it leaves', () => {
  const { partsStart, partsApart, flight, leave } = SIGN_IN_SHARES;
  expect(partsApart).toBeLessThan(flight / 2);
  expect(partsStart + 2 * partsApart + flight).toBeLessThan(1 - leave);
});
