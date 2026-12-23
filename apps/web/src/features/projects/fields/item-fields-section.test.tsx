/**
 * A project field's row in the item panel gives the focus back to its value once its editor has gone from the page (#2523):
 * a select ends in a transition, which may be drawn later than the next frame, and holds the focus until then.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { FieldValueInput, ProjectField } from '@purlay/types';
import { waitFor } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { ITEMS, id, must, settle } from '../testing/project-world';
import { ItemFieldsSection } from './item-fields-section';

installDom();

const ITEM = must(ITEMS.find((each) => each.id === id(6)));
const STAGE: ProjectField = {
  id: id(950),
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: id(951), name: 'Yeşil', tone: 'green' },
    { id: id(952), name: 'Kırmızı', tone: 'red' },
  ],
};

const realFrame = globalThis.requestAnimationFrame;
afterEach(() => {
  globalThis.requestAnimationFrame = realFrame;
});

const draw = async (): Promise<{
  readonly value: HTMLElement;
  readonly chosen: FieldValueInput[];
}> => {
  const chosen: FieldValueInput[] = [];
  const view = await renderApp(
    <ItemFieldsSection
      item={ITEM}
      itemKey="IZM-6"
      fields={[STAGE]}
      canEdit
      members={[]}
      people={[]}
      valuePeople={undefined}
      me={id(1)}
      leadId={null}
      today="2026-12-03"
      onBegin={() => undefined}
      onEnd={() => undefined}
      onChange={(_field, value) => {
        chosen.push(value);
      }}
    />,
  );
  return { value: view.getByRole('button', { name: /^Aşama:/ }), chosen };
};

describe('a field’s value has the focus again once its editor has closed', () => {
  for (const [how, key, sent] of [
    ['put back with Escape', '{Escape}', []],
    ['chosen by its number', '2', [id(952)]],
  ] as const)
    test(`${how}, a frame drawn before the editor is gone`, async () => {
      const { value, chosen } = await draw();
      const user = person();
      await user.click(value);
      await settle();
      expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull();
      // The next frame comes while the menu is still on the page, as a busy page draws the transition late.
      globalThis.requestAnimationFrame = (frame): number => {
        frame(performance.now());
        return 0;
      };
      await user.keyboard(key);
      await waitFor(() => {
        expect(document.querySelector('[role="menu"]') === null).toBe(true);
      });
      await settle();
      expect(document.activeElement === value).toBe(true);
      expect(chosen).toEqual([...sent]);
    });
});
