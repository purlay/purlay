/**
 * Who makes an account without a request of the sign-in library: the setup, a company's directory and an administrator's
 * link (D-503), and nothing else. Such an account passes the invitation an invite-only server asks for, so a new caller is
 * weighed here first.
 */
import { join } from 'node:path';
import { expect, test } from 'bun:test';

const SOURCES = join(import.meta.dir, '..', '..');

const filesWith = async (words: RegExp): Promise<string[]> => {
  const found: string[] = [];
  for await (const file of new Bun.Glob('**/*.ts').scan(SOURCES)) {
    if (file.endsWith('.test.ts') || file.startsWith('testing/')) continue;
    if (words.test(await Bun.file(join(SOURCES, file)).text())) found.push(file);
  }
  return found.toSorted();
};

test('accounts are made outside the library’s own requests in three places', async () => {
  expect(await filesWith(/internalAdapter\s*\.createUser\(/)).toEqual([
    'modules/auth/password-account.ts',
    'modules/workspaces/directory/native-auth.ts',
  ]);
  expect(await filesWith(/await makePasswordAccount\(/)).toEqual([
    'modules/administration/password-link-use.ts',
    'modules/setup/admin.ts',
  ]);
});
