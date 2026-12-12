/**
 * The addresses that open one thing of the projects module before it has a screen of its own: `?item=` on the items with no
 * project opens that item in the panel (an item in a project, in its project's), and `?project=` on the Overview shows that project first. Spelled
 * and read here, with nothing imported, so a module's manifest (its notices' places) can name them without a cycle through the
 * routes, which read the manifests.
 */
const ITEM_PARAM = 'item';
export const PROJECT_PARAM = 'project';

/** An id as the server spells one: anything else in an address is not asked for. */
const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The place that opens one work item, relative to the workspace, as a notice and a push spell a place. */
export const itemPath = (itemId: string): string =>
  `projects/none?${ITEM_PARAM}=${encodeURIComponent(itemId)}`;

export const itemHref = (slug: string, itemId: string): string => `/w/${slug}/${itemPath(itemId)}`;

/**
 * The Overview with one project marked and in view, relative to the workspace, as a notice spells a place (D-373's due notice:
 * its row says the new due date and the health it gives).
 */
export const projectPath = (projectId: string): string =>
  `projects?${PROJECT_PARAM}=${encodeURIComponent(projectId)}`;

/**
 * The project the items in no project are drawn as (`features/projects/no-project.ts`): never a server's id. Its item's link
 * is the place for those items, not a project's.
 */
export const NO_PROJECT_ID = '00000000-0000-4000-8000-000000000000';

/** A project's screen with one of its items open in the panel. */
export const projectItemHref = (slug: string, projectId: string, itemId: string): string =>
  projectId === NO_PROJECT_ID
    ? itemHref(slug, itemId)
    : `/w/${slug}/projects/p/${encodeURIComponent(projectId)}?${ITEM_PARAM}=${encodeURIComponent(itemId)}`;

/** A project's own screen (D-366). */
export const projectHref = (slug: string, projectId: string): string =>
  `/w/${slug}/projects/p/${encodeURIComponent(projectId)}`;

const idIn = (search: string, param: string): string | null => {
  const value = new URLSearchParams(search).get(param);
  return value !== null && ID_SHAPE.test(value) ? value : null;
};

/** The item an address opens, or null; anything that is not an id is not asked for. */
export const itemInSearch = (search: string): string | null => idIn(search, ITEM_PARAM);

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
