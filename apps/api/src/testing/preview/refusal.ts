/**
 * Where the preview seed may run. It makes people with live sessions and its harness hands their cookies to a browser that never
 * signs in, so a production process, or a `DATABASE_URL` that names a database somebody works in, is refused before anything is
 * opened: the name is checked, as the demo seed checks it (`assertDemoDatabase`), and the environment too.
 */
import { assertDemoDatabase } from '../../cli/demo-seed';

/** Why the preview may not be seeded here, or `null` when it may. */
export const previewRefusal = (environment: {
  readonly nodeEnv: string | undefined;
  readonly databaseUrl: string | undefined;
}): string | null => {
  if (environment.nodeEnv === 'production') {
    return 'refusing to seed the preview: NODE_ENV is production';
  }
  if (environment.databaseUrl === undefined) {
    return 'refusing to seed the preview: DATABASE_URL names no database';
  }
  try {
    assertDemoDatabase(environment.databaseUrl);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};
