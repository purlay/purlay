import { useServerClient } from '../../settings/server-context';
import { ReportsList } from '../reports/reports-list';

/** Every workspace's reports (D-479); the server's administrator can suspend an account, and removes nobody from a workspace. */
export const ServerReports = (): React.JSX.Element => {
  const { suspend } = useServerClient();
  return <ReportsList scope={{ kind: 'server', suspend }} />;
};
