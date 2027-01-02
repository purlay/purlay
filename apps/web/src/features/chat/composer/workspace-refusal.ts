/**
 * What a workspace that refuses its person says. Somebody no longer in it is told that it does not exist (404, never 403):
 * taken out of it, or it was deleted. The same bytes would be refused the same way.
 */
export const WORKSPACE_REFUSALS = {
  WORKSPACE_ACCESS_REQUIRED: 'failure.workspaceAccess',
  WORKSPACE_NOT_FOUND: 'upload.why.notInWorkspace',
  WORKSPACE_SUSPENDED: 'failure.workspaceSuspended',
} as const;
