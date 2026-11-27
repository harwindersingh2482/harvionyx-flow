export type RecordingState = 'idle' | 'starting' | 'recording' | 'stopping' | 'processing' | 'completed' | 'cancelled' | 'error';
export type RecordingEvent = 'START' | 'STARTED' | 'STOP' | 'PROCESSING' | 'COMPLETE' | 'CANCEL' | 'FAIL' | 'RESET';

const transitions: Record<RecordingState, Partial<Record<RecordingEvent, RecordingState>>> = {
  idle: { START: 'starting', FAIL: 'error' },
  starting: { STARTED: 'recording', CANCEL: 'cancelled', FAIL: 'error' },
  recording: { STOP: 'stopping', CANCEL: 'cancelled', FAIL: 'error' },
  stopping: { PROCESSING: 'processing', CANCEL: 'cancelled', FAIL: 'error' },
  processing: { COMPLETE: 'completed', CANCEL: 'cancelled', FAIL: 'error' },
  completed: { RESET: 'idle' },
  cancelled: { RESET: 'idle' },
  error: { RESET: 'idle' },
};

export function createRecordingStateMachine(initial: RecordingState = 'idle') {
  let state = initial;
  return Object.freeze({
    get state() { return state; },
    send(event: RecordingEvent): RecordingState {
      state = transitions[state][event] || state;
      return state;
    },
  });
}
