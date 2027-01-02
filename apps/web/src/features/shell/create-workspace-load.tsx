/** Both the empty account and workspace menu load the creation form only when it is shown. */
import { lazy, Suspense } from 'react';
import type { CreateWorkspaceProps } from './create-workspace';
import { useI18n } from '../../i18n/i18n-provider';
import { ButtonStandIn } from '../../ui/button';
import { LoadingStatus } from '../../ui/skeleton';
import { TextFieldStandIn } from '../../ui/text-field';
import { CreateWorkspaceHeading, footerClasses, formClasses } from './create-workspace-layout';

const Form = lazy(async () => ({ default: (await import('./create-workspace')).CreateWorkspace }));

/**
 * The form's own shape while it loads (#3200): the words that are known already, its fields and buttons as blocks
 * of their size. A screen reader hears one sentence.
 */
const StandIn = ({ framed = true, onCancel }: CreateWorkspaceProps): React.JSX.Element => {
  const { t } = useI18n();
  const inDialog = onCancel !== undefined;
  return (
    <LoadingStatus label={t('common.loading')} className={formClasses(framed)}>
      <div aria-hidden="true" className="contents">
        {framed && <CreateWorkspaceHeading />}
        <TextFieldStandIn label={t('workspace.create.name')} />
        <TextFieldStandIn
          label={t('workspace.create.slug')}
          hint={t('workspace.create.slugHint')}
        />
        <div className={footerClasses(inDialog)}>
          {inDialog && <ButtonStandIn>{t('common.cancel')}</ButtonStandIn>}
          <ButtonStandIn>{t('workspace.create.submit')}</ButtonStandIn>
        </div>
      </div>
    </LoadingStatus>
  );
};

export const LazyCreateWorkspace = (props: CreateWorkspaceProps): React.JSX.Element => (
  <Suspense fallback={<StandIn {...props} />}>
    <Form {...props} />
  </Suspense>
);
