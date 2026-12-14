// A help desk call on the page (VC-3, docs/decisions/0024): where Jitsi's script and the meeting
// are, from the API's answer, and what a refused call says. No DOM here, so the unit tests load it.
import type { components } from '../../../api/generated/schema';
import { failureMessage, type Failure } from '../api/outcome';

export type HelpDeskCall = components['schemas']['HelpDeskCall'];

/** What the page uses of Jitsi's IFrame API (`external_api.js`). */
export type MeetingOptions = {
  roomName: string;
  jwt: string;
  parentNode: HTMLElement;
  width: string;
  height: string;
};
export type Meeting = {
  addListener(event: 'readyToClose', listener: () => void): void;
  dispose(): void;
};
export type MeetingConstructor = new (domain: string, options: MeetingOptions) => Meeting;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: MeetingConstructor;
  }
}

/** Jitsi's script for the bank's JaaS app. */
export const meetingScriptUrl = (call: HelpDeskCall) =>
  `https://${call.domain}/${call.appId}/external_api.js`;

/** The meeting's full name, as JaaS wants it: the app id, a slash, the call's room. */
export const meetingRoomName = (call: HelpDeskCall) => `${call.appId}/${call.room}`;

export const CALLS_UNAVAILABLE_MESSAGE =
  "The help desk can't take video calls right now. Try again later, or ask the chat.";
export const MEETING_FAILED_MESSAGE =
  "The video call couldn't load. Check your connection and try again.";

/** The message for a call the API refused or never answered (an ended session is handled apart). */
export function callFailureMessage(failure: Failure): string {
  if (failure.kind === 'problem' && failure.code === 'CALLS_UNAVAILABLE') {
    return CALLS_UNAVAILABLE_MESSAGE;
  }
  if (failure.kind === 'problem' && failure.code === 'RATE_LIMITED') {
    const minutes = failure.retryAfter === null ? null : Math.ceil(failure.retryAfter / 60);
    const wait =
      minutes === null ? 'a while' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    return `You've started several calls this hour. Wait ${wait} and try again.`;
  }
  return failureMessage(failure);
}
