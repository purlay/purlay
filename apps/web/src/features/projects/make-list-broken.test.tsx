/** A list made whose place on the screen then broke: the items are there all the same, so they are said, with their Undo (D-535). */
import { afterEach, expect, test } from 'bun:test';
import type { WorkItem } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { useMakeList } from './make-list';
import { WorkToaster } from './parts/work-toast';
import { clearToasts, item, must, recordOf, settle } from './testing/project-world';

installDom();
afterEach(async () => {
  await clearToasts();
});

test('is said with its Undo, and the failure goes on to whoever asked', async () => {
  const hook: { make: ReturnType<typeof useMakeList> | null } = { make: null };
  const Asker = (): React.JSX.Element => {
    hook.make = useMakeList();
    return <WorkToaster />;
  };
  const items: WorkItem[] = [recordOf(item(41)), recordOf(item(42))];
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <Asker />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: { ...aSignedInApi(), createWorkItems: () => Promise.resolve({ items }) } },
  );
  await settle();
  const broken = new Error('not shown');
  const made = must(hook.make)([{ title: 'Bir' }, { title: 'İki' }], () => Promise.reject(broken));
  expect(await made.catch((failure: unknown) => failure)).toBe(broken);
  await settle();
  expect(view.getByText('2 items added')).toBeDefined();
  expect(view.getByRole('button', { name: 'Undo' })).toBeDefined();
  view.unmount();
});
