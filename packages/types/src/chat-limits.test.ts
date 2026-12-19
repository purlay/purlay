import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { GITHUB_TOKEN_PATTERN, SetGitHubTokenRequest } from './api';
import { GITHUB_ISSUE_TITLE_MAX, GitHubWorkLink } from './models';

describe('the limits the web and the API both hold', () => {
  // The web checks a typed token with `new RegExp(GITHUB_TOKEN_PATTERN)`; the API with the schema.
  test.each([
    ['ghp_abc123', true],
    ['github_pat_11AA-bb~cc', true],
    ['has space', false],
    ['', false],
    ['tab\there', false],
    ['şifre', false],
    ['new\nline', false],
  ])('a token %p is %p to both the field’s pattern and the request schema', (token, accepted) => {
    expect(new RegExp(GITHUB_TOKEN_PATTERN).test(token)).toBe(accepted);
    expect(Value.Check(SetGitHubTokenRequest, { token })).toBe(accepted);
  });

  test('a GitHub work title may be as long as an issue title and no longer', () => {
    const title = GitHubWorkLink.properties.title;
    expect(Value.Check(title, 'x'.repeat(GITHUB_ISSUE_TITLE_MAX))).toBe(true);
    expect(Value.Check(title, 'x'.repeat(GITHUB_ISSUE_TITLE_MAX + 1))).toBe(false);
  });
});
