import './App.css'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider, RequireAuth } from './src/contexts/AuthProvider'
import { useAuth } from './src/contexts/AuthContext'
import LoginPage from './src/pages/Auth/LoginPage'
import MainFrameComponent from './src/components/frame/MainFrameComponent'
import { ThemeProvider } from './src/contexts/ThemeProvider'
import { MailStack } from './src/navigate/MailStack'
import NotificationProvider from './src/contexts/NotificationProvider'
import { CalendarStack } from './src/navigate/CalendarStack'
import { VarsPorvider } from './src/contexts/VarsProvider'
import { ContactStack } from './src/navigate/ContactStack'
import SettingsPage from './src/pages/Settings/SettingsPage'
import { useState, useEffect, useRef } from 'react'
import UpdateModal from './src/components/frame/UpdateModal'
import LanguageProvider from './src/contexts/LanguageProvider'
import { useLanguage } from './src/contexts/LanguageContext'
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

function App() {
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    window.electron.checkForUpdates()
      .then((info) => {
        if (info.updateAvailable) {
          setUpdateInfo(info);
        }
      })
      .catch(() => {
        // Silently ignore update check failures (e.g. no network)
      });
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
