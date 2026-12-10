/**
 * The surfaces work sits on (D-388, "less white"): the page takes a tint and what you work on rises from it, white, with an
 * edge of its own and the container's shadow. A table of work is such a container, its column names on a band of the
 * page's tone and its groups' headings on the page's tone, so a group reads as a shelf and its rows as paper on it. The
 * List's tree, My work and the Overview's table use them, the summary strip and the List's stages the container alone.
 */
export const RAISED_CONTAINER =
  'rounded-xl border-hairline border-edge-container bg-table-surface shadow-container';

export const TABLE_FRAME = `overflow-clip ${RAISED_CONTAINER}`;

/** The band a table's column names sit on, over the firmer rule that closes it. */
export const TABLE_HEAD = 'border-b-hairline border-edge-strong bg-table-head';

/** The ground of a group's heading row. */
export const TABLE_GROUP = 'bg-table-group';
