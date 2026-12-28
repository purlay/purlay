/**
 * Has the browser server print every load WebKit cancelled or failed by itself (`node --import`, `.github/actions/browsers`).
 *
 * The engine says so in one message, `Playwright.provisionalLoadFailed`, and Playwright drops it when the page had not yet
 * changed process: the navigation then waits for its time limit with no cause (#1368). Playwright's own protocol log would hold
 * it among every other message, each written out whole, which a shard has no time for. So the one message is picked out where
 * messages are read. It carries ids and the engine's words, no address; Docker keeps its time.
 *
 * JavaScript, not TypeScript: it runs under the Node of the browser image.
 */
const CANCELLED = '{"method":"Playwright.provisionalLoadFailed"';
const parse = JSON.parse;

JSON.parse = (text, reviver) => {
  if (typeof text === 'string' && text.startsWith(CANCELLED))
    process.stderr.write(`webkit ${text}\n`);
  return parse(text, reviver);
};
