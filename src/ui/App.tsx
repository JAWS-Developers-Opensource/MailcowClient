import '@fontsource-variable/instrument-sans/index.css'
import './App.css'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider, RequireAuth, useAuth } from './src/contexts/AuthContext'
import LoginPage from './src/pages/Auth/LoginPage'
import MainFrameComponent from './src/components/frame/MainFrameComponent'
import { ThemeProvider } from './src/contexts/ThemeContext'
import { MailStack } from './src/navigate/MailStack'
import NotificationProvider from './src/contexts/NotificationContext'
import { CalendarStack } from './src/navigate/CalendarStack'
import { VarsPorvider } from './src/contexts/VarContext'
import { ContactStack } from './src/navigate/ContactStack'
import SettingsPage from './src/pages/Settings/SettingsPage'
import { useState, useEffect, useRef } from 'react'
import UpdateModal from './src/components/frame/UpdateModal'
import LanguageProvider, { useLanguage } from './src/contexts/LanguageContext'
import type { Destination } from '../electron/core/desktop'
import { useNotification } from './src/contexts/NotificationContext'

export function NotificationNavigation() {
  const { account, switchAccount } = useAuth();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { addNotification } = useNotification();
  const [pending, setPending] = useState<Destination | null>(null);
  const inFlight = useRef(false);
  const [attempt, wake] = useState(0);
  useEffect(() => window.electron.onNotificationOpen(setPending), []);
  useEffect(() => {
    if (!pending || !account || inFlight.current) return;
    const same = (a: {host:string;email:string}) => a.host.toLowerCase() === pending.host.toLowerCase() && a.email.toLowerCase() === pending.email.toLowerCase();
    if (!same(account)) {
      inFlight.current = true;
      window.electron.auth.accounts().then(async accounts => {
        const target = accounts.find(same);
        if (!target) throw new Error();
        await switchAccount(target.id);
      }).catch(() => {
        setPending(now => now === pending ? null : now);
        addNotification(t('nav.accounts'), t('app.accountError'), 'error');
      }).finally(() => { inFlight.current = false; wake(n => n + 1); });
      return;
    }
    const params = new URLSearchParams();
    if (pending.kind === 'calendar') {
      params.set('host', account.host); params.set('email', account.email);
      if (pending.eventId) params.set('eventId', pending.eventId);
      if (pending.start !== undefined) params.set('start', String(pending.start));
    } else if (pending.kind === 'mail' && pending.uid) params.set('uid', String(pending.uid));
    navigate({ pathname: pending.kind === 'sync' ? '/settings' : `/${pending.kind}`, search: params.toString() }, { state: { notification: true } });
    setPending(null);
  }, [pending, account, navigate, switchAccount, addNotification, t, attempt]);
  return null;
}

const UPDATE_INTERVAL = 6 * 60 * 60 * 1000;

function App() {
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    let offered = '';
    const check = () => window.electron.checkForUpdates()
      .then((info) => {
        // Offer each version once per session, and again only if its installer becomes ready.
        const offer = `${info.latestVersion} ${info.ready}`;
        if (info.updateAvailable && offer !== offered) {
          offered = offer;
          setUpdateInfo(info);
        }
      })
      .catch(() => {
        // Silently ignore update check failures (e.g. no network)
      });
    void check();
    // The app can stay in the tray for days.
    const timer = window.setInterval(check, UPDATE_INTERVAL);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <HashRouter>
      <ThemeProvider>
        <LanguageProvider>
          <VarsPorvider>
            <NotificationProvider>
                <AuthProvider>
                  <NotificationNavigation />
                  {updateInfo && (
                    <UpdateModal
                      ready={updateInfo.ready}
                      currentVersion={updateInfo.currentVersion}
                      latestVersion={updateInfo.latestVersion}
                      releaseName={updateInfo.releaseName}
                      releaseNotes={updateInfo.releaseNotes}
                      releaseUrl={updateInfo.releaseUrl}
                      onDismiss={() => setUpdateInfo(null)}
                    />
                  )}
                  <Routes>
                    <Route path='/auth' element={<LoginPage />} />
                    <Route
                      path="*"
                      element={
                        <RequireAuth>
                          <MainFrameComponent>
                            <Routes>
                              <Route path='*' element={<Navigate to="/mail" replace />} />
                              <Route path='/mail' element={<MailStack />} />
                              <Route path='/calendar' element={<CalendarStack />} />
                              <Route path='/contacts' element={<ContactStack />} />
                              <Route path='/settings' element={<SettingsPage />} />
                            </Routes>
                          </MainFrameComponent>
                        </RequireAuth>
                      }
                    />
                  </Routes>
                </AuthProvider>
            </NotificationProvider>
          </VarsPorvider>
        </LanguageProvider>
      </ThemeProvider>
    </HashRouter>
  )
}

export default App
