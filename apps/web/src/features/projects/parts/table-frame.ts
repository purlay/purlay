/**
 * The surfaces work sits on (D-390, "less white"): the page takes a tint and what you work on rises from it, white, with an
 * edge of its own and the container's shadow. A table of work is such a container, its column names on a band near the
 * page's tone. The List's tree, My work and the Overview's table use them, the summary strip and the List's stages the
 * container alone. A group's heading as a shelf on the page's tone (`table-group`) comes with the List's grid, which sets
 * the heading rows' heights; today's headings carry the space between groups, which a tint would fill.
 */
export const RAISED_CONTAINER =
  'rounded-xl border-hairline border-edge-container bg-table-surface shadow-container';

export const TABLE_FRAME = `overflow-clip ${RAISED_CONTAINER}`;

/** The band a table's column names sit on, over the firmer rule that closes it. */
export const TABLE_HEAD = 'border-b-hairline border-edge-strong bg-table-head';

/** The same band closing a table at its foot, over the firmer rule that opens it: the List's totals (D-445). */
export const TABLE_HEAD_ABOVE = 'border-t-hairline border-edge-strong bg-table-head';
