using NAudio.CoreAudioApi;
using NAudio.Wave;
using System.Diagnostics;
using System.Text.Json;
using System.Collections.Concurrent;

if (args.Contains("--silent-test")) {
    using var output = new WasapiOut();
    output.Init(new SilenceProvider(output.OutputWaveFormat));
    output.Play();
    Thread.Sleep(25000);
    return;
}
var input = new ConcurrentQueue<Command>();
bool done=false;
Console.CancelKeyPress += (_,e)=>{e.Cancel=true; Volatile.Write(ref done,true);};
if (!args.Contains("--list")) new Thread(()=>{
    try{
        while(Console.ReadLine() is string line)
            if(JsonSerializer.Deserialize<Command>(line) is {} command) input.Enqueue(command);
    } finally { Volatile.Write(ref done,true); }
}){IsBackground=true}.Start();

using var devices=new MMDeviceEnumerator();
using var playback=new Playback(inspectEdge: args.Contains("--list"));
var sessions=new Dictionary<string,Channel>();
var paused=new HashSet<string>();
var windows=new Dictionary<string,(nint Window,string Display)>();
var sharedOwners=new HashSet<string>();
if(args.Contains("--list")) Thread.Sleep(1200);
var rules=new Dictionary<string,double>();
long scan=0, report=0, received=0;
int fade=1200;
try {
    while(!Volatile.Read(ref done)){
        long now=Environment.TickCount64;
        bool update=now>=report;
        while(input.TryDequeue(out var msg)){
            received=now;
            fade=Math.Clamp(msg.fade,100,5000);
            rules=msg.gains;
            update=true;
            paused=new HashSet<string>(msg.pause??[]);
            playback.Update(paused);
        }
        if(now-received>3000 && (rules.Count>0 || paused.Count>0)){
            rules.Clear();
            update=true;
            paused=new();
            playback.Update(Array.Empty<string>());
        }
        if(now>=scan){
            scan=now+1000;
            update=true;
            using var device=devices.GetDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia);
            var manager=device.AudioSessionManager;
            manager.RefreshSessions();
            var list=manager.Sessions;
            var seen=new HashSet<string>();
            for(int i=0;i<list.Count;i++){
                var s=list[i];
                try{
                    if(s.IsSystemSoundsSession || s.GetProcessID==0 || (int)s.State==2) continue;
                    string id=s.GetSessionInstanceIdentifier;
                    seen.Add(id);
                    if(sessions.ContainsKey(id)) continue;
                    using var process=Process.GetProcessById((int)s.GetProcessID);
                    var key=WindowPlacement.AudioKey(process.ProcessName,process.Id);
                    sessions[id]=new Channel(s,key);
                    s=null;
                }catch(ArgumentException){} finally{s?.Dispose();}
            }
            foreach(var id in sessions.Keys.Where(k=>!seen.Contains(k)).ToArray()){
                sessions[id].Dispose();
                sessions.Remove(id);
            }
        }
        if(update){
            if(sessions.Values.Any(c=>EdgePlayback.IsRoute(c.Name) || c.Name=="msedge") || paused.Any(EdgePlayback.IsRoute))
                windows=EdgePlayback.Routes(WindowPlacement.EdgeWindows(),out sharedOwners);
            else {
                windows.Clear();
                sharedOwners.Clear();
            }
            EdgePlayback.ExcludeSharedVolumes(rules,sharedOwners);
        }
        foreach(var c in sessions.Values){
            // While a session supports playback commands, leave its original
            // level intact. Otherwise fade using the saved fallback level.
            bool supported=paused.Contains(c.Name) &&
                playback.Status(c.Name) is "checking" or "playing" or "paused" or "paused by AudioFocus" or "manual override";
            c.Tick(now,rules,fade,supported);
        }
        if(now>=report){
            report=now+250;
            var displays=WindowPlacement.Scan();
            var groups=sessions.Values.ToLookup(c=>c.Name);
            // Browsers can drop their audio endpoint while paused. Keep the
            // route visible until focus returns or the user releases it.
            var names=groups.Select(g=>g.Key).Union(paused.Where(name=>playback.Status(name)=="paused by AudioFocus")).ToHashSet();
            names.RemoveWhere(n=>EdgePlayback.Shared(n) && !windows.ContainsKey(n));
            if(names.Any(EdgePlayback.IsRoute)){
                foreach(var (key,route) in windows){
                    if(!EdgePlayback.Shared(key)) continue;
                    var owner=EdgePlayback.Owner(key);
                    if(!groups.Contains(owner) && !names.Any(n=>EdgePlayback.IsRoute(n) && EdgePlayback.Owner(n)==owner)) continue;
                    names.Add(key);
                    displays[key]=route.Display;
                }
                // Even when all sibling windows are minimised, never offer
                // a process slider in place of their per-window rules.
                names.ExceptWith(sharedOwners);
            }
            Console.WriteLine(JsonSerializer.Serialize(names.Order().Select(name=>{
                bool shared=EdgePlayback.Shared(name);
                string owner=shared?EdgePlayback.Owner(name):name;
                var channels=groups[owner];
                return new{
                    name,display=displays.GetValueOrDefault(name),shared,
                    count=channels.Count(),playback=playback.Status(name),muted=channels.Any() && channels.All(c=>c.Muted),
                    level=(int)Math.Round(channels.Select(c=>c.Level).DefaultIfEmpty().Max()*100),
                    active=channels.Any(c=>(int)c.Session.State==1),manual=channels.Any(c=>c.Manual)
                };
            })));
            if(args.Contains("--list")) break;
        }
        Thread.Sleep(25);
    }
} finally {foreach(var c in sessions.Values) c.Dispose();}

record Command(int fade,Dictionary<string,double> gains,string[]? pause=null);
class Channel(AudioSessionControl session,string name):IDisposable{
    public AudioSessionControl Session=>session;
    public string Name=>name;
    SimpleAudioVolume Volume=>session.SimpleAudioVolume;
    public float Level=>Volume.Volume;
    public bool Muted=>Volume.Mute;
    public bool Manual {get;private set;}
    float baseline,last,from,target;
    long start;
    int duration;
    bool owned;
    public void Tick(long now,Dictionary<string,double> rules,int fade,bool leaveAtNormal){
        if(!rules.TryGetValue(Name,out double gain)){
            Restore();
            Manual=false;
            return;
        }
        if(Manual) return;
        var current=Level;
        if(!owned){
            baseline=last=target=current;
            owned=true;
        }
        if(Math.Abs(current-last)>.002){
            Manual=true;
            owned=false;
            return;
        }
        var next=leaveAtNormal?baseline:baseline*(float)Math.Clamp(gain,0,1);
        if(next!=target){
            start=now;
            duration=fade;
            from=current;
            target=next;
        }
        if(current==target || duration==0) return;
        double t=Math.Clamp((now-start)/(double)duration,0,1);
        float value=t>=1?target:from+(target-from)*(float)(t*t*(3-2*t));
        if(value!=current){
            Volume.Volume=value;
            last=Level;
        }
    }
    void Restore(){
        if(!owned) return;
        if(Math.Abs(Level-last)<=.002 && last!=baseline) Volume.Volume=baseline;
        owned=false;
    }
    public void Dispose(){
        try{Restore();}catch(Exception e){Console.Error.WriteLine(e.Message);}
        session.Dispose();
    }
}
