using System;
using System.Runtime.InteropServices;

// Lets a mouse button (middle, or the Back / Forward side buttons) be the
// dictation shortcut. The chosen button is taken over while this runs: it is
// reported as "down" / "up" lines and not passed on to other applications, so
// holding it to dictate does not also scroll or go back a page.
internal static class MouseHook
{
    private const int WH_MOUSE_LL = 14;
    private const int HC_ACTION = 0;
    private const int WM_QUIT = 0x0012;
    private const int WM_MBUTTONDOWN = 0x0207;
    private const int WM_MBUTTONUP = 0x0208;
    private const int WM_XBUTTONDOWN = 0x020B;
    private const int WM_XBUTTONUP = 0x020C;
    private const uint LLMHF_INJECTED = 0x01;
    private const int VK_SHIFT = 0x10;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int x; public int y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSLLHOOKSTRUCT
    {
        public POINT pt;
        public uint mouseData;
        public uint flags;
        public uint time;
        public UIntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public UIntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
    }

    private delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, HookProc callback, IntPtr module, uint threadId);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr GetModuleHandle(string moduleName);
    [DllImport("user32.dll")]
    private static extern int GetMessage(out MSG message, IntPtr window, uint min, uint max);
    [DllImport("user32.dll")]
    private static extern bool TranslateMessage(ref MSG message);
    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessage(ref MSG message);
    [DllImport("user32.dll")]
    private static extern bool PeekMessage(out MSG message, IntPtr window, uint min, uint max, uint remove);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostThreadMessage(uint threadId, uint message, UIntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int virtualKey);

    private static readonly HookProc Callback = HookCallback;
    private static readonly object StateLock = new object();
    private static IntPtr _hook = IntPtr.Zero;
    private static uint _threadId;
    private static int _button; // 0 = middle, 1 = Back (XBUTTON1), 2 = Forward (XBUTTON2)
    private static bool _down;
    private static bool _command;
    private static System.Threading.Timer _heartbeat;

    // The button a message is about: 0, 1, 2, or -1 for anything else.
    private static int ButtonOf(int message, uint mouseData)
    {
        if (message == WM_MBUTTONDOWN || message == WM_MBUTTONUP) return 0;
        if (message == WM_XBUTTONDOWN || message == WM_XBUTTONUP)
        {
            uint which = (mouseData >> 16) & 0xFFFF;
            return which == 1 ? 1 : which == 2 ? 2 : -1;
        }
        return -1;
    }

    private static void Release()
    {
        lock (StateLock)
        {
            if (!_down) return;
            _down = false;
            bool wasCommand = _command;
            _command = false;
            if (!wasCommand) KeyboardHook.WriteEvent("up");
        }
    }

    private static IntPtr HookCallback(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code == HC_ACTION)
        {
            int message = wParam.ToInt32();
            if (message == WM_MBUTTONDOWN || message == WM_MBUTTONUP || message == WM_XBUTTONDOWN || message == WM_XBUTTONUP)
            {
                MSLLHOOKSTRUCT mouse = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                if ((mouse.flags & LLMHF_INJECTED) == 0 && ButtonOf(message, mouse.mouseData) == _button)
                {
                    bool press = message == WM_MBUTTONDOWN || message == WM_XBUTTONDOWN;
                    if (press)
                    {
                        bool missedRelease;
                        lock (StateLock) { missedRelease = _down; }
                        // A second press with no release in between means the release was
                        // lost (the lock screen took it, say): end the hold instead of
                        // leaving the recording running.
                        if (missedRelease) Release();
                        else
                        {
                            lock (StateLock)
                            {
                                _down = true;
                                _command = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
                                KeyboardHook.WriteEvent(_command ? "command-toggle" : "down");
                            }
                        }
                        return new IntPtr(1);
                    }
                    bool tracked;
                    lock (StateLock) { tracked = _down; }
                    if (tracked) { Release(); return new IntPtr(1); }
                }
            }
        }
        return CallNextHookEx(_hook, code, wParam, lParam);
    }

    private static void ReadControlCommands()
    {
        try
        {
            string command;
            while ((command = Console.ReadLine()) != null)
            {
                if (command == "stop") break;
                KeyboardHook.HandleCommand(command);
            }
        }
        catch { }
        PostThreadMessage(_threadId, WM_QUIT, UIntPtr.Zero, IntPtr.Zero);
    }

    public static int Run(string button)
    {
        if (button == "middle") _button = 0;
        else if (button == "back") _button = 1;
        else if (button == "forward") _button = 2;
        else { Console.Error.WriteLine("Unknown mouse button: " + button); return 5; }
        _threadId = GetCurrentThreadId();
        MSG initialMessage;
        PeekMessage(out initialMessage, IntPtr.Zero, 0, 0, 0);
        _heartbeat = new System.Threading.Timer(_ => { lock (StateLock) { if (_down && !_command) KeyboardHook.WriteEvent("held"); } }, null, 250, 250);
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; PostThreadMessage(_threadId, WM_QUIT, UIntPtr.Zero, IntPtr.Zero); };
        AppDomain.CurrentDomain.ProcessExit += (_, __) => { Release(); AudioDucker.Restore(); };
        System.Threading.Tasks.Task.Run((Action)ReadControlCommands);
        _hook = SetWindowsHookEx(WH_MOUSE_LL, Callback, GetModuleHandle(null), 0);
        if (_hook == IntPtr.Zero)
        {
            Console.Error.WriteLine("SetWindowsHookEx (mouse) failed: " + Marshal.GetLastWin32Error());
            _heartbeat.Dispose();
            return 2;
        }
        KeyboardHook.WriteEvent("ready");
        MSG message;
        int result;
        while ((result = GetMessage(out message, IntPtr.Zero, 0, 0)) > 0)
        {
            TranslateMessage(ref message);
            DispatchMessage(ref message);
        }
        Release();
        AudioDucker.Restore();
        _heartbeat.Dispose();
        UnhookWindowsHookEx(_hook);
        return result < 0 ? 3 : 0;
    }
}
