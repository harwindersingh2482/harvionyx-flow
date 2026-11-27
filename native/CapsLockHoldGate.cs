internal sealed class CapsLockHoldGate
{
    internal enum Action { None, CommandToggle, StartRecording, StopRecording }
    private long _lastPhysicalDownMs;
    private bool _tracking;
    private bool _command;
    private bool _active;
    internal bool OriginalCapsOn { get; private set; }
    internal bool IsTracking { get { return _tracking; } }
    internal bool IsActive { get { return _active; } }
    internal bool IsCommand { get { return _command; } }

    internal CapsLockHoldGate() { }

    internal Action Begin(bool command, bool capsOn, long nowMs)
    {
        if (_tracking) return Action.None;
        _tracking = true;
        _command = command;
        _active = false;
        _lastPhysicalDownMs = nowMs;
        OriginalCapsOn = capsOn;
        if (command) return Action.CommandToggle;
        _active = true;
        return Action.StartRecording;
    }

    internal void NotePhysicalKeyDown(long nowMs) { if (_tracking) _lastPhysicalDownMs = nowMs; }

    internal bool ShouldRecoverMissedRelease(bool keyIsDown, long nowMs, long graceMs)
    {
        if (!_tracking) return false;
        if (keyIsDown) { _lastPhysicalDownMs = nowMs; return false; }
        return nowMs - _lastPhysicalDownMs >= graceMs;
    }

    internal Action Release(long nowMs)
    {
        if (!_tracking) return Action.None;
        Action result = !_command && _active ? Action.StopRecording : Action.None;
        Reset();
        return result;
    }

    internal Action Interrupt(long nowMs) { return Release(nowMs); }

    private void Reset()
    {
        _tracking = false;
        _command = false;
        _active = false;
        _lastPhysicalDownMs = 0;
    }
}
