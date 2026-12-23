/**
 * A list page of Chat's (Inbox, Open questions, Drafts and sent, Followed, Saved, Search, Shared, All unreads) and the core's
 * Updates: the head every page of the product has (`ui/page-head`, #2353), and under it the lists in one column the page's full
 * width (D-158, D-177). The two scroll together, at Projects' inset; on a narrow window the head is the bar and stays. A page
 * that is one of a channel's views (Open questions) keeps its head still, where the channel's header is.
 */
import type { Ref } from 'react';
import { BarredPageHead, ViewsPageHead } from '../../ui/page-head';
import { NavToggle } from './nav';

export const ListPage = ({
  title,
  titleRef,
  lede,
  count,
  actions,
  views,
  children,
}: {
  readonly title: string;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  /** One line under the title: what the page lists. */
  readonly lede?: string;
  /** Beside the name on a narrow window's bar. */
  readonly count?: React.ReactNode;
  readonly children: React.ReactNode;
} & (
  | { readonly actions?: React.ReactNode; readonly views?: never }
  /** The track of the views this page is one of, in place of actions. */
  | { readonly actions?: never; readonly views: React.ReactNode }
)): React.JSX.Element => {
  const head = { menu: <NavToggle />, title, titleRef, count, children: lede };
  const lists = (
    <div className="flex w-full flex-col gap-6 px-8 pt-5 pb-10 max-narrow:px-4 max-narrow:pt-4">
      {children}
    </div>
  );
  return views === undefined ? (
    // What takes the focus is scrolled clear of the bar that stays over the page.
    <div className="min-h-0 flex-1 overflow-y-auto bg-table-page max-narrow:scroll-pt-16">
      <BarredPageHead {...head} actions={actions} />
      {lists}
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col bg-table-page">
      <ViewsPageHead {...head} views={views} />
      <div className="min-h-0 flex-1 overflow-y-auto">{lists}</div>
    </div>
  );
};
