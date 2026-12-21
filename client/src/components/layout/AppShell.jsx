import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Header from './Header.jsx';
import LeftSidebar from './LeftSidebar.jsx';
import RightRail from './RightRail.jsx';

/**
 * Authenticated Shreddit 3-column shell matching live 1440x900 geometry:
 * - Left sidebar: 272px expanded / 32px collapsed (>=1200px)
 * - Full-width optional `topHeader` slot (e.g. Community banner spanning feed + right rail, 1034px)
 * - Main feed: 694px (or wider when rightRail is absent / wide mode)
 * - Column gap: 24px
 * - Right rail: 316px sticky
 */
export default function AppShell({
  children,
  rightRail = null,
  topHeader = null,
  wide = false,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  const containerMaxClass = wide
    ? 'max-w-[1200px]'
    : rightRail || topHeader
      ? 'max-w-[1082px]' // 1034px content + 24px horizontal padding each side on sm+
      : 'max-w-[780px]';

  return (
    <div
      className="min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-default)' }}
    >
      <Header onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)} />

      <div className="flex w-full min-h-[calc(100vh-57px)]">
        <LeftSidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 min-w-0">
          {topHeader && (
            <div className={`mx-auto w-full px-4 pt-2 sm:px-6 ${containerMaxClass}`}>
              {topHeader}
            </div>
          )}

          <div
            className={`mx-auto flex w-full justify-center gap-6 px-4 py-4 sm:px-6 ${containerMaxClass}`}
          >
            <div
              className={`w-full min-w-0 ${
                rightRail
                  ? 'max-w-[694px] lg:flex-1'
                  : wide
                    ? 'max-w-[1152px]'
                    : 'max-w-[732px]'
              }`}
            >
              {children}
            </div>

            {rightRail && <RightRail>{rightRail}</RightRail>}
          </div>
        </main>
      </div>
    </div>
  );
}
