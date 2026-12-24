/** The files the browser's measuring tests write, read: a number in one, and the test that wrote it. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** What is in `value` at this path, or `undefined`. */
export const dig = (value: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (inside, key) =>
      typeof inside === 'object' && inside !== null
        ? (inside as Record<string, unknown>)[key]
        : undefined,
    value,
  );

/** The content of a JSON file, or `undefined` where there is no such file. */
export const readJson = async (file: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

/** The test that wrote `file`, by its full title, as the browser tests keep it beside the numbers (`record`, `support.ts`). */
export const testOf = async (folder: string, file: string, project: string): Promise<string> => {
  const name = `${file}-${project}.test.txt`;
  try {
    return (await readFile(join(folder, name), 'utf8')).trim();
  } catch (error) {
    throw new Error(`${name} does not say which test measured it`, { cause: error });
  }
};
