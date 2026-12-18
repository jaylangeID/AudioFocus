using System.Runtime.InteropServices;
using System.Text;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;

// Core Audio gives us a process ID. Windows media controls give us only the
// shared Edge app ID. Compare titles locally only to resolve a pending pause
// (or an explicit diagnostic). Never emit either caption or title.
internal static class EdgePlayback
{
    public static bool IsRoute(string name) => name.StartsWith("msedge@", StringComparison.OrdinalIgnoreCase);

    // A shared window has its own playback key, but only the browser process
    // has a Windows volume control.
    internal static string Owner(string key) => key.Split('-', 2)[0];
    internal static bool Shared(string key) => IsRoute(key) && key.Contains('-');

    // Window keys control individual players only. Discard stale process gains
    // as soon as another window opens, even between controller messages.
    internal static void ExcludeSharedVolumes(Dictionary<string, double> gains, HashSet<string> sharedOwners)
    {
        foreach (var key in gains.Keys.Where(Shared).ToArray()) gains.Remove(key);
        foreach (var owner in sharedOwners) gains.Remove(owner);
        if (sharedOwners.Count > 0) gains.Remove("msedge");
    }

    // Count minimised windows before filtering them out. They can still be
    // playing on this endpoint even though they have no routable display.
    internal static Dictionary<string, (nint Window, string Display)> Routes(
        Dictionary<string, (nint Window, string Display)> windows, out HashSet<string> sharedOwners)
    {
        var result = new Dictionary<string, (nint, string)>();
        sharedOwners = new(StringComparer.OrdinalIgnoreCase);
        foreach (var group in windows.GroupBy(w => Owner(w.Key)))
        {
            bool shared = group.Count() > 1;
            if (shared) sharedOwners.Add(group.Key);
            foreach (var (key, route) in group)
                if (route.Display.Length != 0) result[shared ? key : group.Key] = route;
        }
        return result;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(nint hwnd, StringBuilder buffer, int size);

    public static Dictionary<string, Session> Match(Session[] players)
    {
        // Bound the total metadata wait even if a tab stops responding.
        var titles = Task.WhenAll(players.Select(async player =>
            (await player.TryGetMediaPropertiesAsync())?.Title ?? ""))
            .WaitAsync(TimeSpan.FromMilliseconds(600)).GetAwaiter().GetResult();
        var captions = new Dictionary<string, string>();
        foreach (var (key, route) in Routes(WindowPlacement.EdgeWindows(), out _))
        {
            var text = new StringBuilder(4096);
            if (GetWindowTextW(route.Window, text, text.Capacity) > 0) captions[key] = text.ToString();
        }
        return UniqueMatches(captions, titles).ToDictionary(m => m.Key, m => players[m.Value]);
    }

    // Never use enumeration order, the currently active player, or a partial
    // keyword. A duplicate in either direction makes the pairing uncertain.
    internal static Dictionary<string, int> UniqueMatches(Dictionary<string, string> captions, string[] titles)
    {
        var candidates = new List<(string Route, int Index)>();
        foreach (var (route, caption) in captions)
            for (int i = 0; i < titles.Length; ++i)
                if (ContainsTitle(caption, titles[i].Trim())) candidates.Add((route, i));

        return candidates.Where(m => candidates.Count(c => c.Route == m.Route) == 1 &&
                                     candidates.Count(c => c.Index == m.Index) == 1)
                         .ToDictionary(m => m.Route, m => m.Index);
    }

    private static bool ContainsTitle(string caption, string title)
    {
        if (title.Count(char.IsLetterOrDigit) < 6) return false;
        int offset = 0;
        while ((offset = caption.IndexOf(title, offset, StringComparison.OrdinalIgnoreCase)) >= 0)
        {
            int end = offset + title.Length;
            if ((offset == 0 || !char.IsLetterOrDigit(caption[offset - 1])) &&
                (end == caption.Length || !char.IsLetterOrDigit(caption[end]))) return true;
            offset++;
        }
        return false;
    }
}
