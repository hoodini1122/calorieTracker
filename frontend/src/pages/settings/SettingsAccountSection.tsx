import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchMe } from '../../api/client'
import AccountDeletionDialog from '../../account/AccountDeletionDialog'
import { productionDeleteDeps } from '../../account/productionDeleteDeps'
import { clearTokens } from '../../auth/tokenStorage'
import { stopHealthSyncForSignOut } from '../../health/healthSyncRuntime'
import { SettingsSectionShell } from './SettingsSectionShell'

export default function SettingsAccountSection() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
  })

  function logout() {
    // Stop the running health pass before the token goes; the user's namespace stays for a later sign-in.
    void stopHealthSyncForSignOut()
      .then(() => clearTokens())
      .then(() => {
        navigate('/', { replace: true })
      })
  }

  return (
    <SettingsSectionShell title="Account" description="Review account details and sign out.">
      {meQuery.isLoading && <p>Loading…</p>}
      {meQuery.error && <p className="error">{(meQuery.error as Error).message}</p>}

      <section className="dashboard-card">
        {meQuery.data && (
          <dl className="meta compact-meta">
            <dt>Email</dt>
            <dd>{meQuery.data.email}</dd>
            <dt>Role</dt>
            <dd>{meQuery.data.role}</dd>
          </dl>
        )}
        <div className="cta-row settings-signout-row">
          <button className="btn btn-secondary" type="button" onClick={logout}>
            Sign out
          </button>
        </div>
      </section>

      <section className="dashboard-card">
        {!deleting ? (
          <button className="btn btn-danger" type="button" onClick={() => setDeleting(true)}>
            Delete account
          </button>
        ) : (
          <AccountDeletionDialog
            deps={productionDeleteDeps((to) => navigate(to, { replace: true }), queryClient)}
            onClose={() => setDeleting(false)}
          />
        )}
      </section>
    </SettingsSectionShell>
  )
}
