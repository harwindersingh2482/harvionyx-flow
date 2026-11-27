using System.Diagnostics;

internal static class AcceptanceLauncher
{
    private static void Main()
    {
        const string project = @"C:\Users\harwi\Downloads\wispr flow\harvionyx-flow";
        var start = new ProcessStartInfo
        {
            FileName = System.IO.Path.Combine(project, "node_modules", "electron", "dist", "electron.exe"),
            Arguments = ".",
            WorkingDirectory = project,
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        Process.Start(start);
    }
}
