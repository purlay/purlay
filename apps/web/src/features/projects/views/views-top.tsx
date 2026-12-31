/** What stands over a view: the views' bar, the toolbar and the view's unsaved changes, drawn alike while the project loads and once it has. */
import type { ScreenViews } from '../use-screen-views';
import { ViewKeepsMore, ViewsEmptyHint } from './add-view-menu';
import { ChangedCluster, ViewBar } from './view-bar';

export const ViewsTop = ({
  views: { bar, emptyHint, keepsMore, changes },
  toolbar,
}: {
  readonly views: Pick<ScreenViews, 'bar' | 'emptyHint' | 'keepsMore' | 'changes'>;
  readonly toolbar: React.ReactNode;
}): React.JSX.Element => (
  <>
    <ViewBar {...bar} />
    {emptyHint ? <ViewsEmptyHint /> : null}
    {keepsMore ? <ViewKeepsMore /> : null}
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
