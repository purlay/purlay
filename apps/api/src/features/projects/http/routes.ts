/**
 * The routes of projects (D-364, D-280): the plugin `createApp` uses for this module, at the paths its manifest lists. The
 * statuses are the handlers' own, set here as the application sets any: `201` for a made item, project, view, link, label, field or
 * option (`200` for a view, a label, a field or an option the same id made before), `204` for a deleted one.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { strictJsonBody } from '../../../ingress/http/validate';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import type { ProjectsDb } from '../schema';
import {
  getWorkItem,
  listWorkItems,
  patchWorkItem,
  postWorkItem,
  removeWorkItem,
} from './handlers';
import {
  getFollow,
  listComments,
  patchComment,
  postComment,
  putFollow,
  removeComment,
} from './comments';
import {
  DASHBOARD_CACHE_CONTROL,
  getProjectDashboard,
  getProjectDashboardItems,
} from './dashboard';
import { getProjectEvents } from './events';
import {
  getIdea,
  getIdeaSummary,
  getSimilarIdeas,
  listIdeas,
  patchIdea,
  postIdea,
  postIdeaConvert,
  postIdeaDecision,
  postIdeaMerge,
  postIdeaNote,
  postIdeaReconsider,
  postIdeaUndo,
  putIdeaMark,
  putIdeaScore,
  putIdeaSeen,
  removeIdea,
} from './ideas';
import {
  listAllItems,
  listMyWork,
  listMyWorkItems,
  putMyWorkPlacement,
  putMyWorkPlacements,
  removeMyWorkPlacement,
} from './my-work';
import {
  patchField,
  patchFieldOption,
  postField,
  postFieldOption,
  putFieldOptionOrder,
  putFieldOrder,
  removeField,
  removeFieldOption,
} from './fields';
import { itemReminderRoutes } from './item-reminders';
import { itemBatchRoutes } from './item-batch';
import { itemCopyRoutes } from './item-copy';
import { itemRepeatRoutes } from './item-repeats';
import { itemTemplateRoutes } from './item-templates';
import { patchLabel, postLabel, putLabelOrder, removeLabel } from './labels';
import { getWorkItemLinks, postWorkItemLink, removeWorkItemLink } from './links';
import {
  getWorkItemGitHub,
  postWorkItemGitHubIssue,
  postWorkItemGitHubLink,
  STATUS_OF_OUTCOME,
} from './work-item-github';
import { getItemMentions, getReferenceCandidates, getReferencedItems } from './references';
import { getProjectOverview, OVERVIEW_CACHE_CONTROL } from './overview';
import { snapshotRoutes } from './snapshot';
import { manyItemsRoutes } from './many';
import { trashRoutes } from './trash';
import { workspaceViewRoutes } from './workspace-views';
import {
  getProjectViews,
  patchSavedView,
  postSavedView,
  postSavedViewCopy,
  putProjectViewDefault,
  putSavedViewOrder,
  putSavedViewShared,
  removeSavedView,
  VIEWS_CACHE_CONTROL,
} from './saved-views';
import {
  getProject,
  listProjects,
  patchProject,
  postProject,
  putProjectStatuses,
  putProjectTypes,
  removeProject,
} from './projects';

export const projectsRoutes = (context: ModuleRouteDependencies<ProjectsDb>): AnyElysia =>
  new Elysia()
    // Every body here is JSON a person wrote: one that is not UTF-8 is refused, not stored with its bytes replaced.
    .onParse(strictJsonBody)
    .get(
      '/api/workspaces/:workspaceId/work-items',
      async ({ request, params }) => await listWorkItems(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/work-items', async ({ request, params, body, set }) => {
      const { item, made } = await postWorkItem(context, request, params.workspaceId, body);
      set.status = made ? 201 : 200;
      return item;
    })
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params }) =>
        await getWorkItem(context, request, params.workspaceId, params.itemId),
    )
    .patch(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params, body }) =>
        await patchWorkItem(context, request, params.workspaceId, params.itemId, body),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/comments',
      async ({ request, params }) =>
        await listComments(context, request, params.workspaceId, params.itemId),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/comments',
      async ({ request, params, body, set }) => {
        const comment = await postComment(
          context,
          request,
          params.workspaceId,
          params.itemId,
          body,
        );
        set.status = 201;
        return comment;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/work-item-comments/:commentId',
      async ({ request, params, body }) =>
        await patchComment(context, request, params.workspaceId, params.commentId, body),
    )
    .delete(
      '/api/workspaces/:workspaceId/work-item-comments/:commentId',
      async ({ request, params, set }) => {
        await removeComment(context, request, params.workspaceId, params.commentId);
        set.status = 204;
        return null;
      },
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/mentions',
      async ({ request, params }) =>
        await getItemMentions(context, request, params.workspaceId, params.itemId),
    )
    .get(
      '/api/workspaces/:workspaceId/work-item-references',
      async ({ request, params }) => await getReferencedItems(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/work-item-reference-candidates',
      async ({ request, params }) =>
        await getReferenceCandidates(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/links',
      async ({ request, params }) =>
        await getWorkItemLinks(context, request, params.workspaceId, params.itemId),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/links',
      async ({ request, params, body, set }) => {
        const link = await postWorkItemLink(
          context,
          request,
          params.workspaceId,
          params.itemId,
          body,
        );
        set.status = 201;
        return link;
      },
    )
    .delete(
      '/api/workspaces/:workspaceId/work-item-links/:linkId',
      async ({ request, params, set }) => {
        await removeWorkItemLink(context, request, params.workspaceId, params.linkId);
        set.status = 204;
        return null;
      },
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await getFollow(context, request, params.workspaceId, params.itemId),
    )
    .put(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await putFollow(context, request, params.workspaceId, params.itemId, true),
    )
    .delete(
      '/api/workspaces/:workspaceId/work-items/:itemId/follow',
      async ({ request, params }) =>
        await putFollow(context, request, params.workspaceId, params.itemId, false),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/github',
      async ({ request, params }) =>
        await getWorkItemGitHub(context, request, params.workspaceId, params.itemId),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/github',
      async ({ request, params, body, set }) => {
        const outcome = await postWorkItemGitHubIssue(
          context,
          request,
          params.workspaceId,
          params.itemId,
          body,
        );
        set.status = STATUS_OF_OUTCOME[outcome.status];
        return outcome;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/github/link',
      async ({ request, params, body, set }) => {
        const { link, created } = await postWorkItemGitHubLink(
          context,
          request,
          params.workspaceId,
          params.itemId,
          body,
        );
        set.status = created ? 201 : 200;
        return link;
      },
    )
    .delete(
      '/api/workspaces/:workspaceId/work-items/:itemId',
      async ({ request, params }) =>
        await removeWorkItem(context, request, params.workspaceId, params.itemId),
    )
    .get(
      '/api/workspaces/:workspaceId/projects',
      async ({ request, params }) => await listProjects(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/projects', async ({ request, params, body, set }) => {
      const { project, made } = await postProject(context, request, params.workspaceId, body);
      set.status = made ? 201 : 200;
      return project;
    })
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params }) =>
        await getProject(context, request, params.workspaceId, params.projectId),
    )
    .get(
      '/api/workspaces/:workspaceId/projects/:projectId/views',
      async ({ request, params, set }) => {
        const answer = await getProjectViews(
          context,
          request,
          params.workspaceId,
          params.projectId,
        );
        set.headers.etag = answer.etag;
        set.headers['cache-control'] = VIEWS_CACHE_CONTROL;
        set.status = answer.status;
        return answer.status === 304 ? null : answer.body;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/views',
      async ({ request, params, body, set }) => {
        const { view, made } = await postSavedView(
          context,
          request,
          params.workspaceId,
          params.projectId,
          body,
        );
        set.status = made ? 201 : 200;
        return view;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/views/order',
      async ({ request, params, body }) =>
        await putSavedViewOrder(context, request, params.workspaceId, params.projectId, body),
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/views/default',
      async ({ request, params, body }) =>
        await putProjectViewDefault(context, request, params.workspaceId, params.projectId, body),
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/views/:viewId',
      async ({ request, params, body }) =>
        await patchSavedView(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.viewId,
          body,
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/views/:viewId',
      async ({ request, params, set }) => {
        await removeSavedView(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.viewId,
        );
        set.status = 204;
        return null;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/views/:viewId/duplicate',
      async ({ request, params, body, set }) => {
        const { view, made } = await postSavedViewCopy(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.viewId,
          body,
        );
        set.status = made ? 201 : 200;
        return view;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/views/:viewId/shared',
      async ({ request, params }) =>
        await putSavedViewShared(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.viewId,
          true,
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/views/:viewId/shared',
      async ({ request, params }) =>
        await putSavedViewShared(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.viewId,
          false,
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/labels',
      async ({ request, params, body, set }) => {
        const { label, made } = await postLabel(
          context,
          request,
          params.workspaceId,
          params.projectId,
          body,
        );
        set.status = made ? 201 : 200;
        return label;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/labels/order',
      async ({ request, params, body }) =>
        await putLabelOrder(context, request, params.workspaceId, params.projectId, body),
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/labels/:labelId',
      async ({ request, params, body }) =>
        await patchLabel(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.labelId,
          body,
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/labels/:labelId',
      async ({ request, params, set }) => {
        await removeLabel(context, request, params.workspaceId, params.projectId, params.labelId);
        set.status = 204;
      },
    )
    // A project's own fields and their options (D-457): its lead's, an owner's or an admin's.
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/fields',
      async ({ request, params, body, set }) => {
        const { value, made } = await postField(
          context,
          request,
          params.workspaceId,
          params.projectId,
          body,
        );
        set.status = made ? 201 : 200;
        return value;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/order',
      async ({ request, params, body }) =>
        await putFieldOrder(context, request, params.workspaceId, params.projectId, body),
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId',
      async ({ request, params, body }) =>
        await patchField(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.fieldId,
          body,
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId',
      async ({ request, params, set }) => {
        await removeField(context, request, params.workspaceId, params.projectId, params.fieldId);
        set.status = 204;
        return null;
      },
    )
    .post(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId/options',
      async ({ request, params, body, set }) => {
        const { value, made } = await postFieldOption(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.fieldId,
          body,
        );
        set.status = made ? 201 : 200;
        return value;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId/options/order',
      async ({ request, params, body }) =>
        await putFieldOptionOrder(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.fieldId,
          body,
        ),
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId/options/:optionId',
      async ({ request, params, body }) =>
        await patchFieldOption(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.fieldId,
          params.optionId,
          body,
        ),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId/fields/:fieldId/options/:optionId',
      async ({ request, params, set }) => {
        await removeFieldOption(
          context,
          request,
          params.workspaceId,
          params.projectId,
          params.fieldId,
          params.optionId,
        );
        set.status = 204;
        return null;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params, body }) =>
        await patchProject(context, request, params.workspaceId, params.projectId, body),
    )
    .delete(
      '/api/workspaces/:workspaceId/projects/:projectId',
      async ({ request, params, set }) => {
        await removeProject(context, request, params.workspaceId, params.projectId);
        set.status = 204;
        return null;
      },
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/types',
      async ({ request, params, body }) =>
        await putProjectTypes(context, request, params.workspaceId, params.projectId, body),
    )
    .put(
      '/api/workspaces/:workspaceId/projects/:projectId/statuses',
      async ({ request, params, body }) =>
        await putProjectStatuses(context, request, params.workspaceId, params.projectId, body),
    )
    .get('/api/workspaces/:workspaceId/project-overview', async ({ request, params, set }) => {
      const answer = await getProjectOverview(context, request, params.workspaceId);
      set.headers.etag = answer.etag;
      set.headers['cache-control'] = OVERVIEW_CACHE_CONTROL;
      set.status = answer.status;
      return answer.status === 304 ? null : answer.body;
    })
    .get('/api/workspaces/:workspaceId/project-dashboard', async ({ request, params, set }) => {
      const answer = await getProjectDashboard(context, request, params.workspaceId);
      set.headers.etag = answer.etag;
      set.headers['cache-control'] = DASHBOARD_CACHE_CONTROL;
      set.status = answer.status;
      return answer.status === 304 ? null : answer.body;
    })
    .get(
      '/api/workspaces/:workspaceId/project-dashboard/items',
      async ({ request, params }) =>
        await getProjectDashboardItems(context, request, params.workspaceId),
    )
    .get('/api/workspaces/:workspaceId/project-events', async ({ request, params, set }) => {
      const answer = await getProjectEvents(context, request, params.workspaceId);
      set.headers.etag = answer.etag;
      set.headers['cache-control'] = DASHBOARD_CACHE_CONTROL;
      set.status = answer.status;
      return answer.status === 304 ? null : answer.body;
    })
    .get(
      '/api/workspaces/:workspaceId/my-work',
      async ({ request, params }) => await listMyWork(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/all-items',
      async ({ request, params }) => await listAllItems(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/my-work/items',
      async ({ request, params }) => await listMyWorkItems(context, request, params.workspaceId),
    )
    .put(
      '/api/workspaces/:workspaceId/my-work/placements',
      async ({ request, params, body }) =>
        await putMyWorkPlacements(context, request, params.workspaceId, body),
    )
    .put(
      '/api/workspaces/:workspaceId/my-work/placements/:itemId',
      async ({ request, params, body }) =>
        await putMyWorkPlacement(context, request, params.workspaceId, params.itemId, body),
    )
    .delete(
      '/api/workspaces/:workspaceId/my-work/placements/:itemId',
      async ({ request, params, set }) => {
        await removeMyWorkPlacement(context, request, params.workspaceId, params.itemId);
        set.status = 204;
        return null;
      },
    )
    // Fikirler, a place of projects (D-450): a page of a view, the rail's count, one idea by its id or its key, a capture.
    .get(
      '/api/workspaces/:workspaceId/ideas',
      async ({ request, params }) => await listIdeas(context, request, params.workspaceId),
    )
    .post('/api/workspaces/:workspaceId/ideas', async ({ request, params, body, set }) => {
      const { idea, made } = await postIdea(context, request, params.workspaceId, body);
      set.status = made ? 201 : 200;
      return idea;
    })
    .get(
      '/api/workspaces/:workspaceId/ideas/summary',
      async ({ request, params }) => await getIdeaSummary(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/ideas/similar',
      async ({ request, params }) => await getSimilarIdeas(context, request, params.workspaceId),
    )
    .get(
      '/api/workspaces/:workspaceId/ideas/:ideaId',
      async ({ request, params }) =>
        await getIdea(context, request, params.workspaceId, params.ideaId),
    )
    // Its author while it is new, or an owner or an admin: an edit, and a delete for real (D-450 §2).
    .patch(
      '/api/workspaces/:workspaceId/ideas/:ideaId',
      async ({ request, params, body }) =>
        await patchIdea(context, request, params.workspaceId, params.ideaId, body),
    )
    .delete('/api/workspaces/:workspaceId/ideas/:ideaId', async ({ request, params, set }) => {
      await removeIdea(context, request, params.workspaceId, params.ideaId);
      set.status = 204;
      return null;
    })
    // A person's own marks on an idea: `204` whether or not the mark was there.
    .put('/api/workspaces/:workspaceId/ideas/:ideaId/vote', async ({ request, params, set }) => {
      await putIdeaMark(context, request, params.workspaceId, params.ideaId, 'vote', true);
      set.status = 204;
      return null;
    })
    .delete('/api/workspaces/:workspaceId/ideas/:ideaId/vote', async ({ request, params, set }) => {
      await putIdeaMark(context, request, params.workspaceId, params.ideaId, 'vote', false);
      set.status = 204;
      return null;
    })
    .put('/api/workspaces/:workspaceId/ideas/:ideaId/follow', async ({ request, params, set }) => {
      await putIdeaMark(context, request, params.workspaceId, params.ideaId, 'follow', true);
      set.status = 204;
      return null;
    })
    .delete(
      '/api/workspaces/:workspaceId/ideas/:ideaId/follow',
      async ({ request, params, set }) => {
        await putIdeaMark(context, request, params.workspaceId, params.ideaId, 'follow', false);
        set.status = 204;
        return null;
      },
    )
    .put('/api/workspaces/:workspaceId/ideas/:ideaId/seen', async ({ request, params, set }) => {
      await putIdeaSeen(context, request, params.workspaceId, params.ideaId);
      set.status = 204;
      return null;
    })
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/notes',
      async ({ request, params, body, set }) => {
        const { note, made } = await postIdeaNote(
          context,
          request,
          params.workspaceId,
          params.ideaId,
          body,
        );
        set.status = made ? 201 : 200;
        return note;
      },
    )
    // The shared score (any member), and what owners and admins do: decide, bring a Sonra back, merge, undo (D-450).
    .put(
      '/api/workspaces/:workspaceId/ideas/:ideaId/score',
      async ({ request, params, body }) =>
        await putIdeaScore(context, request, params.workspaceId, params.ideaId, body),
    )
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/decision',
      async ({ request, params, body }) =>
        await postIdeaDecision(context, request, params.workspaceId, params.ideaId, body),
    )
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/reconsider',
      async ({ request, params }) =>
        await postIdeaReconsider(context, request, params.workspaceId, params.ideaId),
    )
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/merge',
      async ({ request, params, body }) =>
        await postIdeaMerge(context, request, params.workspaceId, params.ideaId, body),
    )
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/undo',
      async ({ request, params, body }) =>
        await postIdeaUndo(context, request, params.workspaceId, params.ideaId, body),
    )
    // An idea decided Yap becomes work, once (D-450 §11): `201` made, `200` the same request made it before.
    .post(
      '/api/workspaces/:workspaceId/ideas/:ideaId/convert',
      async ({ request, params, body, set }) => {
        const { converted, made } = await postIdeaConvert(
          context,
          request,
          params.workspaceId,
          params.ideaId,
          body,
        );
        set.status = made ? 201 : 200;
        return converted;
      },
    )
    // Last: what a plugin is typed as says nothing of the routes after it.
    .use(snapshotRoutes(context))
    .use(manyItemsRoutes(context))
    .use(trashRoutes(context))
    .use(itemTemplateRoutes(context))
    .use(itemRepeatRoutes(context))
    .use(itemBatchRoutes(context))
    .use(itemCopyRoutes(context))
    .use(itemReminderRoutes(context))
    .use(workspaceViewRoutes(context));
