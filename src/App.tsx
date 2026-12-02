import React, { useState, useEffect } from 'react';
import { CurrentUser } from './types';
import {
  fetchCurrentSession,
  syncDatabaseWithServer,
  logoutSession,
} from './utils/storage';
import { PublicNavbar } from './components/public/PublicNavbar';
import { HeroSlider } from './components/public/HeroSlider';
import { PublicSections } from './components/public/PublicSections';
import { AuthGlassModal } from './components/auth/AuthGlassModal';
import { DashboardLayout } from './components/dashboard/DashboardLayout';
import { StudentDashboard } from './components/student/StudentDashboard';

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
          <PublicNavbar onOpenLogin={handleOpenLogin} />
          <main className="flex-1">
            <HeroSlider onOpenLogin={handleOpenLogin} />
            <PublicSections />
          </main>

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
        </div>
      )}

      {/* 2. ROLE-ISOLATED DASHBOARDS */}
      {currentView === 'dashboard' && currentUser && currentUser.role === 'student' && (
        <StudentDashboard
          currentUser={currentUser}
          onUserUpdated={setLoggedInUser}
          onLogout={handleLogout}
          onGoHome={() => setCurrentView('home')}
        />
      )}

      {currentView === 'dashboard' &&
        currentUser &&
        (currentUser.role === 'teacher' || currentUser.role === 'hod') && (
          <DashboardLayout
            currentUser={currentUser}
            onUserUpdated={setLoggedInUser}
            onLogout={handleLogout}
            onGoHome={() => setCurrentView('home')}
          />
        )}
    </div>
  );
}
