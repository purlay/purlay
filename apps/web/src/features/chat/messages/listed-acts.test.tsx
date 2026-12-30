/** A message's acts as the palette lists them (D-536): only what can be chosen now. */
import { installDom } from '../../../testing/dom';
import { describe, expect, test } from 'bun:test';
import { renderApp } from '../../../testing/render';
import { MenuItem } from '../../../ui/menu';
import { askForActs, ListedActs, useListedActs } from './listed-acts';

installDom();

const Listed = (): React.JSX.Element => (
  <ul>
    {useListedActs().acts.map((act) => (
      <li key={act.id}>{act.label}</li>
    ))}
  </ul>
);

describe('the acts written down for the palette', () => {
  test('one that is off, or has a reason it cannot be chosen, is not offered (#3011)', async () => {
    askForActs({ rowKey: 'row', selected: null });
    const nothing = (): void => undefined;
    const view = await renderApp(
      <>
        <ListedActs rowKey="row" subject="Message">
          <MenuItem onSelect={nothing}>Copy</MenuItem>
          <MenuItem disabled onSelect={nothing}>
            Edit
          </MenuItem>
          <MenuItem reason="Not yet verified" onSelect={nothing}>
            Grant
          </MenuItem>
        </ListedActs>
        <Listed />
      </>,
    );
    expect(view.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Copy']);
    askForActs(null);
    view.unmount();
  });
});
