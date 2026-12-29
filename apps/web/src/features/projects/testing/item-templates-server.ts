/** A project's item templates as the server keeps them (D-516), for the tests of the screens that read and change them. */
import type {
  CreateItemTemplateRequest,
  ItemTemplate,
  ItemTemplateNode,
  ItemTemplateSummary,
  UpdateItemTemplateRequest,
  UseItemTemplateRequest,
} from '@purlay/types';
import type { ItemTemplatesApi } from '../../../data/endpoints/projects-item-templates';
import { ApiError } from '../../../data/errors';
import { IDS, WHEN } from '../../../testing/fixtures';
import { PROJECT_ID, TASK, id, item, recordOf } from './project-world';

const node = (over: Partial<ItemTemplateNode> = {}): ItemTemplateNode => ({
  key: 'n1',
  title: 'Sürüm {x}',
  typeId: TASK,
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...over,
});

/** A template of these items, the first its own; the rest stand under it unless they say otherwise. */
export const template = (
  n: number,
  name: string,
  items: readonly Partial<ItemTemplateNode>[] = [{}],
  over: Partial<ItemTemplate> = {},
): ItemTemplate => ({
  id: id(1000 + n),
  name,
  contains: false,
  itemsUnder: items.length - 1,
  createdBy: IDS.me,
  createdAt: WHEN,
  updatedAt: WHEN,
  left: [],
  definition: {
    v: 1,
    contains: over.contains ?? false,
    items: items.map((each, at) =>
      node({ key: `n${String(at + 1)}`, ...(at === 0 ? {} : { parentKey: 'n1' }), ...each }),
    ),
  },
  ...over,
});

const summaryOf = ({ definition, ...template }: ItemTemplate): ItemTemplateSummary => ({
  id: template.id,
  name: template.name,
  contains: template.contains,
  itemsUnder: definition.items.length - 1,
  createdBy: template.createdBy,
  createdAt: template.createdAt,
  updatedAt: template.updatedAt,
});

export interface ItemTemplatesServer {
  readonly api: ItemTemplatesApi;
  /** The templates as they are now, and somebody else's change of them. */
  readonly now: () => readonly ItemTemplate[];
  readonly elsewhere: (
    change: (templates: readonly ItemTemplate[]) => readonly ItemTemplate[],
  ) => void;
  readonly used: { readonly templateId: string; readonly input: UseItemTemplateRequest }[];
  readonly saved: CreateItemTemplateRequest[];
  readonly changed: UpdateItemTemplateRequest[];
  readonly orders: (readonly string[])[];
}

/** `refuse` is asked before anything is done; what it gives is what the request fails with. */
export const itemTemplatesServer = (
  first: readonly ItemTemplate[],
  refuse: (call: keyof ItemTemplatesApi, times: number) => Error | null = () => null,
): ItemTemplatesServer => {
  let templates = first;
  let changes = 0;
  const times = new Map<string, number>();
  const used: { templateId: string; input: UseItemTemplateRequest }[] = [];
  const saved: CreateItemTemplateRequest[] = [];
  const changed: UpdateItemTemplateRequest[] = [];
  const orders: (readonly string[])[] = [];
  const asked = (call: keyof ItemTemplatesApi): void => {
    times.set(call, (times.get(call) ?? 0) + 1);
    const failure = refuse(call, times.get(call) ?? 0);
    if (failure !== null) throw failure;
  };
  const one = (templateId: string): ItemTemplate => {
    const found = templates.find((each) => each.id === templateId);
    if (found === undefined) throw new ApiError(404, 'ITEM_TEMPLATE_NOT_FOUND', 'Gone.');
    return found;
  };
  const listed = (): Awaited<ReturnType<ItemTemplatesApi['itemTemplates']>> => ({
    projectId: PROJECT_ID,
    templates: templates.map(summaryOf),
  });

  const answer = <T>(work: () => T): Promise<T> => Promise.resolve().then(work);
  return {
    now: () => templates,
    elsewhere: (change): void => {
      templates = change(templates);
    },
    used,
    saved,
    changed,
    orders,
    api: {
      itemTemplates: () =>
        answer(() => {
          asked('itemTemplates');
          return listed();
        }),
      itemTemplate: (_workspace, _project, templateId) =>
        answer(() => {
          asked('itemTemplate');
          return one(templateId);
        }),
      createItemTemplate: (_workspace, _project, input) =>
        answer(() => {
          saved.push(input);
          asked('createItemTemplate');
          const made = template(90 + saved.length, input.name, [{}], { id: input.id });
          templates = [...templates.filter((each) => each.id !== input.id), made];
          return made;
        }),
      updateItemTemplate: (_workspace, _project, templateId, input) =>
        answer(() => {
          changed.push(input);
          asked('updateItemTemplate');
          const was = one(templateId);
          if (was.updatedAt !== input.expectedUpdatedAt)
            throw new ApiError(409, 'ITEM_TEMPLATE_CHANGED', 'Changed.');
          changes += 1;
          const next: ItemTemplate = {
            ...was,
            name: input.name ?? was.name,
            definition: input.definition ?? was.definition,
            updatedAt: `2026-12-02T09:00:0${String(changes)}.000Z`,
          };
          templates = templates.map((each) => (each.id === templateId ? next : each));
          return next;
        }),
      deleteItemTemplate: (_workspace, _project, templateId) =>
        answer(() => {
          asked('deleteItemTemplate');
          one(templateId);
          templates = templates.filter((each) => each.id !== templateId);
        }),
      reorderItemTemplates: (_workspace, _project, { ids }) =>
        answer(() => {
          orders.push(ids);
          asked('reorderItemTemplates');
          templates = ids.map(one);
          return listed();
        }),
      makeFromItemTemplate: (_workspace, _project, templateId, input) =>
        answer(() => {
          used.push({ templateId, input });
          asked('makeFromItemTemplate');
          const { definition, left } = one(templateId);
          return {
            items: definition.items.map(({ title }, at) =>
              recordOf(item(60 + at, { title: at === 0 ? (input.title ?? title) : title })),
            ),
            left,
          };
        }),
    },
  };
};
