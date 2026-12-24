using System.Drawing;
using System.Runtime.InteropServices;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Input;

// Mouse clicks land on whatever window is on top, and Windows refuses to bring a window to the
// front while another app is in use. So QooCam is pinned on top for the click, and nothing is
// clicked unless the window under the point belongs to QooCam.
static class SafeClick
{
    static readonly IntPtr TopMost = new(-1), NotTopMost = new(-2);
    const uint NoSize = 0x1, NoMove = 0x2, ShowWindow = 0x40;

    // False when QooCam could not be uncovered within a few seconds; nothing was clicked then.
    public static bool Click(AutomationElement window, AutomationElement target, bool doubleClick = false)
    {
        IntPtr handle = window.Properties.NativeWindowHandle.Value;
        SetWindowPos(handle, TopMost, 0, 0, 0, 0, NoSize | NoMove | ShowWindow);
        try
        {
            for (var attempt = 0; attempt < 10; attempt++)
            {
                Thread.Sleep(300);
                var box = target.BoundingRectangle;
                var point = new Point(box.X + box.Width / 2, box.Y + box.Height / 2);
                if (box.IsEmpty || OwnerOf(point) != window.Properties.ProcessId.Value) continue;
                if (doubleClick) Mouse.DoubleClick(point); else Mouse.Click(point);
                Thread.Sleep(300);
                return true;
            }
            return false;
        }
        finally { SetWindowPos(handle, NotTopMost, 0, 0, 0, 0, NoSize | NoMove); }
    }

    static int OwnerOf(Point point)
    {
        GetWindowThreadProcessId(WindowFromPoint(point), out var processId);
        return (int)processId;
    }

    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
}
