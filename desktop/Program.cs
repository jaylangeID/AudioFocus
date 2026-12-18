internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        using var instance = new Mutex(false, @"Local\AudioFocus.Desktop", out bool first);
        using var reopen = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\AudioFocus.Open");
        if (!first)
        {
            reopen.Set();
            return;
        }
        try
        {
            using var server = new LocalServer();
            using var window = new DesktopWindow(server, reopen, args.Contains("--diagnostics"));
            Application.Run(window);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "AudioFocus Desktop", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
