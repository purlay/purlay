/**
 * A project's field changed in the item panel gives the keyboard back to its value's button however its editor closes: the
 * next Tab goes on through the panel, and Escape closes the panel. Only a browser moves the focus as a removed menu leaves it.
 */
import { messageId } from '@purlay/types';
import { expect, test } from './fixtures';
import { addItem, makeProject } from './projects-world';
import { WEBKIT_TAB, onEngine, uniqueName, wallClock } from './support';

// Its writes spend nobody else's budget (#3029).
test.use({ ownPeople: { per: 'file' } });

const optionsOf = (names: readonly string[]): readonly object[] =>
  names.map((name) => ({ id: messageId(wallClock()), name, tone: 'blue' }));

/** Each field whose value opens an editor: a menu of options, one found by typing, and the rest of the kinds. */
const FIELDS = [
  { name: 'Aşama', kind: 'select', options: optionsOf(['Yeşil', 'Kırmızı']) },
  {
    name: 'Bölge',
    kind: 'select',
    options: optionsOf(Array.from({ length: 12 }, (_, at) => `Bölge ${String(at + 1)}`)),
  },
  { name: 'Etiketler', kind: 'multi_select', options: optionsOf(['Depo', 'Saha']) },
  { name: 'Teslim günü', kind: 'date' },
  { name: 'Sorumlu', kind: 'person' },
  { name: 'Not', kind: 'text' },
] as const;

test('a field’s editor closed in the panel gives the focus back to its value', async ({
  page,
  signIn,
  api,
  tenant,
}, info) => {
  const owner = api('dogancan');
  const made = await makeProject(
    owner,
    { id: tenant.workspaceId, slug: tenant.slug },
    uniqueName('Alanlı depo'),
    { leadId: tenant.userIds.dogancan },
  );
  for (const field of FIELDS)
    await owner.post(`/api/workspaces/${tenant.workspaceId}/projects/${made.detail.id}/fields`, {
      id: messageId(wallClock()),
      ...field,
    });
  const item = await addItem(owner, tenant.workspaceId, made.detail.id, 'Rampa ölçümü');
  await signIn();
  await page.goto(`${made.path}?item=${item.id}`);
  const panel = page.locator('[data-item-panel]');
  const editor = page.locator('[data-cell-editor]');

  for (const { name, kind } of FIELDS) {
    const value = panel.getByRole('button', { name: new RegExp(`^${name}:`) });
    // Tab walks on inside a day picker, whose days, field and choices are stops of their own.
    for (const key of kind === 'date' ? ['Escape'] : ['Escape', 'Tab']) {
      await value.press('Enter');
      await expect(editor, `${name} opens`).toBeVisible();
      await expect(value).not.toBeFocused();
      await page.keyboard.press(key);
      await expect(editor, `${name} closes on ${key}`).toHaveCount(0);
      await expect(value, `${name} after ${key}`).toBeFocused();
    }
  }

  // A choice made by the pointer, and one by its key.
  const stage = panel.getByRole('button', { name: /^Aşama:/ });
  await stage.click();
  await page.getByRole('menuitemradio', { name: 'Kırmızı' }).click();
  await expect(stage).toHaveAccessibleName('Aşama: Kırmızı');
  await expect(stage).toBeFocused();
  await stage.press('Enter');
  await expect(editor).toBeVisible();
  await page.keyboard.press('1');
  await expect(stage).toHaveAccessibleName('Aşama: Yeşil');
  await expect(stage).toBeFocused();

  // Edit options… hands the keyboard to the field's dialog, which keeps it.
  await stage.press('Enter');
  await page.getByRole('menuitem', { name: 'Edit options…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit field' });
  await expect(dialog).toBeVisible();
  await expect(editor).toHaveCount(0);
  await expect
    .poll(() => dialog.evaluate((one) => one.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(stage).toBeFocused();

  // From there the keyboard is in the panel: Tab goes on to the next field's value, and Escape closes the panel.
  if (onEngine(info, 'webkit')) {
    info.annotations.push({ type: 'keyboard-platform', description: WEBKIT_TAB });
  } else {
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: /^Bölge:/ })).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});
