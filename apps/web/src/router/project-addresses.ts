/**
 * The addresses that open one thing of the projects module before it has a screen of its own: `?item=` on the items with no
 * project opens that item in the panel (an item in a project, in its project's; an old `?item=` on the Overview goes on there), and
 * `?project=` on the Overview shows that project first. Spelled and read here, with nothing imported, so a module's manifest (its
 * notices' places) can name them without a cycle through the routes, which read the manifests.
 */
const ITEM_PARAM = 'item';
const COMMENT_PARAM = 'comment';
export const PROJECT_PARAM = 'project';

/** An id as the server spells one: anything else in an address is not asked for. */
const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The place that opens one work item, relative to the workspace, as a notice and a push spell a place. */
export const itemPath = (itemId: string): string =>
  `projects/none?${ITEM_PARAM}=${encodeURIComponent(itemId)}`;

const commentQuery = (commentId: string | undefined): string =>
  commentId === undefined ? '' : `&${COMMENT_PARAM}=${encodeURIComponent(commentId)}`;

/** An item's address; with a comment, the panel scrolls to it and marks it for a moment (D-395). */
export const itemHref = (slug: string, itemId: string, commentId?: string): string =>
  `/w/${slug}/${itemPath(itemId)}${commentQuery(commentId)}`;

/**
 * The Overview with one project marked and in view, relative to the workspace, as a notice spells a place (D-373's due notice:
 * its row says the new due date and the health it gives).
 */
export const projectPath = (projectId: string): string =>
  `projects?${PROJECT_PARAM}=${encodeURIComponent(projectId)}`;

/** The open idea's id in Fikirler's address: the one place it is spelt. */
export const IDEA_PARAM = 'idea';

/**
 * One idea of Fikirler (D-450), relative to the workspace, as a notice spells a place: Fikirler with the idea open in its
 * panel (`features/projects/ideas/ideas-model.ts` reads `?idea=`).
 */
export const ideaPath = (ideaId: string): string =>
  `projects/ideas?${IDEA_PARAM}=${encodeURIComponent(ideaId)}`;

/**
 * The project the items in no project are drawn as (`features/projects/no-project.ts`): never a server's id. Its item's link
 * is the place for those items, not a project's.
 */
export const NO_PROJECT_ID = '00000000-0000-4000-8000-000000000000';

/** A project's screen with one of its items open in the panel; with a comment, the panel scrolls to it (D-395). */
export const projectItemHref = (
  slug: string,
  projectId: string,
  itemId: string,
  commentId?: string,
): string =>
  projectId === NO_PROJECT_ID
    ? itemHref(slug, itemId, commentId)
    : `/w/${slug}/projects/p/${encodeURIComponent(projectId)}?${ITEM_PARAM}=${encodeURIComponent(itemId)}${commentQuery(commentId)}`;

/** A project's own screen (D-366). */
export const projectHref = (slug: string, projectId: string): string =>
  `/w/${slug}/projects/p/${encodeURIComponent(projectId)}`;

const idIn = (search: string, param: string): string | null => {
  const value = new URLSearchParams(search).get(param);
  return value !== null && ID_SHAPE.test(value) ? value : null;
};

/** The item an address opens, or null; anything that is not an id is not asked for. */
export const itemInSearch = (search: string): string | null => idIn(search, ITEM_PARAM);

/** The comment an address asks the open item's panel to scroll to, or null. */
export const commentInSearch = (search: string): string | null => idIn(search, COMMENT_PARAM);

const without = (search: string, param: string): string => {
  const params = new URLSearchParams(search);
  params.delete(param);
  const rest = params.toString();
  return rest === '' ? '' : `?${rest}`;
};

/** The same address without its comment: what the address becomes once the comment is shown. */
export const withoutComment = (search: string): string => without(search, COMMENT_PARAM);

/** The same address without its item: what the address becomes once the item has left the project. */
export const withoutItem = (search: string): string => without(search, ITEM_PARAM);

/** The project an address opens, or null. */
export const projectInSearch = (search: string): string | null => idIn(search, PROJECT_PARAM);

/** An item's place on a page: the items with no project's, or a project's own screen. */
const ITEM_PLACE = /^\/w\/([^/]+)\/projects\/(?:none|p\/[^/]+)$/;

/**
 * The item a pasted address opens in the workspace `slug` on this site (`origin`), or null for anything else: another
 * workspace, another site, another page, or more words than the address (D-393: a pasted item's link becomes its chip).
 */
export const itemIdOfAddress = (words: string, slug: string, origin: string): string | null => {
  const text = words.trim();
  if (/\s/.test(text)) return null;
  let address: URL;
  try {
    address = new URL(text);
  } catch {
    return null;
  }
  if (address.origin !== origin) return null;
  const place = ITEM_PLACE.exec(address.pathname);
  if (place?.[1] !== encodeURIComponent(slug)) return null;
  const id = address.searchParams.get(ITEM_PARAM) ?? '';
  return ID_SHAPE.test(id) ? id.toLowerCase() : null;
};
