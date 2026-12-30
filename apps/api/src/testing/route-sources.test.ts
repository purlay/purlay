/** The routes are read from the source as the application registers them, and what cannot be read is said (D-538). */
import { describe, expect, test } from 'bun:test';
import { routesIn } from './route-sources';

const FILE = 'apps/api/src/ingress/http/routes/a.ts';

describe('the routes of a source', () => {
  test('are read with their place, on any line and by any name of the application', () => {
    const source = [
      "const plugin = new Elysia().get('/api/a', a)",
      "  .post('/api/b', b);",
      "app.delete('/api/c', c);",
      "new Elysia().patch(\n  '/api/d', d).get('*', e);",
    ].join('\n');
    expect(routesIn(source, FILE)).toEqual({
      routes: [
        { route: 'POST /api/b', at: `${FILE}:2` },
        { route: 'GET /api/a', at: `${FILE}:1` },
        { route: 'DELETE /api/c', at: `${FILE}:3` },
        { route: 'GET *', at: `${FILE}:5` },
        { route: 'PATCH /api/d', at: `${FILE}:4` },
      ],
      unread: [],
    });
  });

  test('are not what only looks like one', () => {
    const source =
      "// app.get('/api/a', a)\ncache.get('key'); headers.delete(name); items.get(); 'x';";
    expect(routesIn(source, FILE)).toEqual({ routes: [], unread: [] });
  });

  test('are told where they cannot be read: a path from elsewhere, or a call for any method', () => {
    const source = "new Elysia().get(PATH, a);\nnew Elysia()\n  .get('/b', b)\n  .all('/c', c);";
    expect(routesIn(source, FILE).unread).toEqual([`${FILE}:1`, `${FILE}:4`]);
  });
});
