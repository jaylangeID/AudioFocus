using Windows.Media.Control;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;
using State = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus;

// Match app IDs to registered executables. For Edge, disambiguate that
// app's players by window. All WinRT calls run off the volume/fade thread.
internal sealed class Playback : IDisposable
{
    private static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;
    private readonly AutoResetEvent wake = new(false);
    private readonly Thread worker;
    private volatile bool stopping;
    private volatile HashSet<string> requested = new(Names);
    private volatile Dictionary<string, string>? report;
    private readonly Dictionary<string, string> appNames = new(Names);
    private readonly Dictionary<string, Held> owned = new(Names);
    private readonly HashSet<string> manual = new(Names);
    private readonly Dictionary<string, long> retryAfter = new(Names);

    private readonly bool inspectEdge;

    public Playback(bool inspectEdge = false)
    {
        this.inspectEdge = inspectEdge;
        worker = new Thread(Run) { IsBackground = true, Name = "AudioFocus playback" };
        worker.Start();
    }

    public void Update(IEnumerable<string> pauseNames)
    {
        if (stopping || requested.SetEquals(pauseNames)) return;
        requested = new HashSet<string>(pauseNames, Names);
        wake.Set();
    }

    public string Status(string process)
    {
        var current = report;
        if (current == null) return "checking";
        string fallback = EdgePlayback.IsRoute(process) && current.ContainsKey("msedge")
            ? inspectEdge ? "ambiguous" : requested.Contains(process) ? "checking" : "standby"
            : "unsupported";
        return current.GetValueOrDefault(process, current.GetValueOrDefault("", fallback));
    }

    // Dispose is also called on normal stdin EOF when the server closes.
    public void Dispose()
    {
        requested = new(Names);
        stopping = true;
        wake.Set();
        if (worker.Join(3000)) wake.Dispose();
    }

    private void Run()
    {
        Manager? manager = null;
        long until = long.MaxValue;
        while (true)
        {
            if (stopping)
            {
                if (owned.Count == 0 || Environment.TickCount64 >= until) break;
                if (until == long.MaxValue) until = Environment.TickCount64 + 2200;
            }
            try
            {
                manager ??= Manager.RequestAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2)).GetAwaiter().GetResult();
                var sessions = manager.GetSessions().ToArray();
                var snapshot = new Dictionary<string, string>(Names);
                manual.IntersectWith(requested);
                foreach (var name in retryAfter.Keys.Where(k => !requested.Contains(k)).ToArray())
                    retryAfter.Remove(name);

                // Never transfer resume rights to a replacement player.
                foreach (var (name, held) in owned.ToArray())
                    if (!sessions.Contains(held.Player)) owned.Remove(name);

                foreach (var group in sessions.GroupBy(s => ProcessName(s.SourceAppUserModelId), Names))
                {
                    string name = group.Key;
                    if (name.Length == 0) continue;
                    var matches = group.ToArray();
                    try
                    {
                        if (Names.Equals(name, "msedge"))
                        {
                            snapshot[name] = "ambiguous";
                            ApplyEdge(matches, snapshot);
                        }
                        else if (matches.Length > 1)
                        {
                            // We can safely release our exact session, but can't
                            // choose which of several sessions should be paused.
                            if (owned.TryGetValue(name, out var held)) Apply(name, held.Player, false);
                            snapshot[name] = "ambiguous";
                        }
                        else snapshot[name] = Apply(name, matches[0], !stopping && requested.Contains(name));
                    }
                    catch (Exception) { snapshot[name] = "unavailable"; }
                }
                report = snapshot;
            }
            catch (Exception)
            {
                report = new(Names) { [""] = "unavailable" };
                manager = null;
            }
            wake.WaitOne(stopping ? 80 : manager == null ? 1500 : 200);
        }
    }

    private void ApplyEdge(Session[] players, Dictionary<string, string> snapshot)
    {
        // Always release the exact player we paused, even after the tab caption
        // changes, its window is minimised or its audio endpoint disappears.
        var heldPlayers = new HashSet<Session>();
        foreach (var (key, held) in owned.Where(kv => EdgePlayback.IsRoute(kv.Key)).ToArray())
        {
            heldPlayers.Add(held.Player);
            try { snapshot[key] = Apply(key, held.Player, !stopping && requested.Contains(key)); }
            catch (Exception) { snapshot[key] = "unavailable"; }
        }
        var waiting = requested.Where(EdgePlayback.IsRoute).Where(k => !snapshot.ContainsKey(k)).ToArray();
        if (stopping || (!inspectEdge && waiting.Length == 0)) return;
        foreach (var key in waiting) snapshot[key] = "ambiguous";
        foreach (var (key, player) in EdgePlayback.Match(players))
        {
            if (heldPlayers.Contains(player) || owned.ContainsKey(key)) continue;
            if (!inspectEdge && !waiting.Contains(key)) continue;
            try { snapshot[key] = Apply(key, player, !stopping && requested.Contains(key)); }
            catch (Exception) { snapshot[key] = "unavailable"; }
        }
    }

    private sealed record Held(Session Player, long ConfirmBy)
    {
        public bool Confirmed { get; set; }
    }

    private string Apply(string name, Session session, bool pause)
    {
        var info = session.GetPlaybackInfo();
        if (info == null) return "unavailable";
        long now = Environment.TickCount64;
        if (owned.TryGetValue(name, out var held))
        {
            if (info.PlaybackStatus == State.Paused)
            {
                held.Confirmed = true;
                if (pause) return "paused by AudioFocus";
                if (!info.Controls.IsPlayEnabled || !session.TryPlayAsync().AsTask()
                    .WaitAsync(TimeSpan.FromSeconds(1.5)).GetAwaiter().GetResult())
                    return "resume failed";
                owned.Remove(name);
                return "playing";
            }
            // Windows may acknowledge a pause before status catches up.
            if (!held.Confirmed && now < held.ConfirmBy && info.PlaybackStatus == State.Playing)
                return "paused by AudioFocus";
            owned.Remove(name);
            if (pause && info.PlaybackStatus == State.Playing) manual.Add(name);
        }

        if (manual.Contains(name)) return "manual override";
        if (info.PlaybackStatus == State.Paused) return "paused";
        if (info.PlaybackStatus != State.Playing || !info.Controls.IsPauseEnabled) return "unsupported";
        if (!pause || stopping || !requested.Contains(name)) return "playing";
        if (now < retryAfter.GetValueOrDefault(name)) return "pause failed";
        retryAfter[name] = now + 2000;
        if (!session.TryPauseAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(1.5)).GetAwaiter().GetResult())
            return "pause failed";
        retryAfter.Remove(name);
        owned[name] = new Held(session, Environment.TickCount64 + 900);
        return "paused by AudioFocus";
    }

    private string ProcessName(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return "";
        if (appNames.TryGetValue(id, out var name)) return name;
        // Zen and Firefox use installation-specific hashed IDs. AppsFolder
        // resolves these locally to their Start menu executable. Cache once.
        try
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")!)!;
            dynamic item = shell.NameSpace("shell:AppsFolder").ParseName(id);
            string? path = item?.ExtendedProperty("System.Link.TargetParsingPath") as string;
            if (path != null && path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                return appNames[id] = Path.GetFileNameWithoutExtension(path);
        }
        catch (Exception) { /* Unregistered IDs can still be exact executable names. */ }
        return appNames[id] = id.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? id[..^4] : id;
    }
}
