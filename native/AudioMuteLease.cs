internal interface IAudioMuteEndpoint
{
    bool IsMuted { get; }
    void SetMuted(bool muted);
}

internal sealed class AudioMuteLease
{
    private readonly IAudioMuteEndpoint _endpoint;
    private bool _originalMuted;
    private bool _changed;
    internal bool IsActive { get; private set; }

    internal AudioMuteLease(IAudioMuteEndpoint endpoint) { _endpoint = endpoint; }

    internal void Mute()
    {
        if (IsActive) return;
        _originalMuted = _endpoint.IsMuted;
        if (!_originalMuted) { _endpoint.SetMuted(true); _changed = true; }
        IsActive = true;
    }

    internal void Restore()
    {
        if (!IsActive) return;
        try
        {
            // Restore only if output is still muted by this lease. If the user
            // changed the mute state while dictation was active, respect that.
            if (_changed && _endpoint.IsMuted) _endpoint.SetMuted(_originalMuted);
        }
        finally { IsActive = false; _changed = false; }
    }
}
