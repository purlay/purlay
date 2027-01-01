/** On a person's profile: Report (D-479), for anybody but oneself. */
import { useState } from 'react';
import type { User } from '@purlay/types';
import { useDeferred } from '../../../app/deferred-door';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';

export const ReportPersonControl = ({ person }: { readonly person: User }): React.JSX.Element => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const deferred = useDeferred([open, setOpen]);
  return (
    <>
      <Button
        variant="ghost"
        className="-ml-4"
        glyph="warning"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('report.person')}
      </Button>
      {deferred !== null && (
        <deferred.ReportDialog subject={{ person }} open={open} onOpenChange={setOpen} />
      )}
    </>
  );
};
