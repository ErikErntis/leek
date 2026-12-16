import { WorkspaceShell } from '@leek/ui';
import { AdminLogout } from '../../components/admin-auth';
import { PackageSettingsForm } from '../../components/package-settings-form';
import { getPackageSettings } from '../../lib/data';

export default async function Plans() {
  const settings = await getPackageSettings();
  return <WorkspaceShell kind="admin" active="/paketid" siteUrl={process.env.SITE_URL} demo={false} actions={<AdminLogout />}>
    <div className="workspace-heading"><div>
      <h1>Paketid</h1>
      <p>Muuda liitumislehel kuvatavat infot ja uute maksete aastahindu.</p>
    </div></div>
    <PackageSettingsForm initial={settings} />
  </WorkspaceShell>;
}
