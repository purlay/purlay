/**
 * What an add line says under its field: why its title cannot be sent, or, of a list pasted into it, how many items it would make,
 * with a yes and a no (D-535). The focus stays in the field, where Enter is the yes and Escape the no; both answers leave it there,
 * for the next title.
 */
import { useEffect } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { Kbd } from '../../ui/kbd';
import { ariaKeyShortcuts } from '../../ui/keys';
import type { NewTitle } from './item-change';
import { WorkButton } from './parts/work-button';
import { FieldError } from './parts/work-field';

export const TitleSaid = ({
  title,
  under = false,
}: {
  readonly title: NewTitle;
  /** Whether a list's items are to be sub-items. */
  readonly under?: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { reason, list, field, dropList } = title;
  const saidId = field['aria-describedby'] ?? '';
  const saidOf = list === null ? 'title' : 'list';
  // An add line is the last thing in its list, so what is said under it may be past the list's foot.
  // Scrolled to at the next frame: a windowed list gives the line its new height only in the render that follows this one.
  useEffect(() => {
    if (saidId === '') return;
    const frame = requestAnimationFrame(() => {
      const said = document.getElementById(saidId);
      (saidOf === 'list' ? said?.parentElement : said)?.scrollIntoView({ block: 'nearest' });
    });
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [saidId, saidOf]);
  if (reason !== null) return <FieldError id={saidId}>{reason}</FieldError>;
  if (list === null) return null;
  const count = list.titles.length;
  const letGo = (): void => {
    dropList();
    field.ref.current?.focus();
  };
  return (
    <div
      className="mt-2 flex scroll-my-2 flex-wrap items-center gap-2"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        letGo();
      }}
    >
      <p id={saidId} role="alert" className="m-0 mr-2 text-meta text-ink">
        {t(under ? 'projects.lines.askUnder' : 'projects.lines.ask', { count })}
      </p>
      <div className="flex gap-2">
        <WorkButton
          tier="primary"
          height="small"
          phone="touch"
          press="grown"
          aria-keyshortcuts={ariaKeyShortcuts('Enter')}
          onClick={() => {
            // The field's own Enter: it is sent as whatever the line adds is.
            field.ref.current?.form?.requestSubmit();
            field.ref.current?.focus();
          }}
        >
          {t('projects.lines.make', { count })}
          <Kbd inControl>Enter</Kbd>
        </WorkButton>
        <WorkButton
          tier="ghost"
          height="small"
          phone="touch"
          press="grown"
          aria-keyshortcuts={ariaKeyShortcuts('Esc')}
          onClick={letGo}
        >
          {t('common.cancel')}
          <Kbd inControl>Esc</Kbd>
        </WorkButton>
      </div>
    </div>
  );
};
