/**
 * Under New item's title and its template (D-516): what the template brings that the window has no field for, in sight before
 * Create on a phone too, and, for a screen reader, that the fields were filled. Always drawn, so what comes into it is said.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { FieldError } from '../parts/work-field';
import { useToday } from '../today';
import { bringsWords } from './template-words';
import type { TemplateFill } from './use-template-fill';

export const TemplateNote = ({
  filling: { template, failure, changed },
}: {
  readonly filling: TemplateFill;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const brings = template === null ? null : bringsWords(t, locale, template, today);
  return (
    <>
      <div role="status" className="-mt-4 text-control text-ink-secondary">
        {changed ? (
          <VisuallyHidden>
            {template === null
              ? t('projects.itemTemplates.emptied')
              : t('projects.itemTemplates.filled', { name: template.name })}
          </VisuallyHidden>
        ) : null}
        {brings === null ? null : <p className="m-0 pt-2">{brings}</p>}
      </div>
      {failure === null ? null : <FieldError>{failure}</FieldError>}
    </>
  );
};
