import { Link, useLocation } from 'react-router';
import { readToken } from '../auth/session';
import { BANK_NAME } from '../brand';
import { Notifications } from './Notifications';
import { SignOutButton } from './SignOutButton';

type HeaderProps = {
  label?: string | undefined;
  signedIn?: boolean;
  userEmail?: string | undefined;
};

/**
 * The links beside the name: the documents, and the way back, to the dashboard with a session or
 * to sign-in without one; with a session, a call to the help desk too (VC-3). A link to the
 * screen already shown is left out.
 */
function headerLinks(pathname: string) {
  const links = [{ to: '/documents', text: 'Documents' }];
  if (readToken()) {
    links.push(
      { to: '/dashboard', text: 'Dashboard' },
      { to: '/call', text: 'Call the help desk' },
    );
  } else {
    links.push({ to: '/login', text: 'Sign in' });
  }
  return links.filter(({ to }) => to !== pathname);
}

export function Header({ label, signedIn = false, userEmail }: HeaderProps) {
  const { pathname } = useLocation();
  return (
    <header className="site-header">
      <div className="header-start">
        <div className="brand">
          <div className="brand-mark">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="8"
                stroke="currentColor"
                strokeOpacity="0.6"
                strokeWidth="1.5"
              />
              <circle cx="12" cy="12" r="3.5" fill="currentColor" />
            </svg>
          </div>
          <span className="brand-name">{BANK_NAME}</span>
        </div>
        <nav className="header-nav" aria-label="Site">
          {headerLinks(pathname).map(({ to, text }) => (
            <Link key={to} to={to} className="header-link">
              {text}
            </Link>
          ))}
        </nav>
      </div>
      {label && (
        <span className="header-label">
          <span className="header-dot" />
          {label}
        </span>
      )}
      {signedIn && (
        <div className="header-account">
          <Notifications />
          {userEmail && <span className="header-email">{userEmail}</span>}
          <SignOutButton />
        </div>
      )}
    </header>
  );
}
