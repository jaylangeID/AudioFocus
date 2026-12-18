using System.Diagnostics;
using System.Net;
using System.Text.Json;

internal sealed class LocalServer : IDisposable
{
    internal const string Home = "http://127.0.0.1:48327/";
    private readonly HttpClient client = new(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false })
    {
        Timeout = TimeSpan.FromMilliseconds(650),
        MaxResponseContentBufferSize = 1024 * 1024
    };
    private readonly string root;
    private Process? owned;

    public LocalServer()
    {
        // Shortcuts can be launched from any working directory.
        var parent = new DirectoryInfo(AppContext.BaseDirectory);
        while (parent != null && !File.Exists(Path.Combine(parent.FullName, "server.js")))
            parent = parent.Parent;
        root = parent?.FullName ?? throw new FileNotFoundException("Run AudioFocus from its desktop build folder.");
    }

    public string Defaults()
    {
        var path = Path.Combine(root, "desktop", "initial-settings.json");
        if (!File.Exists(path)) return "{}";
        using var data = JsonDocument.Parse(File.ReadAllText(path));
        return JsonSerializer.Serialize(data.RootElement);
    }

    private async Task<bool> ReadyAsync(CancellationToken token)
    {
        try
        {
            var page = await client.GetAsync(Home, token);
            using (page)
            {
                var local = await File.ReadAllBytesAsync(Path.Combine(root, "public", "index.html"), token);
                var served = await page.Content.ReadAsByteArrayAsync(token);
                if (page.StatusCode != HttpStatusCode.OK || !served.SequenceEqual(local)
                    || !(await client.GetAsync(Home + "calibration.js", token)).IsSuccessStatusCode)
                    throw new InvalidOperationException("Another service occupies AudioFocus port 48327.");
            }
            return true;
        }
        catch (OperationCanceledException) when (!token.IsCancellationRequested)
        {
            // Windows may retry loopback connections longer than this probe
            // when nothing has bound the port yet.
            return false;
        }
        catch (HttpRequestException e) when (e.HttpRequestError == HttpRequestError.ConnectionError)
        {
            return false;
        }
    }

    public async Task StartAsync(CancellationToken token)
    {
        if (await ReadyAsync(token)) return;
        token.ThrowIfCancellationRequested();
        // Release builds carry their own runtime. Only a source checkout
        // should need Node installed on the user's machine.
        var path = Path.Combine(root, "runtime", "node.exe");
        if (!File.Exists(path))
        {
            if (!File.Exists(Path.Combine(root, "desktop", "AudioFocus.csproj")))
                throw new FileNotFoundException("AudioFocus is missing its runtime. Reinstall or extract the entire ZIP.");
            path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
            if (!File.Exists(path)) path = "node.exe";
        }
        owned = Process.Start(new ProcessStartInfo
        {
            FileName = path,
            ArgumentList = { "server.js", "--no-open", "--managed" },
            WorkingDirectory = root,
            CreateNoWindow = true,
            UseShellExecute = false,
            RedirectStandardInput = true
        }) ?? throw new InvalidOperationException("Could not start Node.js.");
        var timer = Stopwatch.StartNew();
        do
        {
            await Task.Delay(180, token);
            if (await ReadyAsync(token)) return;
            if (owned.HasExited) break;
        } while (timer.Elapsed < TimeSpan.FromSeconds(15));
        throw new InvalidOperationException("AudioFocus could not start the local server. Check port 48327 and the app installation.");
    }

    // One watcher, started after startup, runs on the host's UI context.
    // StartAsync probes first, so a replacement external listener is reused
    // and ends this loop without acquiring ownership.
    public async Task WatchAsync(CancellationToken token)
    {
        int attempts = 0;
        while (owned != null)
        {
            long started = Environment.TickCount64;
            await owned.WaitForExitAsync(token);
            token.ThrowIfCancellationRequested();
            owned.Dispose();
            owned = null;
            if (Environment.TickCount64 - started >= 60_000) attempts = 0;
            if (attempts >= 3)
                throw new InvalidOperationException("The local server stopped repeatedly. Quit and reopen AudioFocus.");
            await Task.Delay(500 << attempts++, token);
            try { await StartAsync(token); }
            catch (InvalidOperationException) when (owned is { HasExited: true })
            {
                // A failed child may exit even before the readiness check.
                // Count it in the same backoff, never start a second live child.
            }
        }
    }

    public void Dispose()
    {
        client.Dispose();
        if (owned == null) return; // Never stop a separately launched server.
        using (owned)
        {
            if (!owned.HasExited)
            {
                // EOF is also sent if the desktop host terminates unexpectedly.
                owned.StandardInput.Close();
                if (!owned.WaitForExit(5000) && !owned.HasExited)
                    owned.Kill(); // Middleware releases its mixer on stdin EOF.
            }
        }
    }
}
