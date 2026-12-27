/** What stands over a view: the views' bar, the toolbar and the view's unsaved changes, drawn alike while the project loads and once it has. */
import { ViewsEmptyHint } from './add-view-menu';
import type { ViewBarModel } from './use-view-bar';
import { ChangedCluster, ViewBar } from './view-bar';

export const ViewsTop = ({
  views: { bar, emptyHint, changes },
  toolbar,
}: {
  readonly views: Pick<ViewBarModel, 'bar' | 'emptyHint' | 'changes'>;
  readonly toolbar: React.ReactNode;
}): React.JSX.Element => (
  <>
    <ViewBar {...bar} />
    {emptyHint ? <ViewsEmptyHint /> : null}
    {toolbar}
    {changes === null ? null : (
      // On a phone Modified · Reset · Save view have a line of their own under the controls (views spec §2).
      <ChangedCluster
        changes={changes}
        tight={false}
        className="mt-2 mb-0 ml-0 self-start phone:hidden"
      />
    )}
  </>
);
