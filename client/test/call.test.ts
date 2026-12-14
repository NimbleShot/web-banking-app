import { describe, expect, it } from '@jest/globals';
import type { Failure } from '../src/api/outcome';
import {
  CALLS_UNAVAILABLE_MESSAGE,
  callFailureMessage,
  meetingRoomName,
  meetingScriptUrl,
} from '../src/call/meeting';
import { contentSecurityPolicy, MEETING_ORIGIN } from '../src/security-policy';

const CALL = {
  domain: '8x8.vc',
  appId: 'vpaas-magic-cookie-0123456789abcdef',
  room: 'helpdesk-0123456789abcdef0123456789abcdef',
  token: 'a.b.c',
};

const problem = (code: string, retryAfter: number | null = null): Failure => ({
  kind: 'problem',
  status: code === 'RATE_LIMITED' ? 429 : 503,
  code: code as 'RATE_LIMITED',
  fields: {},
  retryAfter,
});

describe('VC-3 the call screen', () => {
  it("[VC-3] the meeting's script and room come from the call's answer, from the one origin the page's policy admits for scripts and frames", () => {
    expect(meetingScriptUrl(CALL)).toBe(
      'https://8x8.vc/vpaas-magic-cookie-0123456789abcdef/external_api.js',
    );
    expect(meetingRoomName(CALL)).toBe(
      'vpaas-magic-cookie-0123456789abcdef/helpdesk-0123456789abcdef0123456789abcdef',
    );
    expect(meetingScriptUrl(CALL).startsWith(`${MEETING_ORIGIN}/`)).toBe(true);
    const policy = contentSecurityPolicy('https://api.example.com').split('; ');
    expect(policy).toContain(`script-src 'self' ${MEETING_ORIGIN}`);
    expect(policy).toContain(`frame-src ${MEETING_ORIGIN}`);
  });

  it('[VC-3] a refused call says why: calls off or a failed email, the hourly limit with its wait, or no answer', () => {
    expect(callFailureMessage(problem('CALLS_UNAVAILABLE'))).toBe(CALLS_UNAVAILABLE_MESSAGE);
    expect(callFailureMessage(problem('RATE_LIMITED', 60))).toBe(
      "You've started several calls this hour. Wait 1 minute and try again.",
    );
    expect(callFailureMessage(problem('RATE_LIMITED', 3000))).toBe(
      "You've started several calls this hour. Wait 50 minutes and try again.",
    );
    expect(callFailureMessage(problem('RATE_LIMITED'))).toBe(
      "You've started several calls this hour. Wait a while and try again.",
    );
    expect(callFailureMessage({ kind: 'network' })).toBe(
      "We couldn't reach the bank. Check your connection and try again.",
    );
  });
});
