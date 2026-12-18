using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

// All calls and callbacks run on the host's PerMonitorV2 UI thread.
internal sealed class CalibrationTarget : Form
{
    readonly Action capture;
    readonly Action cancel;
    string device = "", label = "", hint = "";
    Point marker;

    public CalibrationTarget(Action capture, Action cancel)
    {
        this.capture = capture;
        this.cancel = cancel;
        Text = "AudioFocus calibration";
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        BackColor = Color.FromArgb(16, 21, 28);
    }

    // Clamp the panel, never the target. The requested point stays fixed even
    // at an inner edge on a narrow display or one with a negative origin.
    internal static (Rectangle panel, Point dot) LayoutAt(Rectangle screen, double fraction, int dpi,
                                                         double vertical = .5)
    {
        int x = screen.Left + (int)Math.Round(screen.Width * fraction);
        int y = screen.Top + (int)Math.Round(screen.Height * vertical);
        // Reserve room for the ring at 7% and 93%, even on a small high-DPI display.
        double scale = Math.Min(dpi / 96d, Math.Min(screen.Width / 396d, screen.Height / 396d));
        int width = (int)Math.Round(364 * scale);
        int height = (int)Math.Round(232 * scale);
        int left = Math.Clamp(x - width / 2, screen.Left, screen.Right - width);
        int offset = vertical < .5 ? height / 5 : vertical > .5 ? height - height / 5 : height / 2;
        int top = Math.Clamp(y - offset, screen.Top, screen.Bottom - height);
        return (new Rectangle(left, top, width, height), new Point(x, y));
    }

    // Stack all copy on the inward side of a corner marker. The central
    // marker retains the title above it and the instructions below it.
    internal static (Rectangle title, Rectangle help, Rectangle keys) TextAreas(Size size, int markerY)
    {
        float scale = size.Height / 232f;
        Rectangle Box(int top, int bottom) => Rectangle.FromLTRB(
            (int)(12 * scale), (int)(top * scale), size.Width - (int)(12 * scale), (int)(bottom * scale));
        if (markerY < size.Height / 3) return (Box(82, 137), Box(137, 188), Box(190, 221));
        if (markerY > size.Height * 2 / 3) return (Box(10, 65), Box(65, 116), Box(118, 149));
        return (Box(11, 73), Box(150, 194), Box(194, 222));
    }

    public void Show(string deviceId, double fraction, string label, string hint, double vertical = .5)
    {
        var screen = Array.Find(Screen.AllScreens, s =>
            string.Equals(s.DeviceName, deviceId, StringComparison.OrdinalIgnoreCase));
        if (screen is null || !(fraction > 0 && fraction < 1 && vertical > 0 && vertical < 1))
        {
            CancelTarget();
            return;
        }
        device = screen.DeviceName;
        this.label = label;
        this.hint = hint;
        AccessibleName = $"{label}. {hint}. Space to capture. Escape to cancel.";

        // A move between monitors may change DeviceDpi and Windows may resize
        // the form. Re-apply the geometry after creating the native handle.
        Bounds = LayoutAt(screen.Bounds, fraction, DeviceDpi, vertical).panel;
        if (!Visible) base.Show();
        var (panel, dot) = LayoutAt(screen.Bounds, fraction, DeviceDpi, vertical);
        Bounds = panel;
        marker = PointToClient(dot);
        if (!ClientRectangle.Contains(marker) || Screen.FromHandle(Handle).DeviceName != device)
        {
            CancelTarget();
            return;
        }
        Activate();
        Focus();
        Invalidate();
    }

    void CancelTarget()
    {
        Hide();
        cancel();
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData != Keys.Space && keyData != Keys.Escape)
            return base.ProcessCmdKey(ref msg, keyData);
        // Do not let auto-repeat capture the next monitor as well.
        if ((msg.LParam.ToInt64() & (1L << 30)) == 0)
        {
            if (keyData == Keys.Escape) CancelTarget();
            else capture();
        }
        return true;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            CancelTarget();
        }
        base.OnFormClosing(e);
    }

    protected override void WndProc(ref Message m)
    {
        const int WM_DISPLAYCHANGE = 0x007E;
        base.WndProc(ref m);
        // Don't record a sample if Windows has moved or disconnected a screen.
        if (m.Msg == WM_DISPLAYCHANGE && Visible) CancelTarget();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        float scale = ClientSize.Height / 232f;
        int Px(int n) => (int)Math.Round(n * scale);
        var g = e.Graphics;
        var mint = Color.FromArgb(115, 235, 193);
        var pale = Color.FromArgb(198, 210, 223);
        using var border = new Pen(Color.FromArgb(72, 96, 116));
        g.DrawRectangle(border, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using var fill = new SolidBrush(mint);
        using var stroke = new Pen(mint, 2 * scale);
        Rectangle Circle(int r) => new(marker.X - Px(r), marker.Y - Px(r), 2 * Px(r), 2 * Px(r));
        g.DrawEllipse(stroke, Circle(25));
        g.FillEllipse(fill, Circle(13));

        void Line(string text, Rectangle box, float size, Color colour, FontStyle style)
        {
            using var font = new Font("Segoe UI", size * scale, style, GraphicsUnit.Pixel);
            TextRenderer.DrawText(g, text, font, box, colour, TextFormatFlags.HorizontalCenter |
                TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix |
                TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis);
        }
        var (title, help, keys) = TextAreas(ClientSize, marker.Y);
        Line(label, title, 21, Color.White, FontStyle.Bold);
        Line(hint, help, 15, pale, FontStyle.Regular);
        Line("Space to capture     ·     Esc to cancel", keys, 14, mint, FontStyle.Bold);
    }
}
