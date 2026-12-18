using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;

internal sealed class DesktopWindow : Form
{
    private const string AppTitle = "AudioFocus Desktop";
    private const string SupportUrl = "https://buymeacoffee.com/jaylange";
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly Label startup = new() {
        Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "Starting AudioFocus…", ForeColor = Color.FromArgb(115, 235, 193)
    };
    private readonly LocalServer server;
    private readonly CancellationTokenSource shutdown = new();
    private readonly NotifyIcon tray;
    private readonly ContextMenuStrip menu = new();
    private readonly ToolStripMenuItem toggle = new("Start") { Enabled = false };
    private readonly ToolStripMenuItem calibrate = new("Recalibrate") { Enabled = false };
    private readonly CalibrationTarget target;
    private readonly System.Windows.Forms.Timer checkOpen = new() { Interval = 250 };
    private readonly bool diagnostics;
    private bool ready, enabled, camera, quitting, notified;
    private string summary = "Starting…";
    private string? targetDevice;
    private double? targetFraction;
    private double? targetVertical;
    private long lastReport;

    public DesktopWindow(LocalServer server, EventWaitHandle reopen, bool diagnostics)
    {
        this.server = server;
        this.diagnostics = diagnostics;
        Text = AppTitle;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        BackColor = web.DefaultBackgroundColor = Color.FromArgb(16, 21, 28);
        MinimumSize = new Size(500, 470);
        var area = Screen.PrimaryScreen!.WorkingArea;
        Size = new Size(Math.Min(1060, area.Width - 48), Math.Min(1060, area.Height - 54));
        Controls.Add(web);
        Controls.Add(startup);

        target = new CalibrationTarget(() => Post("capture"), () =>
        {
            Post("cancel");
            EndTarget();
        });
        menu.Items.Add("Open AudioFocus", null, (_, _) => Restore());
        toggle.Click += (_, _) =>
        {
            if (!enabled && !camera) Restore();
            Post(enabled || camera ? "stop" : "start");
        };
        calibrate.Click += (_, _) => { Restore(); Post("recalibrate"); };
        menu.Items.Add(toggle);
        menu.Items.Add(calibrate);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit AudioFocus", null, async (_, _) => await QuitAsync());
        tray = new NotifyIcon { Icon = Icon, Text = AppTitle, ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += (_, _) => Restore();

        checkOpen.Tick += (_, _) => { if (reopen.WaitOne(0)) Restore(); };
        checkOpen.Start();
        Resize += (_, _) => { if (WindowState == FormWindowState.Minimized) HideToTray(); };
        FormClosing += (_, e) =>
        {
            if (quitting || e.CloseReason != CloseReason.UserClosing) return;
            e.Cancel = true;
            HideToTray();
        };
        Shown += async (_, _) => await InitializeAsync();
    }

    private async Task InitializeAsync()
    {
        try
        {
            await server.StartAsync(shutdown.Token);
            _ = WatchServerAsync(shutdown.Token);
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                       "AudioFocus", "WebView2");
            // Hiding the window must not suspend the camera sampler or mixer watchdog.
            var options = new CoreWebView2EnvironmentOptions(
                "--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding");
            var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
            if (quitting) return;
            await web.EnsureCoreWebView2Async(env);
            if (quitting) return;
            web.AllowExternalDrop = false;
            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = true;
            core.NavigationStarting += (_, e) => e.Cancel = e.Uri != LocalServer.Home;
            core.NewWindowRequested += (_, e) =>
            {
                // Keep the controller local. Only a user gesture on its support link may leave the app.
                e.Handled = true;
                if (quitting || !e.IsUserInitiated || core.Source != LocalServer.Home || e.Uri != SupportUrl) return;
                try
                {
                    using var browser = System.Diagnostics.Process.Start(
                        new System.Diagnostics.ProcessStartInfo(SupportUrl) { UseShellExecute = true });
                }
                catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
                {
                    MessageBox.Show(this, $"Could not open your browser. Visit {SupportUrl} to support AudioFocus.",
                        AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
            };
            core.PermissionRequested += (_, e) =>
            {
                if (e.Uri != LocalServer.Home || e.PermissionKind != CoreWebView2PermissionKind.Camera)
                    e.State = CoreWebView2PermissionState.Deny;
            };
            core.WebMessageReceived += Receive;
            core.NavigationCompleted += (_, e) =>
            {
                if (quitting) return;
                if (!e.IsSuccess)
                {
                    startup.Text = "Unable to load AudioFocus. Quit from the tray and reopen.";
                    return;
                }
                startup.Visible = false;
                ready = true;
                toggle.Enabled = calibrate.Enabled = true;
                web.Focus();
                Report();
            };
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                $"if (window === window.top && location.href === '{LocalServer.Home}') window.audioFocusDefaults = {server.Defaults()};");
            if (!quitting) core.Navigate(LocalServer.Home);
        }
        catch (Exception ex) when (!quitting)
        {
            Restore();
            MessageBox.Show(this, ex.Message, "Could not start AudioFocus", MessageBoxButtons.OK, MessageBoxIcon.Error);
            await QuitAsync();
        }
        catch (Exception) when (quitting) { }
    }

    private async Task WatchServerAsync(CancellationToken token)
    {
        try { await server.WatchAsync(token); }
        catch (Exception error) when (!token.IsCancellationRequested)
        {
            tray.ShowBalloonTip(5000, "AudioFocus server unavailable", error.Message, ToolTipIcon.Warning);
        }
        catch (Exception) when (token.IsCancellationRequested) { }
    }

    private void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (quitting || e.Source != LocalServer.Home) return;
        try
        {
            using var json = JsonDocument.Parse(e.WebMessageAsJson);
            var data = json.RootElement;
            if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("type", out var type)) return;
            switch (type.GetString())
            {
                case "state":
                    var next = data.GetProperty("enabled").GetBoolean();
                    var preview = data.TryGetProperty("camera", out var state) && state.GetBoolean();
                    var message = data.GetProperty("summary").GetString() ?? "";
                    if (message.Length > 96) message = message[..96];
                    if (enabled != next || camera != preview || message != summary)
                    {
                        enabled = next;
                        summary = message;
                        camera = preview;
                        toggle.Text = enabled ? "Stop && restore" : camera ? "Stop camera" : "Start";
                        Text = tray.Text = string.IsNullOrWhiteSpace(summary) ? AppTitle : $"{AppTitle} · {summary}";
                        Report();
                    }
                    else if (diagnostics && Environment.TickCount64 - lastReport >= 1000) Report();
                    break;
                case "target":
                    targetDevice = data.GetProperty("deviceId").GetString();
                    targetFraction = data.GetProperty("fraction").GetDouble();
                    targetVertical = data.TryGetProperty("vertical", out var vertical) ? vertical.GetDouble() : .5;
                    target.Show(targetDevice ?? "", targetFraction.Value, data.GetProperty("label").GetString() ?? "",
                                data.GetProperty("hint").GetString() ?? "", targetVertical.Value);
                    Report();
                    break;
                case "hideTarget":
                    EndTarget();
                    break;
            }
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException or FormatException)
        {
            System.Diagnostics.Debug.WriteLine(ex.Message);
        }
    }

    private void Post(string command)
    {
        if (ready && web.CoreWebView2?.Source == LocalServer.Home)
            web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = command }));
    }

    private void EndTarget()
    {
        if (targetDevice == null) return;
        target.Hide();
        targetDevice = null;
        targetFraction = null;
        targetVertical = null;
        if (!quitting) Restore();
    }

    private void Restore()
    {
        if (quitting) return;
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        if (target.Visible) target.Activate();
        else web.Focus();
        Report();
    }

    private void HideToTray()
    {
        if (!Visible || quitting) return;
        if (target.Visible)
        {
            Post("cancel");
            target.Hide();
            targetDevice = null;
            targetFraction = null;
            targetVertical = null;
        }
        Hide();
        if (!notified)
        {
            notified = true;
            tray.ShowBalloonTip(2500, "AudioFocus is in the tray",
                "Double-click to open. Right-click to stop tracking or quit.", ToolTipIcon.Info);
        }
        Report();
    }

    private async Task QuitAsync()
    {
        if (quitting) return;
        quitting = true;
        checkOpen.Stop();
        shutdown.Cancel();
        EndTarget();
        tray.Visible = false;
        if (ready)
        {
            Post("stop");
            await Task.Delay(300); // Let the local page release its stream and send the restore request.
        }
        Report();
        Close();
    }

    private void Report()
    {
        if (!diagnostics) return;
        lastReport = Environment.TickCount64;
        try
        {
            File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "status.json"),
                JsonSerializer.Serialize(new { ready, enabled, summary, hidden = !Visible, quitting,
                                                targetDevice, targetFraction, targetVertical, timestamp = DateTime.UtcNow }));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !IsDisposed)
        {
            shutdown.Cancel();
            checkOpen.Dispose();
            tray.Dispose();
            menu.Dispose();
            target.Dispose();
            shutdown.Dispose();
        }
        base.Dispose(disposing);
    }
}
