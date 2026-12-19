import { describe, expect, test } from 'bun:test';
import { GITHUB_TOKEN_PATTERN, SetGitHubTokenRequest } from './api';
import { GITHUB_ISSUE_TITLE_MAX, GitHubWorkLink } from './models';
import { SHARED_SEARCH_MAX, SharedQuery } from './shared-content';

describe('the limits the web and the API both hold', () => {
  test('a GitHub token is checked against the one exported pattern', () => {
    expect(SetGitHubTokenRequest.properties.token.pattern).toBe(GITHUB_TOKEN_PATTERN);
    const token = new RegExp(GITHUB_TOKEN_PATTERN);
    expect(token.test('ghp_abc123')).toBe(true);
    expect(token.test('has space')).toBe(false);
  });

  test('the shared search text and the GitHub titles are bounded by their named constants', () => {
    expect(SharedQuery.properties.q.maxLength).toBe(SHARED_SEARCH_MAX);
    expect(GitHubWorkLink.properties.title.maxLength).toBe(GITHUB_ISSUE_TITLE_MAX);
  });
});
