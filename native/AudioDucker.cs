using System;
using System.Runtime.InteropServices;

internal sealed class CoreAudioEndpointMute : IAudioMuteEndpoint, IDisposable
{
    private const int CLSCTX_ALL = 23;
    private const int E_RENDER = 0;
    private const int E_MULTIMEDIA = 1;
    private static readonly Guid IidAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
    private IAudioEndpointVolume _volume;

    internal CoreAudioEndpointMute()
    {
        IMMDeviceEnumerator enumerator = null;
        IMMDevice device = null;
        try
        {
            enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(E_RENDER, E_MULTIMEDIA, out device));
            object endpoint;
            Guid iid = IidAudioEndpointVolume;
            Marshal.ThrowExceptionForHR(device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out endpoint));
            _volume = (IAudioEndpointVolume)endpoint;
        }
        finally
        {
            if (device != null && Marshal.IsComObject(device)) Marshal.ReleaseComObject(device);
            if (enumerator != null && Marshal.IsComObject(enumerator)) Marshal.ReleaseComObject(enumerator);
        }
    }

    public bool IsMuted
    {
        get { bool muted; Marshal.ThrowExceptionForHR(_volume.GetMute(out muted)); return muted; }
    }

    public void SetMuted(bool muted)
    {
        Guid eventContext = Guid.Empty;
        Marshal.ThrowExceptionForHR(_volume.SetMute(muted, ref eventContext));
    }

    public void Dispose()
    {
        if (_volume != null && Marshal.IsComObject(_volume)) Marshal.ReleaseComObject(_volume);
        _volume = null;
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, uint stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice endpoint);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int classContext, IntPtr activationParameters, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr properties);
        [PreserveSig] int GetId(out IntPtr id);
        [PreserveSig] int GetState(out uint state);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int GetChannelCount(out uint channelCount);
        [PreserveSig] int SetMasterVolumeLevel(float levelDb, ref Guid eventContext);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid eventContext);
        [PreserveSig] int GetMasterVolumeLevel(out float levelDb);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(uint channel, float levelDb, ref Guid eventContext);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid eventContext);
        [PreserveSig] int GetChannelVolumeLevel(uint channel, out float levelDb);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid eventContext);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
        [PreserveSig] int GetVolumeStepInfo(out uint step, out uint stepCount);
        [PreserveSig] int VolumeStepUp(ref Guid eventContext);
        [PreserveSig] int VolumeStepDown(ref Guid eventContext);
        [PreserveSig] int QueryHardwareSupport(out uint hardwareSupportMask);
        [PreserveSig] int GetVolumeRange(out float minDb, out float maxDb, out float incrementDb);
    }
}

internal static class AudioDucker
{
    private static CoreAudioEndpointMute _endpoint;
    private static AudioMuteLease _lease;

    internal static int CheckEndpoint()
    {
        try
        {
            using (var endpoint = new CoreAudioEndpointMute())
            {
                Console.Out.WriteLine("{\"type\":\"audio-status\",\"available\":true,\"alreadyMuted\":" + (endpoint.IsMuted ? "true" : "false") + "}");
                return 0;
            }
        }
        catch (Exception error)
        {
            Console.Out.WriteLine("{\"type\":\"audio-status\",\"available\":false,\"error\":\"" + Escape(error.Message) + "\"}");
            return 1;
        }
        finally { Console.Out.Flush(); }
    }

    internal static void SetMuted(bool muted)
    {
        try
        {
            if (muted)
            {
                if (_lease != null && _lease.IsActive) return;
                _endpoint = new CoreAudioEndpointMute();
                _lease = new AudioMuteLease(_endpoint);
                _lease.Mute();
            }
            else Restore();
        }
        catch (Exception error)
        {
            Console.Out.WriteLine("{\"type\":\"audio-warning\",\"message\":\"System audio could not be muted or restored: " + Escape(error.Message) + "\"}");
            Console.Out.Flush();
            Restore();
        }
    }

    internal static void Restore()
    {
        try { if (_lease != null) _lease.Restore(); }
        catch { }
        finally
        {
            _lease = null;
            if (_endpoint != null) _endpoint.Dispose();
            _endpoint = null;
        }
    }

    private static string Escape(string value) { return (value ?? "Unknown audio error").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ").Substring(0, Math.Min(180, (value ?? "Unknown audio error").Length)); }
}
