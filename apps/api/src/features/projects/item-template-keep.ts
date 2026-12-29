/**
 * What a write keeps of a definition a request gives (D-516), for whatever keeps one: an item template (`item-templates.ts`), and an
 * item that repeats (`item-repeat-changes.ts`, D-521). It is held to the contract and to the project as it stands: what it names that
 * is gone is left out and said, and what no item could have is refused, on the field that gave it.
 */
import {
  FIELDS_PER_PROJECT_MAX,
  ITEM_TEMPLATE_DEFINITION_MAX_BYTES,
  ItemTemplateDefinition,
  WORK_ITEM_DEPTH_MAX,
  fitsInCharacters,
  itemTemplateDefinitionFault,
  type ItemTemplateDefinitionFault,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import { fitTemplate, type FittedDefinition } from './item-template-fit';
import { groundOf, partsOf } from './item-template-ground';
import { templateOfItem } from './item-template-source';
import { descriptionReferences, requireFewReferences } from './references';
import type { ProjectsTx } from './schema';

/** How each fault of a definition (`itemTemplateDefinitionFault`) is said, on what the request gave. */
const FAULT_WORDS: Readonly<Record<ItemTemplateDefinitionFault, string>> = {
  'key-repeated': 'Each item has a key of its own.',
  'parent-unknown': 'Each item after the first is under one named before it.',
  'first-under-another': 'The first item is under no other.',
  'too-deep': `Items nest at most ${String(WORK_ITEM_DEPTH_MAX)} levels deep.`,
  'start-after-due': 'An item starts on or before the day it is due.',
  'too-many-values': `An item holds values in at most ${String(FIELDS_PER_PROJECT_MAX)} fields.`,
  'too-large': `At most ${String(ITEM_TEMPLATE_DEFINITION_MAX_BYTES)} bytes are kept: the descriptions are too long together.`,
};

/** What a request gives to be kept: a definition, or an item to read one from. */
export type GivenDefinition =
  { readonly definition: ItemTemplateDefinition } | { readonly fromItemId: string };

/** What is kept of it: whole by the contract, fitted to the project; refused on the field that gave it. */
export const keptDefinition = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  projectId: string,
  given: GivenDefinition,
): Promise<FittedDefinition> => {
  const parts = await partsOf(transaction, projectId);
  const field = 'fromItemId' in given ? 'fromItemId' : 'definition';
  const wanted =
    'fromItemId' in given
      ? await templateOfItem(transaction, context, { id: projectId, ...parts }, given.fromItemId)
      : given.definition;
  const fault = itemTemplateDefinitionFault(wanted);
  if (fault !== null) throw invalid(field, FAULT_WORDS[fault]);
  // As a make's: what one item may not refer to, no definition keeps for the next.
  for (const { body, bodyFormat } of wanted.items)
    requireFewReferences(descriptionReferences(body, bodyFormat), field);
  const fitted = fitTemplate(
    wanted,
    await groundOf(transaction, context, projectId, wanted, parts),
  );
  if (fitted.misfit) throw invalid(field, 'A value is not one its field takes.');
  if (fitted.untyped)
    throw invalid(
      field,
      wanted.contains
        ? 'This project has no type that holds other items.'
        : 'This project has no type for an item that holds none.',
    );
  // What no read would take is never written: a request's is the contract's already, an item's is held to the same limits.
  if (!fitsInCharacters(ItemTemplateDefinition, fitted.definition))
    throw new Error(`a definition of project ${projectId} would not be read back`);
  return fitted;
};
