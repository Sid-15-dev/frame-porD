import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { AppRoute } from '../types';
import { LogOut, Menu, X } from 'lucide-react';

interface HeaderProps {
  route: AppRoute;
  onNavigate: (next: AppRoute) => void;
  user: User | null;
  authReady: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: AppRoute; label: string }> = [
  { id: 'gallery', label: 'Gallery' },
  { id: 'texts', label: 'Texts' },
  { id: 'studio', label: 'Cutout Studio' },
  { id: 'upload', label: 'Upload' },
];

export function Header({
  route,
  onNavigate,
  user,
  authReady,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const firstName = user?.displayName?.split(' ')[0] || 'Account';

  return (
    <header className="sticky top-0 z-40 bg-[#f6f6f3]/92 backdrop-blur-sm border-b border-[#e5e5e0]">
      <div className="max-w-[1360px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => {
            onNavigate('gallery');
            setMobileNavOpen(false);
          }}
          className="font-display text-xl font-bold tracking-tight text-[#141413] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8] rounded-sm"
        >
          Dropframe
        </button>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8] rounded-sm ${
                  active
                    ? 'text-[#141413]'
                    : 'text-[#5c5c57] hover:text-[#141413]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#141413]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-[#141413] bg-white border border-[#e5e5e0] rounded-lg hover:bg-[#fafaf8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8]"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User avatar'}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : null}
                <span className="max-w-[110px] truncate">{firstName}</span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-52 bg-white border border-[#e5e5e0] rounded-xl shadow-lg py-1.5 z-50">
                  <div className="px-3.5 py-2 border-b border-[#efefe9]">
                    <p className="text-sm font-medium text-[#141413] truncate">
                      {user.displayName || 'Contributor'}
                    </p>
                    <p className="text-xs text-[#5c5c57] truncate mt-0.5">
                      Signed in with Google
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-[#141413] hover:bg-[#f6f6f3] flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-[#5c5c57]" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={!authReady}
              className="px-4 py-2 text-sm font-medium text-white bg-[#141413] rounded-lg hover:bg-[#2a2a28] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8]"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
            onClick={() => setMobileNavOpen((prev) => !prev)}
            className="md:hidden p-2 rounded-lg text-[#141413] hover:bg-[#e9e9e3] transition-colors cursor-pointer"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileNavOpen && (
        <nav
          aria-label="Mobile"
          className="md:hidden border-t border-[#e5e5e0] bg-[#f6f6f3] px-5 py-3 flex items-center gap-5 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileNavOpen(false);
                }}
                className={`text-sm font-medium py-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#141413] underline underline-offset-4 decoration-2'
                    : 'text-[#5c5c57]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
