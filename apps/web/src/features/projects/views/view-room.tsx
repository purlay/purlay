/** The room under the head where a view stands, and the leaving view's still copy over it while the new one moves in. */
import { viewRoomClasses } from '../parts/work-page';
import type { ViewMotion } from './view-motion';

export const ViewRoom = ({
  motion,
  children,
}: {
  readonly motion: ViewMotion;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className={viewRoomClasses}>
    {/* Filled by `view-motion.ts`; React never fills it. */}
    <div
      ref={motion.layer}
      data-view-layer=""
      aria-hidden="true"
      inert
      className="pointer-events-none absolute inset-x-0 top-0 z-raised"
    />
    <div ref={motion.content} data-view-content="" className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  </div>
);
