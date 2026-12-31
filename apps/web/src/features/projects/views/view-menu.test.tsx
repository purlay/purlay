/** A view's own menu (D-389), drawn alone: what an item hands to the bar. */
import { describe, expect, mock, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { WorkMenu } from '../parts/work-menu';
import { ViewMenu } from './view-menu';

installDom();

const nothing = (): void => undefined;

describe('a view’s menu', () => {
  test('Rename hands the bar the view to be renamed, which its own maker may', async () => {
    const rename = mock<(id: string) => void>();
    const menu = await renderApp(
      <WorkMenu label="Options" trigger={<button type="button">Options</button>}>
        <ViewMenu
          id="mine"
          view={{
            id: 'mine',
            name: 'Mine',
            kind: 'list',
            visibility: 'personal',
            createdBy: 'me',
            definition: { v: 1 },
            newer: false,
            updatedAt: '2026-12-04T10:00:00.000Z',
          }}
          defaults={undefined}
          rights={{ write: true, leads: false, me: 'me' }}
          nameOfPerson={() => null}
          pathname="/w/acme/projects/one"
          rename={rename}
          duplicate={() => Promise.resolve()}
          setDefault={nothing}
          share={nothing}
          partIds={() => ['mine']}
          move={nothing}
          remove={nothing}
        />
      </WorkMenu>,
    );
    await person().click(menu.getByRole('button', { name: 'Options' }));
    await person().click(await menu.findByRole('menuitem', { name: /^Rename/ }));
    expect(rename).toHaveBeenCalledWith('mine');
  });
});
