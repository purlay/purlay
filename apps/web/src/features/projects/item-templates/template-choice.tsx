/** New item's template (D-516), beside the window's title: the project's templates and none, where the project has any. */
import type { ProjectDetail } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WORK_MENU_OF_A_FILLING_GROUP,
  WorkMenu,
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuSeparator,
} from '../parts/work-menu';
import { useUsableTemplates } from './item-templates-query';
import { TemplatesScroll } from './templates-scroll';
import { underWords } from './template-words';
import type { TemplateFill } from './use-template-fill';

export const TemplateChoice = ({
  project,
  filling: { template, reading, choose },
}: {
  readonly project: ProjectDetail;
  readonly filling: TemplateFill;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const templates = useUsableTemplates(project);
  if (templates.length === 0 && template === null) return null;
  const chosen = reading ?? template?.id ?? null;
  const name = templates.find(({ id }) => id === chosen)?.name ?? template?.name;
  const words = chosen === null || name === undefined ? t('projects.itemTemplates.choose') : name;
  return (
    <WorkMenu
      className={WORK_MENU_OF_A_FILLING_GROUP}
      align="end"
      label={t('projects.itemTemplates.group')}
      trigger={
        <WorkButton
          tier="ghost"
          phone="touch"
          className="max-w-full"
          aria-busy={reading === null ? undefined : true}
          aria-label={
            name === undefined
              ? t('projects.itemTemplates.choose')
              : t('projects.itemTemplates.chosen', { name })
          }
        >
          <WorkGlyph
            name={reading === null ? 'template' : 'waiting'}
            className={reading === null ? 'shrink-0' : 'action-spin shrink-0'}
          />
          <span className="min-w-0 truncate" title={name}>
            {words}
          </span>
          <WorkGlyph name="chevron" size="sm" className="shrink-0" />
        </WorkButton>
      }
    >
      <WorkMenuGroup fills label={t('projects.itemTemplates.group')}>
        <WorkMenuChoice
          checked={chosen === null}
          mark={<WorkGlyph name="ban" className="text-ink-tertiary" />}
          onSelect={() => {
            choose(null);
          }}
        >
          {t('projects.itemTemplates.chooseNone')}
        </WorkMenuChoice>
        <WorkMenuSeparator />
        <TemplatesScroll>
          {templates.map((each) => (
            <WorkMenuChoice
              key={each.id}
              wraps
              trail={underWords(t, each.itemsUnder)}
              checked={each.id === chosen}
              mark={<WorkGlyph name="template" className="text-ink-tertiary" />}
              onSelect={() => {
                choose(each.id);
              }}
            >
              {each.name}
            </WorkMenuChoice>
          ))}
        </TemplatesScroll>
      </WorkMenuGroup>
    </WorkMenu>
  );
};
