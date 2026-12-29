/** The trash of work items in English (D-508), spread into `en.ts`: the delete's toast, the Trash page, its questions and its trail. */
export const trashEn = {
  'projects.trash.title': 'Trash',
  'projects.trash.kept': 'Deleted items stay here for {days} days, then they are deleted for good',
  'projects.trash.items': { one: '{count} item', other: '{count} items' },
  'projects.trash.archived':
    'This project is archived: nothing here can be restored or deleted for good until it is brought back from the archive.',
  'projects.trash.whoRestores':
    'What somebody else deleted is restored by the project’s lead or an admin.',
  'projects.trash.whoRestoresNoProject': 'What somebody else deleted is restored by an admin.',
  'projects.trash.column.item': 'Item',
  'projects.trash.column.deletedBy': 'Deleted by',
  'projects.trash.column.deletedAt': 'Deleted',
  'projects.trash.column.left': 'Time left',
  'projects.trash.under': { one: 'and {count} item under it', other: 'and {count} items under it' },
  'projects.trash.left': { one: '{count} day', other: '{count} days' },
  'projects.trash.leftToday': 'Today',
  'projects.trash.leftSaid': { one: '{count} day left', other: '{count} days left' },
  'projects.trash.leftTodaySaid': 'Goes for good today',
  'projects.trash.restore': 'Restore',
  'projects.trash.restoreItem': 'Restore “{title}”',
  'projects.trash.purge': 'Delete for good',
  'projects.trash.purgeItem': 'Delete “{title}” for good',
  'projects.trash.purgeTitle': 'Delete this item for good?',
  'projects.trash.purgeBody': '“{title}” is deleted for everyone. This cannot be undone.',
  'projects.trash.purgeBodyUnder': {
    one: '“{title}” and the {count} item under it are deleted for everyone. This cannot be undone.',
    other:
      '“{title}” and the {count} items under it are deleted for everyone. This cannot be undone.',
  },
  'projects.trash.purged': 'Deleted for good',
  'projects.trash.purgeFailed': 'Not deleted.',
  'projects.trash.purgeUnknown':
    'No answer came, so it is not known whether the item was deleted for good. Check your connection and look in the trash.',
  'projects.trash.empty': 'Empty the trash',
  'projects.trash.emptyTitle': 'Empty the trash?',
  'projects.trash.emptyBody': {
    one: '{count} item is deleted for good, for everyone. This cannot be undone.',
    other: '{count} items are deleted for good, for everyone. This cannot be undone.',
  },
  'projects.trash.emptying': 'Emptying the trash…',
  'projects.trash.emptied': {
    one: 'The trash is empty: {count} item was deleted for good',
    other: 'The trash is empty: {count} items were deleted for good',
  },
  'projects.trash.emptyFailed': 'The trash was not emptied to the end.',
  'projects.trash.emptyUnknown':
    'No answer came, so it is not known whether the trash was emptied. Check your connection and look again.',
  'projects.trash.none.title': 'The trash is empty',
  'projects.trash.none.body':
    'An item deleted from this project is found here, and can be restored.',
  'projects.trash.none.bodyNoProject':
    'An item with no project is found here once it is deleted, and can be restored.',
  'projects.trash.none.back': 'Back to the project',
  'projects.trash.none.backNoProject': 'Back to the items',
  'projects.trash.guest.title': 'Guests do not see the trash',
  'projects.trash.guest.body': 'It is open to the workspace’s members.',
  'projects.trash.error': 'The trash could not be loaded',
  'projects.trash.loading': 'Loading the trash',
  'projects.trash.more': 'Load more',
  'projects.trash.loadingMore': 'Loading…',
  'projects.trash.moreFailed': 'The rest could not be loaded.',
  'projects.trash.moved': 'Moved to the trash',
  'projects.trash.movedUnder': {
    one: 'Moved to the trash with the {count} item under it',
    other: 'Moved to the trash with the {count} items under it',
  },
  'projects.trash.movedMany': {
    one: '{count} item moved to the trash',
    other: '{count} items moved to the trash',
  },
  'projects.trash.movedManyUnder': {
    one: 'With the {count} item under them',
    other: 'With the {count} items under them',
  },
  'projects.trash.alreadyMany': {
    one: '{count} item had been deleted already',
    other: '{count} items had been deleted already',
  },
  'projects.trash.unsureOf': 'No answer came for {items}, which may have been deleted',
  'projects.trash.restoreUnsureOf': 'No answer came for {items}, which may have been restored',
  'projects.trash.unsureFailed': 'May have been deleted all the same: {items}',
  'projects.trash.restoreUnsureFailed': 'May have been restored all the same: {items}',
  'projects.trash.noneKnown': 'The connection was lost',
  'projects.trash.noneMoved': 'Nothing was deleted',
  'projects.trash.notMoved': 'Not deleted: {items}. {reason}',
  'projects.trash.restored': 'Restored',
  'projects.trash.restoredUnder': {
    one: 'Restored with the {count} item under it',
    other: 'Restored with the {count} items under it',
  },
  'projects.trash.restoredMany': { one: '{count} item restored', other: '{count} items restored' },
  'projects.trash.noneRestored': 'Nothing was restored',
  'projects.trash.notRestored': 'Not restored: {items}. {reason}',
  'projects.trash.progressRestore': 'Restoring {done} of {total} items…',
  'projects.trash.toTop':
    'It is at the top of its project now: the item it was under no longer takes it.',
  'projects.trash.linksDropped': {
    one: '{count} blocking link was removed, as items would have been waiting on each other',
    other: '{count} blocking links were removed, as items would have been waiting on each other',
  },
  'projects.trash.isIn': '“{title}” is in the trash',
  'projects.trash.isInShort': 'It is in the trash',
  'projects.trash.deletedOn': 'Deleted on {when}.',
  'projects.trash.open': 'Open the trash',
  'projects.trash.restoreFailed': 'Not restored.',
  'projects.trash.restoreUnknown':
    'No answer came, so it is not known whether the item was restored. Check your connection and look in the trash.',
  'projects.trash.notThere':
    'It is no longer in the trash: somebody restored it or deleted it for good.',
  'audit.action.project.trash_emptied': {
    one: '{actor} emptied a project’s trash: {count} item is gone for good',
    other: '{actor} emptied a project’s trash: {count} items are gone for good',
  },
  'audit.action.project.trash_emptiedNone': {
    one: '{actor} emptied the trash of the items with no project: {count} item is gone for good',
    other:
      '{actor} emptied the trash of the items with no project: {count} items are gone for good',
  },
  'audit.kind.project.trash_emptied': 'Trash emptied',
} as const;
