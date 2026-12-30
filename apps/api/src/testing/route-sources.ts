/**
 * The source the application's routes are written in: `ingress/http/app.ts`, the core's route groups in `ingress/http/routes/` and, for each module that keeps its HTTP in its own
 * folder (D-280), the production files of `features/<id>/http/`. The tests that read the routes as text — the endpoint table,
 * the ownership of each path — read it through here, so a route is found where it is registered.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

const API_SOURCE = resolve(import.meta.dir, '..');
const REPOSITORY = resolve(API_SOURCE, '../../..');

/** The files of a module's HTTP folder, absolute, tests left out; none where it has no folder. */
export const httpFolderFiles = (id: string): string[] => {
  const folder = join(API_SOURCE, 'features', id, 'http');
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map((file) => join(folder, file))
    .sort();
};

/** The files the core registers its own routes in: `app.ts` composes, and each file of `routes/` is a group of them. */
export const coreRouteFiles = (): string[] => {
  const groups = join(API_SOURCE, 'ingress', 'http', 'routes');
  return [
    join(API_SOURCE, 'ingress', 'http', 'app.ts'),
    ...readdirSync(groups)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .sort()
      .map((file) => join(groups, file)),
  ];
};

/** Every file a route of the application is registered in. */
export const routeSourceFiles = (): string[] => [
  ...coreRouteFiles(),
  ...readdirSync(join(API_SOURCE, 'features'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => httpFolderFiles(entry.name)),
];

/** A route as the application registers it, and where. */
export interface ServedRoute {
  /** `METHOD /path`. */
  readonly route: string;
  /** `file:line`, the file from the repository's root. */
  readonly at: string;
}

export interface RouteReading {
  readonly routes: readonly ServedRoute[];
  /** The places that register something this cannot name: a path that is not written there, or a call that takes any method. */
  readonly unread: readonly string[];
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
/** What else a plugin registers paths by; the socket's `ws` is no request. */
const OTHER_WAYS = new Set(['all', 'route', 'mount', 'group', 'head', 'options']);

/** Whether a chain of calls begins at `new Elysia()`. */
const isPluginChain = (node: ts.Expression): boolean => {
  let link = node;
  while (ts.isCallExpression(link) || ts.isPropertyAccessExpression(link)) link = link.expression;
  return ts.isNewExpression(link) && link.expression.getText() === 'Elysia';
};

/** What a source registers, read with the compiler's parser: a path in a comment is no route, and one on any line is. */
export const routesIn = (text: string, file: string): RouteReading => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const routes: ServedRoute[] = [];
  const unread: string[] = [];
  const placeOf = (node: ts.Node): string =>
    `${file}:${String(source.getLineAndCharacterOfPosition(node.getStart()).line + 1)}`;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression } = node.expression;
      const [path] = node.arguments;
      if (METHODS.has(name.text) && path !== undefined) {
        if (ts.isStringLiteralLike(path) && /^[/*]/.test(path.text))
          routes.push({ route: `${name.text.toUpperCase()} ${path.text}`, at: placeOf(name) });
        else if (isPluginChain(expression)) unread.push(placeOf(name));
      } else if (OTHER_WAYS.has(name.text) && isPluginChain(expression)) unread.push(placeOf(name));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { routes, unread };
};

/** Every route the application registers. */
export const servedRoutes = (): RouteReading => {
  const readings = routeSourceFiles().map((file) =>
    routesIn(readFileSync(file, 'utf8'), relative(REPOSITORY, file).replaceAll('\\', '/')),
  );
  return {
    routes: readings.flatMap(({ routes }) => routes),
    unread: readings.flatMap(({ unread }) => unread),
  };
};
