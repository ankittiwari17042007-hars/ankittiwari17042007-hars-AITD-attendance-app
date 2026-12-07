import React from 'react';
import { GraduationCap, LogIn, Menu, X } from 'lucide-react';

interface PublicNavbarProps {
  onOpenLogin: () => void;
}

export const PublicNavbar: React.FC<PublicNavbarProps> = ({ onOpenLogin }) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);

  React.useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileMenuOpen]);

  const navLinks = [
    { label: 'Overview', href: '#about' },
    { label: 'Academics', href: '#academics' },
    { label: 'Facilities', href: '#facilities' },
    { label: 'Gallery', href: '#gallery' },
  ];

  return (
    <header className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80 text-slate-100">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 sm:gap-6 h-16 sm:h-18">
          {/* Zone 1: Clean single-line Brand Wordmark */}
          <a
            href="#top"
            className="flex items-center space-x-2 sm:space-x-2.5 min-w-0 flex-1 min-h-[44px] group rounded-lg"
            aria-label="AITD Attendance Manager — Back to top"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white border border-indigo-400/30 shrink-0">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
            </div>
            <span className="font-display font-bold text-sm sm:text-lg tracking-tight text-white truncate">
              AITD Attendance Manager
            </span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-200"
          >
            {navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="py-2 hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0 rounded"
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Primary Login CTA */}
          <div className="hidden sm:flex items-center shrink-0">
            <button
              type="button"
              id="header-login-button"
              onClick={onOpenLogin}
              className="inline-flex items-center space-x-2 px-5 py-2.5 min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white font-semibold text-sm transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Login</span>
            </button>
          </div>

          {/* Mobile controls */}
          <div className="flex sm:hidden items-center space-x-1.5 shrink-0">
            <button
              type="button"
              id="mobile-login-quick"
              onClick={onOpenLogin}
              className="inline-flex items-center space-x-1 px-3 py-2 min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Login</span>
            </button>
            <button
              type="button"
              id="mobile-menu-toggle"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-primary-nav"
            >
              {isMobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {isMobileMenuOpen && (
        <nav
          id="mobile-primary-nav"
          aria-label="Mobile navigation"
          className="md:hidden bg-slate-900 border-b border-slate-800 px-4 pt-2 pb-4 space-y-1.5"
        >
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setIsMobileMenuOpen(false)}
              className="block px-3 py-3 min-h-[44px] rounded-lg text-sm font-medium text-slate-200 hover:text-white hover:bg-slate-800"
            >
              {link.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
};
