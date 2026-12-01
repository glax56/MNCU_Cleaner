import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './auth/useAuth';
import { getStats, errorText, type StatsRow } from './lib/data';
import { ReviewQueueScreen } from './screens/ReviewQueue';
import { ParentRollupScreen } from './screens/ParentRollup';
import { NameRemapScreen } from './screens/NameRemap';

type Tab = 'review' | 'rollup' | 'remap';
const EMPTY: StatsRow = { pending: 0, decided: 0, entities: 0, activeOverrides: 0, overrideRows: 0 };

export default function App() {
  const { ready, signedIn, email, error, signIn, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>('review');
  const [stats, setStats] = useState<StatsRow>(EMPTY);
  const [statsErr, setStatsErr] = useState('');
  const [openedAt] = useState(() => new Date());

  const refreshStats = useCallback(async () => {
    try {
      setStats(await getStats());
      setStatsErr('');
    } catch (e) {
      setStatsErr(errorText(e));
    }
  }, []);

  useEffect(() => {
    if (signedIn) void refreshStats();
  }, [signedIn, refreshStats]);

  if (!ready) return <div className="splash">Loading…</div>;

  if (!signedIn) {
    return (
      <div className="splash">
        <div className="signin">
          <h1>Human Validation &amp; Entity Matching</h1>
          <p>Sign in with your Microsoft work account to review the MNCU matching queue.</p>
          <button type="button" className="btn btn-primary" onClick={signIn}>Sign in with Microsoft Fabric</button>
          {error && <p className="error">Sign-in failed: {error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="hdr">
        <div className="hdr-title">HUMAN VALIDATION &amp; ENTITY MATCHING</div>
        <nav className="tabs" aria-label="Pages">
          <button type="button" className={tab === 'review' ? 'tab on' : 'tab'} onClick={() => setTab('review')}>Review queue</button>
          <button type="button" className={tab === 'rollup' ? 'tab on' : 'tab'} onClick={() => setTab('rollup')}>Parent rollup</button>
          <button type="button" className={tab === 'remap' ? 'tab on' : 'tab'} onClick={() => setTab('remap')}>Name remap</button>
        </nav>
        <div className="hdr-mode">
          {statsErr
            ? <span className="error" title={statsErr}>FABRIC SQL  •  not connected</span>
            : tab === 'review'
              ? `FABRIC SQL  •  ${stats.pending} pending  •  opened ${openedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
              : tab === 'rollup'
                ? `FABRIC SQL  •  ${stats.entities} entities  •  ${stats.activeOverrides} active overrides`
                : 'FABRIC SQL'}
        </div>
        <div className="hdr-user">
          <span>{email}</span>
          <button type="button" className="btn btn-link" onClick={signOut}>Sign out</button>
        </div>
      </header>
      {statsErr && (
        <div className="banner-error">
          Could not reach the MNCU database: {statsErr}. Check that the “mncu” connector is set up (README step 3) and that you have access to the SQL database.
        </div>
      )}
      <main className="main">
        {tab === 'review' && <ReviewQueueScreen me={email} stats={stats} refreshStats={refreshStats} />}
        {tab === 'rollup' && <ParentRollupScreen me={email} stats={stats} refreshStats={refreshStats} />}
        {tab === 'remap' && <NameRemapScreen me={email} refreshStats={refreshStats} />}
      </main>
    </div>
  );
}
