using System.Diagnostics;
using System.Runtime.InteropServices;
using Windows.Media.Control;
using Windows.Media.Core;
using Windows.Media.Playback;

var routes = EdgePlayback.Routes(new() {
    ["msedge@42-A"] = (10, "Left"),
    ["msedge@42-B"] = (11, "Centre"),
    ["msedge@76-C"] = (12, "Another screen")
}, out var sharedOwners);
if (routes.Count != 3 || routes["msedge@42-A"].Display != "Left" || routes["msedge@42-B"].Display != "Centre"
    || routes["msedge@76"].Window != 12 || routes.ContainsKey("msedge@42"))
    throw new Exception("Shared and dedicated browsers must retain separate playback targets.");
Console.WriteLine("PASS Two shared Edge windows plus a separate browser");

var gains = new Dictionary<string, double> {
    ["msedge@42-A"] = 0.1, ["msedge@42-B"] = 0.3, ["msedge@42"] = 0.1,
    ["msedge"] = 0.1, ["msedge@76"] = 0.25, ["zen"] = 0.3
};
EdgePlayback.ExcludeSharedVolumes(gains, sharedOwners);
if (gains.Count != 2 || gains["msedge@76"] != 0.25 || gains["zen"] != 0.3)
    throw new Exception("Shared windows and stale owner gains must never change a shared endpoint.");
Console.WriteLine("PASS Shared Edge Windows volume stays untouched");

// A minimised window counts for ownership but cannot receive a new screen
// assignment or pause command. Its window handle is unchanged.
var pair = new Dictionary<string, (nint Window, string Display)> {
    ["msedge@42-A"] = (10, "Left"),
    ["msedge@42-B"] = (11, "")
};
var oneVisible = EdgePlayback.Routes(pair, out sharedOwners);
if (oneVisible.Count != 1 || !oneVisible.ContainsKey("msedge@42-A"))
    throw new Exception("Minimising a sibling must keep only the visible window's per-window route.");
void CheckShared()
{
    var pending = new Dictionary<string, double> {
        ["msedge"] = 0.1, ["msedge@42"] = 0.2, ["msedge@42-A"] = 0.3, ["msedge@76"] = 0.4
    };
    EdgePlayback.ExcludeSharedVolumes(pending, sharedOwners);
    if (pending.Count != 1 || pending["msedge@76"] != 0.4)
        throw new Exception("A minimised sibling's endpoint must remain protected.");
}
CheckShared();
pair["msedge@42-A"] = (10, "");
if (EdgePlayback.Routes(pair, out sharedOwners).Count != 0)
    throw new Exception("Minimised windows cannot be playback targets.");
CheckShared();
pair["msedge@42-A"] = (10, "Left");
pair["msedge@42-B"] = (11, "Centre");
if (EdgePlayback.Routes(pair, out sharedOwners).Count != 2)
    throw new Exception("Both routes must return when the windows are restored.");
CheckShared();
pair.Remove("msedge@42-B");
if (!EdgePlayback.Routes(pair, out sharedOwners).ContainsKey("msedge@42") || sharedOwners.Count != 0)
    throw new Exception("Closing the sibling should return the remaining window to dedicated volume.");
Console.WriteLine("PASS Minimised Edge siblings keep shared volume protected until closed");

// Synthetic examples only. Titles must identify exactly one player and window.
var captions = new Dictionary<string, string> {
    ["msedge@1"] = "Evening music - Edge",
    ["msedge@2"] = "Site | LIVE sports | Microsoft Edge"
};
var mapping = EdgePlayback.UniqueMatches(captions, ["Live sports", "Evening music"]);
if (mapping.Count != 2 || mapping["msedge@1"] != 1 || mapping["msedge@2"] != 0 ||
    EdgePlayback.UniqueMatches(captions, ["Evening music", "Evening music"]).Count != 0 ||
    EdgePlayback.UniqueMatches(captions, ["Evening", "Evening music"]).Count != 0 ||
    EdgePlayback.UniqueMatches(captions, ["", "sportswear", "vening", "Edge"]).Count != 0)
    throw new Exception("Invalid Edge playback match.");
captions["msedge@2"] = "Evening music - other site";
if (EdgePlayback.UniqueMatches(captions, ["Evening music"]).Count != 0)
    throw new Exception("One title matched multiple windows.");
Console.WriteLine("PASS Edge player matching rejects duplicate and partial titles");
if (args.Contains("--routing-only")) return;

const string name = "AudioFocusSilentFixture";
if (Process.GetCurrentProcess().ProcessName != name ||
    Process.GetProcessesByName(name).Length != 1 ||
    SetCurrentProcessExplicitAppUserModelID(name) != 0)
    throw new InvalidOperationException("Run a single instance of the fixture using its own executable.");

var manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
GlobalSystemMediaTransportControlsSession[] Matches() => manager.GetSessions()
    .Where(s => string.Equals(s.SourceAppUserModelId, name, StringComparison.OrdinalIgnoreCase)).ToArray();

if (Matches().Length != 0)
    throw new InvalidOperationException("The fixture's media app ID is already in use.");

// No external audio input or speaker volume changes. The WAV contains only zeros.
var file = Path.Combine(AppContext.BaseDirectory, "Silence.wav");
WriteSilence(file);
using var player = new MediaPlayer();
player.Source = MediaSource.CreateFromUri(new Uri(file));
player.Play();
await Verify(() => player.PlaybackSession.PlaybackState == MediaPlaybackState.Playing &&
    Matches().Length == 1, "Fixture is the sole session for this app ID");
var session = Matches().Single();

var worker = new Playback();
void RequestPause()
{
    // Refuse to control a session that has vanished, changed, or become ambiguous.
    var current = Matches().Single();
    if (current.SourceAppUserModelId != name || !current.Equals(session))
        throw new InvalidOperationException("The fixture's original media session is missing.");
    worker.Update([name]);
}
bool Paused() => player.PlaybackSession.PlaybackState == MediaPlaybackState.Paused;
bool Playing() => player.PlaybackSession.PlaybackState == MediaPlaybackState.Playing;

try
{
    await Verify(() => worker.Status(name) == "playing", "Worker recognises the silent player");
    RequestPause();
    await Verify(() => Paused() && worker.Status(name) == "paused by AudioFocus", "Focus loss pauses");
    worker.Update([]);
    await Verify(() => Playing() && worker.Status(name) == "playing", "Focus return resumes");

    player.Pause();
    await Verify(() => Paused() && worker.Status(name) == "paused", "Player paused independently");
    RequestPause();
    await Task.Delay(500);
    worker.Update([]);
    await Task.Delay(500);
    await Verify(() => Paused() && worker.Status(name) == "paused", "Prior pause preserved");

    player.Play();
    await Verify(() => Playing() && worker.Status(name) == "playing", "Player restarted");
    RequestPause();
    await Verify(() => Paused() && worker.Status(name) == "paused by AudioFocus", "Paused before exit");
}
finally
{
    worker.Dispose();
}
await Verify(Playing, "Worker shutdown resumes its own pause");

static async Task Verify(Func<bool> condition, string description)
{
    var timeout = Stopwatch.StartNew();
    while (!condition())
    {
        if (timeout.Elapsed > TimeSpan.FromSeconds(5)) throw new TimeoutException(description);
        await Task.Delay(80);
    }
    Console.WriteLine($"PASS {description}");
}

static void WriteSilence(string path)
{
    const int rate = 44100, bytes = 30 * rate * 2;
    using var wav = new BinaryWriter(File.Create(path));
    wav.Write("RIFF"u8);
    wav.Write(36 + bytes);
    wav.Write("WAVEfmt "u8);
    wav.Write(16);             // PCM header length
    wav.Write((short)1);       // PCM
    wav.Write((short)1);       // mono
    wav.Write(rate);
    wav.Write(rate * 2);
    wav.Write((short)2);
    wav.Write((short)16);
    wav.Write("data"u8);
    wav.Write(bytes);
    wav.Write(new byte[bytes]);
}

[DllImport("shell32.dll", CharSet = CharSet.Unicode)]
static extern int SetCurrentProcessExplicitAppUserModelID(string appId);
