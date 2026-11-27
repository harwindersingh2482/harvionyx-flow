import { describe, expect, it } from 'vitest';
import { createRecordingStateMachine } from '../src/audio/recording-state';

describe('recording state machine', () => {
  it('enforces the normal start, stop, processing and completion path', () => {
    const machine = createRecordingStateMachine();
    expect(machine.send('START')).toBe('starting');
    expect(machine.send('START')).toBe('starting');
    expect(machine.send('STARTED')).toBe('recording');
    expect(machine.send('STOP')).toBe('stopping');
    expect(machine.send('PROCESSING')).toBe('processing');
    expect(machine.send('COMPLETE')).toBe('completed');
    expect(machine.send('RESET')).toBe('idle');
  });

  it('cancels cleanly and does not permit duplicate sessions', () => {
    const machine = createRecordingStateMachine();
    machine.send('START');
    expect(machine.send('START')).toBe('starting');
    expect(machine.send('CANCEL')).toBe('cancelled');
    expect(machine.send('RESET')).toBe('idle');
  });

  it('routes microphone and save failures to error and supports recovery', () => {
    const machine = createRecordingStateMachine();
    expect(machine.send('FAIL')).toBe('error');
    machine.send('RESET'); machine.send('START'); machine.send('STARTED');
    machine.send('STOP'); machine.send('FAIL');
    expect(machine.state).toBe('error');
    expect(machine.send('RESET')).toBe('idle');
  });

  it('ignores stale stop and completion events outside a recording session', () => {
    const machine = createRecordingStateMachine();
    expect(machine.send('STOP')).toBe('idle');
    expect(machine.send('COMPLETE')).toBe('idle');
  });
});
