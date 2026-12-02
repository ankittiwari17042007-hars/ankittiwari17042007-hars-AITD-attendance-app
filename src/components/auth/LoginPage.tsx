import React from 'react';
import { CurrentUser } from '../../types';
import { AuthGlassModal } from './AuthGlassModal';

interface LoginPageProps {
  onLoginSuccess: (user: CurrentUser) => void;
  onBackToHome: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, onBackToHome }) => {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <AuthGlassModal
        isOpen={true}
        onClose={onBackToHome}
        onLoginSuccess={onLoginSuccess}
      />
    </div>
  );
};
