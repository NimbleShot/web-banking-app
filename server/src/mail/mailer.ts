// Sending passcodes (docs/decisions/0001) and help desk call notices (docs/decisions/0024). The
// outbox implements it in tests and development.
import type { PasscodePurpose } from '../services/passcodes';

export type PasscodeMessage = {
  /** The lowercased email address. */
  to: string;
  purpose: PasscodePurpose;
  /** The 6-digit passcode. */
  passcode: string;
};

/** A call waiting for the help desk (VC-2). */
export type HelpDeskCallMessage = {
  /** The help desk's address. */
  to: string;
  /** Who is calling: the signed-in user's email. */
  callerEmail: string;
  /** Joins the call's room as the help desk; it holds a meeting token, so it is never logged. */
  joinUrl: string;
};

export type Mailer = {
  sendPasscode(message: PasscodeMessage): Promise<void>;
  sendHelpDeskCall(message: HelpDeskCallMessage): Promise<void>;
};
