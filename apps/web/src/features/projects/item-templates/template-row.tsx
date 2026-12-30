/** One template in the Templates window (D-516): what it makes, the way to use it, and for who may, the menu that changes it. */
import { useState } from 'react';
import type { ItemTemplateSummary } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { currentPlatformIsMac, formatShortcut } from '../../../ui/keys';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { ItemActionMenu, ItemMenuOpener } from '../parts/item-menu';
import { PlacePicker } from '../parts/place-picker';
import { WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import type { Place } from '../project-work';

export const TemplateRow = ({
  template,
  place,
  count,
  usable,
  leadsOnly,
  manages,
  busy,
  projectKey,
  itemPlaces,
  onUse,
  onEdit,
  onReplace,
  onMove,
  onDelete,
}: {
  readonly template: ItemTemplateSummary;
  /** Its place in the list, from 1. */
  readonly place: number;
  readonly count: number;
  readonly usable: boolean;
  /** Not this person's to use, for what it makes is the lead's. */
  readonly leadsOnly: boolean;
  readonly manages: boolean;
  /** Being read to be changed. */
  readonly busy: boolean;
  readonly onUse: () => void;
  readonly onEdit: () => void;
  /** The project's key and its items, for the one to replace it with. */
  readonly projectKey: string;
  readonly itemPlaces: readonly Place[];
  readonly onReplace: (itemId: string) => void;
  readonly onMove: (by: -1 | 1) => void;
  readonly onDelete: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const mac = currentPlatformIsMac();
  const keys = (arrow: string): string => formatShortcut(`Alt+${arrow}`, mac).join(mac ? '' : '+');
  const { name, itemsUnder } = template;
  return (
    <li
      data-window-row={template.id}
      onKeyDown={(event) => {
        // The items to replace it with stand over the list, and their keys are their own.
        if (!manages || picking || !event.altKey) return;
        const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : null;
        if (by === null) return;
        event.preventDefault();
        if (place + by >= 1 && place + by <= count) onMove(by);
      }}
      className="flex min-h-14 items-center gap-3 border-b-hairline border-table-divider py-2"
    >
      <WorkGlyph
        name={busy ? 'waiting' : 'template'}
        className={busy ? 'action-spin shrink-0 text-ink-tertiary' : 'shrink-0 text-ink-tertiary'}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-row font-medium text-ink wrap-anywhere">{name}</span>
        <span className="text-meta text-ink-tertiary">
          {itemsUnder === 0 ? null : t('projects.itemTemplates.under', { count: itemsUnder })}
          {leadsOnly ? <span className="block">{t('projects.itemTemplates.leadUses')}</span> : null}
        </span>
      </span>
      {usable ? (
        <WorkButton
          phone="touch"
          aria-label={t('projects.itemTemplates.useNamed', { name })}
          onClick={onUse}
        >
          {t('projects.itemTemplates.use')}
        </WorkButton>
      ) : null}
      {manages ? (
        <PlacePicker
          label={t('projects.itemTemplates.replacePick', { name })}
          projectKey={projectKey}
          places={itemPlaces}
          outLabel={null}
          value={null}
          open={picking}
          onOpenChange={setPicking}
          onChange={(itemId) => {
            if (itemId !== null) onReplace(itemId);
          }}
          trigger={
            <ItemActionMenu
              label={t('projects.itemTemplates.rowMenu', { name })}
              trigger={
                <WorkIconButton
                  glyph="more"
                  label={t('projects.itemTemplates.rowMenu', { name })}
                />
              }
            >
              <WorkMenuItem glyph="edit" onSelect={onEdit}>
                {t('projects.itemTemplates.edit')}
              </WorkMenuItem>
              <ItemMenuOpener
                glyph="refresh"
                onOpen={() => {
                  setPicking(true);
                }}
              >
                {t('projects.itemTemplates.replace')}
              </ItemMenuOpener>
              <WorkMenuSeparator />
              <WorkMenuItem
                glyph="arrow-up"
                shortcut={keys('ArrowUp')}
                disabled={place === 1}
                onSelect={() => {
                  onMove(-1);
                }}
              >
                {t('projects.menu.moveUp')}
              </WorkMenuItem>
              <WorkMenuItem
                glyph="arrow-down"
                shortcut={keys('ArrowDown')}
                disabled={place === count}
                onSelect={() => {
                  onMove(1);
                }}
              >
                {t('projects.menu.moveDown')}
              </WorkMenuItem>
              <WorkMenuSeparator />
              <WorkMenuItem glyph="trash" danger onSelect={onDelete}>
                {t('projects.itemTemplates.delete')}
              </WorkMenuItem>
            </ItemActionMenu>
          }
        />
      ) : null}
    </li>
  );
};
