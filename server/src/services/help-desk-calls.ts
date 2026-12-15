// Video calls to the help desk (VC-1, VC-2, docs/decisions/0024): a new JaaS room for each call,
// and two meeting tokens for it signed with the bank's JaaS key, the caller's and the help desk's.
import { createPrivateKey, randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import type { Clock } from '../clock';
import type { AppConfig } from '../config';

/** JaaS's meeting host. */
export const MEETING_DOMAIN = '8x8.vc';
/** How long a meeting token admits to its room: one hour. */
export const MEETING_TOKEN_TTL_SECONDS = 3600;
/**
 * How far back a token's "not before" is set, so a JaaS server whose clock is a little behind
 * ours still accepts it.
 */
export const CLOCK_SKEW_SECONDS = 60;

export type CallSettings = NonNullable<AppConfig['calls']>;

/** The signed-in user, from the verified access token and their stored account. */
export type Caller = { userId: string; email: string };

export type StartedCall = {
  domain: string;
  appId: string;
  /** The room's own name; the meeting's full name is `appId/room`. */
  room: string;
  /** The caller's meeting token: this room only, not a moderator. */
  token: string;
  /** Opens the room as the help desk, a moderator; it holds a token, so it is never logged. */
  helpDeskUrl: string;
};

export type CallService = {
  start(caller: Caller): Promise<StartedCall>;
};

export function createCallService({
  settings,
  clock,
}: {
  settings: CallSettings;
  clock: Clock;
}): CallService {
  const key = createPrivateKey(settings.privateKey);

  /** A token JaaS accepts (its documented claims), for `room` only. */
  function meetingToken(
    room: string,
    user: { id: string; name: string; email: string },
    moderator: boolean,
  ): Promise<string> {
    // Times come from the injected clock, never from jose's own reading of Date.now().
    const now = Math.floor(clock.now().getTime() / 1000);
    return new SignJWT({
      room,
      context: {
        user: { ...user, moderator: moderator ? 'true' : 'false' },
        features: {
          livestreaming: false,
          recording: false,
          transcription: false,
          'outbound-call': false,
        },
      },
    })
      .setProtectedHeader({ alg: 'RS256', kid: settings.keyId, typ: 'JWT' })
      .setAudience('jitsi')
      .setIssuer('chat')
      .setSubject(settings.appId)
      .setIssuedAt(now)
      .setNotBefore(now - CLOCK_SKEW_SECONDS)
      .setExpirationTime(now + MEETING_TOKEN_TTL_SECONDS)
      .sign(key);
  }

  return {
    async start(caller) {
      // Lower case: Jitsi lower-cases room names, and the token's room must match it.
      const room = `helpdesk-${randomBytes(16).toString('hex')}`;
      const token = await meetingToken(
        room,
        { id: caller.userId, name: caller.email, email: caller.email },
        false,
      );
      const helpDeskToken = await meetingToken(
        room,
        { id: 'help-desk', name: 'Parsec Bank help desk', email: settings.helpDeskEmail },
        true,
      );
      const helpDeskUrl = `https://${MEETING_DOMAIN}/${settings.appId}/${room}?jwt=${helpDeskToken}`;
      return { domain: MEETING_DOMAIN, appId: settings.appId, room, token, helpDeskUrl };
    },
  };
}
