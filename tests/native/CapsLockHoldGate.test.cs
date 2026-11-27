using System;

internal static class CapsLockHoldGateTests
{
    private static int _assertions;
    private static void Equal(object expected, object actual, string name)
    {
        _assertions++;
        if (!Object.Equals(expected, actual)) throw new Exception(name + ": expected " + expected + ", got " + actual);
    }

    public static int Main()
    {
        var gate = new CapsLockHoldGate();
        Equal(CapsLockHoldGate.Action.StartRecording, gate.Begin(false, true, 100), "dictation starts immediately on key-down");
        Equal(CapsLockHoldGate.Action.None, gate.Begin(false, true, 120), "repeated key-down is ignored");
        Equal(CapsLockHoldGate.Action.StopRecording, gate.Release(130), "key-up stops dictation without a threshold");
        Equal(true, gate.OriginalCapsOn, "original Caps state is retained for restoration");

        Equal(CapsLockHoldGate.Action.StartRecording, gate.Begin(false, false, 1000), "Caps-off session also starts immediately");
        Equal(false, gate.ShouldRecoverMissedRelease(false, 1001, 1500), "a transient async-key false sample cannot release the key");
        gate.NotePhysicalKeyDown(1200);
        Equal(false, gate.ShouldRecoverMissedRelease(false, 2000, 1500), "a repeated key-down extends missed-release recovery");
        Equal(true, gate.ShouldRecoverMissedRelease(false, 2700, 1500), "a genuinely missing key-up recovers after the grace interval");
        Equal(CapsLockHoldGate.Action.StopRecording, gate.Release(2700), "recovered key-up stops dictation");

        Equal(CapsLockHoldGate.Action.StartRecording, gate.Begin(false, false, 3000), "a new session starts immediately after recovery");
        Equal(CapsLockHoldGate.Action.StopRecording, gate.Release(3001), "rapid physical release stops the started session");

        Equal(CapsLockHoldGate.Action.CommandToggle, gate.Begin(true, true, 2000), "Shift+Caps remains an immediate command toggle");
        Equal(true, gate.IsCommand, "command gesture is distinguishable for Caps restoration");
        Equal(false, gate.ShouldRecoverMissedRelease(false, 2100, 1500), "command key-up gets the same false-sample grace");
        Equal(CapsLockHoldGate.Action.None, gate.Release(9100), "command key-up does not stop unrelated dictation");
        Equal(false, gate.IsCommand, "command state clears after release");

        Equal(CapsLockHoldGate.Action.StartRecording, gate.Begin(false, false, 10000), "interrupt test starts immediately");
        Equal(CapsLockHoldGate.Action.StopRecording, gate.Interrupt(10500), "interruption releases active dictation");

        Equal(CapsLockHoldGate.Action.StartRecording, gate.Begin(false, true, 20000), "new session can start after interruption");
        Equal(CapsLockHoldGate.Action.StopRecording, gate.Release(20001), "sub-second hold requires no wait");

        Equal(CapsLockHoldGate.Action.None, gate.Release(30000), "stray key-up is ignored");
        Console.WriteLine("PASS: " + _assertions + " Caps Lock hold-gate assertions");
        return 0;
    }
}
