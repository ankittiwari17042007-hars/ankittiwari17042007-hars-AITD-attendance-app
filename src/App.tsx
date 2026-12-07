import React, { useState, useEffect, Suspense, lazy } from 'react';
import { CurrentUser } from './types';
import {
  fetchCurrentSession,
  syncDatabaseWithServer,
  logoutSession,
} from './utils/storage';
import { PublicNavbar } from './components/public/PublicNavbar';
import { HeroSlider } from './components/public/HeroSlider';
import { PublicSections, PublicFooter } from './components/public/PublicSections';

const AuthGlassModal = lazy(() =>
  import('./components/auth/AuthGlassModal').then((m) => ({ default: m.AuthGlassModal }))
);
const DashboardLayout = lazy(() =>
  import('./components/dashboard/DashboardLayout').then((m) => ({ default: m.DashboardLayout }))
);
const StudentDashboard = lazy(() =>
  import('./components/student/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);

const PortalLoadingFallback: React.FC<{ label?: string }> = ({ label = 'Loading portal...' }) => (
  <div
    role="status"
    aria-live="polite"
    className="min-h-screen bg-slate-950 text-slate-300 flex flex-col items-center justify-center gap-3 p-6"
  >
    <div className="w-9 h-9 rounded-full border-2 border-indigo-500/30 border-t-indigo-400 animate-spin" aria-hidden="true" />
    <p className="text-sm font-medium text-slate-300">{label}</p>
  </div>
);

type AppView = 'home' | 'dashboard';

export default function App() {
  const [currentView, setCurrentView] = useState<AppView>('home');
  const [currentUser, setLoggedInUser] = useState<CurrentUser | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [pendingStudentResetToken, setPendingStudentResetToken] = useState<string | null>(null);

  const hasResetLinkOnMountRef = React.useRef(
    typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('studentResetToken')
  );

  // Detect Student Password Reset Link token from email and scrub from URL bar
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get('studentResetToken');
    if (resetToken && resetToken.trim()) {
      params.delete('studentResetToken');
      const nextSearch = params.toString();
      const cleanUrl =
        window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash;
      window.history.replaceState({}, '', cleanUrl);
      setPendingStudentResetToken(resetToken.trim());
      setCurrentView('home');
      setIsAuthModalOpen(true);
    }
  }, []);

  // Restore authenticated session cookie on load if present
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    (async () => {
      const user = await fetchCurrentSession(controller.signal);
      if (!active || controller.signal.aborted || !user) return;
      await syncDatabaseWithServer(controller.signal);
      if (!active || controller.signal.aborted) return;
      setLoggedInUser(user);
      if (!hasResetLinkOnMountRef.current) {
        setCurrentView('dashboard');
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const handleOpenLogin = () => {
    if (currentUser) {
      setCurrentView('dashboard');
    } else {
      setIsAuthModalOpen(true);
    }
  };

  const handleLoginSuccess = (user: CurrentUser) => {
    setLoggedInUser(user);
    setPendingStudentResetToken(null);
    setIsAuthModalOpen(false);
    setCurrentView('dashboard');
  };

  const handleLogout = async () => {
    await logoutSession();
    setLoggedInUser(null);
    setCurrentView('home');
  };

  return (
    <div className="min-h-screen bg-slate-950 font-sans text-slate-100">
      {/* 1. PUBLIC AITD LANDING PAGE (with Glass Auth Modal overlaid when open) */}
      {currentView === 'home' && (
        <div className="flex flex-col min-h-screen relative">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-indigo-600 focus:text-white focus:text-xs focus:font-bold focus:shadow-lg"
          >
            Skip to main content
          </a>
          <PublicNavbar onOpenLogin={handleOpenLogin} />
          <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            <HeroSlider onOpenLogin={handleOpenLogin} />
            <PublicSections />
          </main>
          <PublicFooter onOpenLogin={handleOpenLogin} />

          {isAuthModalOpen && (
            <Suspense fallback={null}>
              <AuthGlassModal
                isOpen={isAuthModalOpen}
                onClose={() => {
                  setIsAuthModalOpen(false);
                  setPendingStudentResetToken(null);
                }}
                onLoginSuccess={handleLoginSuccess}
                initialStudentResetToken={pendingStudentResetToken}
                onClearStudentResetToken={() => setPendingStudentResetToken(null)}
              />
            </Suspense>
          )}
        </div>
      )}

      {/* 2. ROLE-ISOLATED DASHBOARDS */}
      {currentView === 'dashboard' && currentUser && currentUser.role === 'student' && (
        <Suspense fallback={<PortalLoadingFallback label="Loading Student Portal..." />}>
          <StudentDashboard
            currentUser={currentUser}
            onUserUpdated={setLoggedInUser}
            onLogout={handleLogout}
            onGoHome={() => setCurrentView('home')}
          />
        </Suspense>
      )}

      {currentView === 'dashboard' &&
        currentUser &&
        (currentUser.role === 'teacher' || currentUser.role === 'hod') && (
          <Suspense fallback={<PortalLoadingFallback label="Loading Faculty Portal..." />}>
            <DashboardLayout
              currentUser={currentUser}
              onUserUpdated={setLoggedInUser}
              onLogout={handleLogout}
              onGoHome={() => setCurrentView('home')}
            />
          </Suspense>
        )}
    </div>
  );
}
