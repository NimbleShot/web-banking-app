// Loads Jitsi's IFrame API script once per visit (VC-3). The page's security policy admits it from
// the JaaS origin only.
import type { MeetingConstructor } from './meeting';

let loading: Promise<MeetingConstructor> | undefined;

/** Jitsi's meeting constructor, loading `src` the first time; a failed load can be tried again. */
export function loadMeeting(src: string): Promise<MeetingConstructor> {
  if (window.JitsiMeetExternalAPI) return Promise.resolve(window.JitsiMeetExternalAPI);
  loading ??= new Promise<MeetingConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(new Error('the meeting script did not load'));
    };
    script.onload = () => {
      if (window.JitsiMeetExternalAPI) resolve(window.JitsiMeetExternalAPI);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}
