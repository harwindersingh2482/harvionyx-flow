using System;

internal sealed class FakeAudioEndpoint : IAudioMuteEndpoint
{
    internal bool Muted;
    internal int Writes;
    public bool IsMuted { get { return Muted; } }
    public void SetMuted(bool muted) { Muted = muted; Writes++; }
}

internal static class AudioMuteLeaseTests
{
    private static int _assertions;
    private static void Equal(object expected, object actual, string name)
    {
        _assertions++;
        if (!Object.Equals(expected, actual)) throw new Exception(name + ": expected " + expected + ", got " + actual);
    }

    public static int Main()
    {
        var endpoint = new FakeAudioEndpoint();
        var lease = new AudioMuteLease(endpoint);
        lease.Mute();
        Equal(true, endpoint.Muted, "mute begins during active recording");
        lease.Mute();
        Equal(1, endpoint.Writes, "repeated recording state does not remute or overwrite the saved state");
        lease.Restore();
        Equal(false, endpoint.Muted, "release restores the original unmuted state");
        Equal(false, lease.IsActive, "lease clears after restore");

        endpoint.Muted = true;
        int writesBeforeAlreadyMuted = endpoint.Writes;
        lease.Mute();
        Equal(writesBeforeAlreadyMuted, endpoint.Writes, "an already-muted output is left alone");
        lease.Restore();
        Equal(true, endpoint.Muted, "pre-existing mute remains enabled");

        endpoint.Muted = false;
        lease.Mute();
        endpoint.Muted = false; // The user unmuted while recording.
        lease.Restore();
        Equal(false, endpoint.Muted, "restore does not override a user unmute");

        Console.WriteLine("PASS: " + _assertions + " audio mute lease assertions");
        return 0;
    }
}
