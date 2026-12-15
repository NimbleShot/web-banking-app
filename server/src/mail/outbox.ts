// The in-memory mailer: keeps every message instead of sending it (docs/decisions/0001, 0012).
import type { HelpDeskCallMessage, Mailer, PasscodeMessage } from './mailer';

export class OutboxMailer implements Mailer {
  /** Every passcode message sent, oldest first. */
  readonly messages: PasscodeMessage[] = [];
  /** Every help desk call notice sent, oldest first (VC-2). */
  readonly calls: HelpDeskCallMessage[] = [];

  async sendPasscode(message: PasscodeMessage): Promise<void> {
    this.messages.push({ ...message });
  }

  async sendHelpDeskCall(message: HelpDeskCallMessage): Promise<void> {
    this.calls.push({ ...message });
  }

  /** Every passcode message sent to `email` (lowercased), oldest first. */
  sentTo(email: string): PasscodeMessage[] {
    return this.messages.filter((message) => message.to === email);
  }
}
