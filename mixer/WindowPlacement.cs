using Microsoft.Win32.SafeHandles;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

internal static class WindowPlacement
{
    // Missing key means no eligible window. An empty value means the same
    // audio route has sizeable windows on different displays.
    public static Dictionary<string, string> Scan()
    {
        var areas = new Dictionary<string, Dictionary<nint, long>>(StringComparer.OrdinalIgnoreCase);
        var processes = new Dictionary<int, string?>();
        EachWindow((window, pid, monitor, size) =>
        {
            if (!processes.TryGetValue(pid, out string? name))
                processes[pid] = name = ProcessName(pid);
            if (string.IsNullOrEmpty(name)) return;
            if (IsEdge(name)) name = EdgeKey(pid);
            if (!areas.TryGetValue(name, out var displays)) areas[name] = displays = new();
            displays[monitor] = Math.Max(displays.GetValueOrDefault(monitor), size);
        });

        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var devices = new Dictionary<nint, string>();
        foreach (var (name, displays) in areas)
        {
            var largest = displays.MaxBy(d => d.Value);
            // Ignore small secondary panels but don't guess which of two
            // substantial windows hosts the media.
            if (displays.Any(d => d.Key != largest.Key && d.Value >= largest.Value / 4))
            {
                result[name] = "";
                continue;
            }
            if (!devices.TryGetValue(largest.Key, out var device))
            {
                device = Device(largest.Key);
                if (device == null) continue;
                devices[largest.Key] = device;
            }
            result[name] = device;
        }
        return result;
    }

    private static string? Device(nint monitor)
    {
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        return GetMonitorInfoW(monitor, ref info) && !string.IsNullOrEmpty(info.Device) ? info.Device : null;
    }

    // Several windows can belong to one Edge process and share an audio route.
    public static Dictionary<string, (nint Window, string Display)> EdgeWindows()
    {
        var windows = new Dictionary<string, (nint Window, string Display)>(StringComparer.OrdinalIgnoreCase);
        var processes = new Dictionary<int, bool>();
        EachWindow((window, pid, monitor, _) =>
        {
            if (!processes.TryGetValue(pid, out bool edge))
                processes[pid] = edge = ProcessName(pid) is string name && IsEdge(name);
            if (!edge) return;
            // An empty display participates in shared endpoint detection only.
            var device = monitor == 0 ? "" : Device(monitor) ?? "";
            windows[$"{EdgeKey(pid)}-{window:X}"] = (window, device);
        }, includeMinimised: true);
        return windows;
    }

    private static bool IsEdge(string name) => name.Equals("msedge", StringComparison.OrdinalIgnoreCase);
    private static string EdgeKey(int pid) => $"msedge@{pid}";

    // Chromium delegates sound to a child process. Resolve it when a session
    // first appears, leaving monitor changes to the regular window scan.
    public static string AudioKey(string name, int audioPid)
    {
        if (!IsEdge(name) || audioPid <= 0) return name;
        try
        {
            using var child = Process.GetProcessById(audioPid);
            if (!IsEdge(child.ProcessName)) return name;
            if (FindEdgeWindow(audioPid).count > 0) return EdgeKey(audioPid);

            using var snapshot = CreateToolhelp32Snapshot(2 /* TH32CS_SNAPPROCESS */, 0);
            var entry = new ProcessEntry { Size = Marshal.SizeOf<ProcessEntry>() };
            if (snapshot.IsInvalid || !Process32FirstW(snapshot, ref entry)) return name;
            var parents = new Dictionary<int, int>();
            do
            {
                if (entry.Executable.Equals("msedge.exe", StringComparison.OrdinalIgnoreCase))
                    parents[entry.Id] = entry.Parent;
            } while (Process32NextW(snapshot, ref entry));

            int pid = audioPid;
            var born = child.StartTime.ToUniversalTime();
            while (parents.Remove(pid, out int parentId) && parents.ContainsKey(parentId))
            {
                // A parent may have exited and its PID may now belong to another
                // browser. Never attach the audio service to a newer process.
                using var parent = Process.GetProcessById(parentId);
                var started = parent.StartTime.ToUniversalTime();
                if (!IsEdge(parent.ProcessName) || parent.SessionId != child.SessionId || started > born)
                    break;
                pid = parentId;
                born = started;
                if (FindEdgeWindow(pid).count > 0) break;
            }
            return pid == audioPid ? name : EdgeKey(pid);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or Win32Exception)
        {
            return name;
        }
    }

    // Several windows of one browser can share a monitor and a mixer route.
    // Don't choose a media control target unless there is only one window.
    public static nint EdgeWindow(int browserPid) =>
        browserPid > 0 && ProcessName(browserPid) is string name && IsEdge(name)
            ? FindEdgeWindow(browserPid).single : 0;

    private static (int count, nint single) FindEdgeWindow(int browserPid)
    {
        int count = 0;
        nint match = 0;
        EachWindow((window, _, monitor, _) =>
        {
            count++;
            if (monitor != 0) match = window;
        }, browserPid, includeMinimised: true);
        return (count, count == 1 ? match : 0);
    }

    private static void EachWindow(Action<nint, int, nint, long> visit, int onlyPid = 0, bool includeMinimised = false)
    {
        EnumWindows((window, _) =>
        {
            if (!IsWindowVisible(window)) return true;
            bool minimised = IsIconic(window);
            if (minimised && !includeMinimised) return true;
            if (GetWindowThreadProcessId(window, out int pid) == 0 || pid <= 0 ||
                (onlyPid != 0 && pid != onlyPid)) return true;
            int exStyle = GetWindowLongW(window, GwlExStyle);
            if ((exStyle & (WsExToolWindow | WsExNoActivate)) != 0) return true;
            if ((exStyle & WsExAppWindow) == 0 && GetWindow(window, GwOwner) != 0) return true;
            if (DwmGetWindowAttribute(window, DwmwaCloaked, out int cloaked, sizeof(int)) == 0 && cloaked != 0)
                return true;

            Rect rect;
            if (minimised)
            {
                // GetWindowRect may describe a tiny icon. Use the restored
                // size to apply the same small-window filter as visible apps.
                var placement = new Placement { Length = Marshal.SizeOf<Placement>() };
                if (!GetWindowPlacement(window, ref placement)) return true;
                rect = placement.NormalPosition;
            }
            else if (!GetWindowRect(window, out rect)) return true;
            int width = rect.Right - rect.Left, height = rect.Bottom - rect.Top;
            if (width < 160 || height < 100) return true;

            // Windows picks the display with the largest intersecting area.
            var monitor = minimised ? 0 : MonitorFromWindow(window, 0);
            if (minimised || monitor != 0) visit(window, pid, monitor, (long)width * height);
            return true;
        }, 0);
    }

    private static string? ProcessName(int pid)
    {
        try
        {
            using var process = Process.GetProcessById(pid);
            return process.ProcessName;
        }
        // A window may disappear during enumeration or belong to a protected app.
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or Win32Exception)
        {
            return null;
        }
    }

    private const int GwlExStyle = -20, WsExToolWindow = 0x80, WsExNoActivate = 0x08000000,
        WsExAppWindow = 0x40000, GwOwner = 4, DwmwaCloaked = 14;

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct Placement
    {
        public int Length, Flags, ShowCommand;
        public int MinX, MinY, MaxX, MaxY;
        public Rect NormalPosition;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MonitorInfo
    {
        public int Size;
        public Rect Monitor, Work;
        public int Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ProcessEntry
    {
        public int Size, Usage, Id;
        public nuint Heap;
        public int Module, Threads, Parent, Priority, Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Executable;
    }

    [DllImport("kernel32.dll")] private static extern SafeFileHandle CreateToolhelp32Snapshot(int flags, int pid);
    [DllImport("kernel32.dll")] private static extern bool Process32FirstW(SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll")] private static extern bool Process32NextW(SafeFileHandle snapshot, ref ProcessEntry entry);

    private delegate bool EnumWindowProc(nint window, nint data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowProc callback, nint data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern bool IsIconic(nint window);
    [DllImport("user32.dll")] private static extern int GetWindowLongW(nint window, int index);
    [DllImport("user32.dll")] private static extern nint GetWindow(nint window, int command);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(nint window, out Rect rect);
    [DllImport("user32.dll")] private static extern bool GetWindowPlacement(nint window, ref Placement placement);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(nint window, int attribute, out int value, int size);
    [DllImport("user32.dll")] private static extern nint MonitorFromWindow(nint window, int flags);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out int pid);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfoW(nint monitor, ref MonitorInfo info);
}
