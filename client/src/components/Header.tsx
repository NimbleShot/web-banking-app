import { Link } from 'react-router';
import { BANK_NAME } from '../brand';
import { Notifications } from './Notifications';
import { SignOutButton } from './SignOutButton';

type HeaderProps = {
  label?: string | undefined;
  signedIn?: boolean;
  userEmail?: string | undefined;
};

export function Header({ label, signedIn = false, userEmail }: HeaderProps) {
  return (
    <header className="site-header">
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
      <Link to="/documents" className="header-docs">
        Documents
      </Link>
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
