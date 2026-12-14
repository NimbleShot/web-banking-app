import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, attempt } from '../api/client';
import { authHeaders } from '../auth/session';
import { useSessionEnd } from '../auth/useSessionEnd';
import { loadMeeting } from '../call/loadMeeting';
import {
  callFailureMessage,
  type HelpDeskCall,
  MEETING_FAILED_MESSAGE,
  meetingRoomName,
  meetingScriptUrl,
} from '../call/meeting';
import { FormAlert } from '../components/Alerts';
import { GlassCard } from '../components/GlassCard';
import { Page } from '../components/Page';

const TITLE_ID = 'call-title';

type CallState =
  | { kind: 'starting' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; call: HelpDeskCall };

/**
 * VC-3: one call to the help desk per visit to this screen, shown in the page. Leaving the meeting
 * goes back to the dashboard.
 */
export function Call() {
  const endIfExpired = useSessionEnd();
  const navigate = useNavigate();
  const [state, setState] = useState<CallState>({ kind: 'starting' });
  const started = useRef(false);
  const stage = useRef<HTMLDivElement>(null);

  // Each start emails the help desk, so it runs once, also when development runs effects twice.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void attempt(() => api.POST('/api/v1/calls', { headers: authHeaders() })).then((result) => {
      if (result.ok) {
        setState({ kind: 'ready', call: result.data });
        return;
      }
      if (endIfExpired(result.failure)) return;
      setState({ kind: 'failed', message: callFailureMessage(result.failure) });
    });
  }, [endIfExpired]);

  const call = state.kind === 'ready' ? state.call : null;
  useEffect(() => {
    const parentNode = stage.current;
    if (!call || !parentNode) return;
    let meeting: { dispose(): void } | undefined;
    let current = true;
    loadMeeting(meetingScriptUrl(call)).then(
      (Meeting) => {
        if (!current) return;
        const joined = new Meeting(call.domain, {
          roomName: meetingRoomName(call),
          jwt: call.token,
          parentNode,
          width: '100%',
          height: '100%',
        });
        joined.addListener('readyToClose', () => void navigate('/dashboard'));
        meeting = joined;
      },
      () => {
        if (current) setState({ kind: 'failed', message: MEETING_FAILED_MESSAGE });
      },
    );
    return () => {
      current = false;
      meeting?.dispose();
    };
  }, [call, navigate]);

  return (
    <Page title="Help desk call" signedIn contentClassName="page-content-call">
      <GlassCard className="call-card" labelledBy={TITLE_ID}>
        <h1 id={TITLE_ID} className="call-title">
          Help desk call
        </h1>
        {state.kind === 'failed' ? (
          <>
            <FormAlert title={state.message} />
            <Link to="/dashboard" className="button-ghost call-back">
              Back to the dashboard
            </Link>
          </>
        ) : (
          <>
            <p className="call-status" role="status">
              {state.kind === 'starting'
                ? 'Calling the help desk…'
                : 'The help desk has been told and will join you here.'}
            </p>
            <div ref={stage} className="call-stage" />
          </>
        )}
      </GlassCard>
    </Page>
  );
}
