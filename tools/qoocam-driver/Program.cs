// qoocam-driver — drives QooCam Studio through native UI Automation (UIA3).
// Spike tool for qoocam-conversion-spike: `dump` writes the window's automation tree as JSON.
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.UIA3;

const string ProcessName = "QooCamStudio";

// Per-monitor DPI awareness: without it, mouse coordinates are virtualized on monitors
// whose scaling differs from the primary one, and located clicks miss.
SetProcessDpiAwarenessContext(new IntPtr(-4));

if (args.Length == 0)
{
    Console.Error.WriteLine("usage: qoocam-driver dump [--out <file>] [--depth <n>]");
    return 64;
}

return args[0] switch
{
    "dump" => Dump(args[1..]),
    "convert" => QooCamConvert.Run(args[1..]),
    "invoke" when args.Length == 2 => InvokeById(args[1], click: false),
    "click" when args.Length == 2 => InvokeById(args[1], click: true),
    "dblclick" when args.Length == 2 => InvokeById(args[1], click: true, doubleClick: true),
    "set" when args.Length == 3 => SetById(args[1], args[2]),
    "toggle" when args.Length == 2 => ToggleById(args[1]),
    _ => Usage($"unknown command '{args[0]}'"),
};

int Usage(string message)
{
    Console.Error.WriteLine(message);
    return 64;
}

// Spike helper: invoke the first element (in any top-level window) whose AutomationId
// ends with the given suffix, e.g. "newProjectWidget.newProjectBtn".
// With click: true, moves the real mouse to the element's live bounding box and clicks it,
// for custom Qt widgets whose accessible Invoke is a no-op.
int InvokeById(string idSuffix, bool click, bool doubleClick = false)
{
    var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
    if (process is null) { Console.Error.WriteLine($"{ProcessName}.exe is not running."); return 2; }
    using var app = Application.Attach(process);
    using var automation = new UIA3Automation();
    foreach (var window in app.GetAllTopLevelWindows(automation))
    {
        var match = FindTarget(window, idSuffix);
        if (match is null) continue;
        if (click)
        {
            // A located click hits whatever is on top, so QooCam must be in front first.
            window.SetForeground();
            Thread.Sleep(300);
            if (doubleClick) match.DoubleClick(); else match.Click();
            Console.Error.WriteLine($"clicked {match.AutomationId} at {match.BoundingRectangle}");
            return 0;
        }
        if (!match.Patterns.Invoke.IsSupported) { Console.Error.WriteLine($"'{match.AutomationId}' has no Invoke pattern"); return 4; }
        match.Patterns.Invoke.Pattern.Invoke();
        Console.Error.WriteLine($"invoked {match.AutomationId}");
        return 0;
    }
    Console.Error.WriteLine($"no element with AutomationId ending '{idSuffix}'");
    return 5;
}

int Dump(string[] options)
{
    string? outPath = null;
    var maxDepth = 64;
    for (var i = 0; i < options.Length; i++)
    {
        if (options[i] == "--out" && i + 1 < options.Length) outPath = options[++i];
        else if (options[i] == "--depth" && i + 1 < options.Length) maxDepth = int.Parse(options[++i]);
        else return Usage($"unknown option '{options[i]}'");
    }

    var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
    if (process is null)
    {
        Console.Error.WriteLine($"{ProcessName}.exe is not running — open QooCam Studio first.");
        return 2;
    }

    using var app = Application.Attach(process);
    using var automation = new UIA3Automation();
    var windows = app.GetAllTopLevelWindows(automation);
    var root = new JsonArray();
    var counts = new Dictionary<string, int>();
    foreach (var window in windows) root.Add(Describe(window, 0, maxDepth, counts));

    var result = new JsonObject
    {
        ["process"] = process.Id,
        ["windows"] = root,
        ["elementCount"] = counts.Values.Sum(),
        ["byControlType"] = JsonSerializer.SerializeToNode(counts),
    };
    var json = result.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
    if (outPath is null) Console.WriteLine(json);
    else
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outPath))!);
        File.WriteAllText(outPath, json);
        Console.Error.WriteLine($"wrote {outPath}: {counts.Values.Sum()} elements in {windows.Length} window(s)");
    }
    return 0;
}

JsonObject Describe(AutomationElement element, int depth, int maxDepth, Dictionary<string, int> counts)
{
    var node = new JsonObject();
    string type = Safe(() => element.ControlType.ToString()) ?? "?";
    counts[type] = counts.GetValueOrDefault(type) + 1;
    node["type"] = type;
    node["name"] = Safe(() => element.Name);
    node["automationId"] = Safe(() => element.AutomationId);
    node["className"] = Safe(() => element.ClassName);
    node["framework"] = Safe(() => element.Properties.FrameworkId.ValueOrDefault);
    var rect = Safe(() => element.BoundingRectangle.ToString());
    if (rect is not null) node["rect"] = rect;

    var patterns = new JsonObject();
    var p = element.Patterns;
    if (p.Invoke.IsSupported) patterns["invoke"] = true;
    if (p.Toggle.IsSupported) patterns["toggle"] = Safe(() => p.Toggle.Pattern.ToggleState.Value.ToString());
    if (p.Value.IsSupported)
        patterns["value"] = new JsonObject
        {
            ["value"] = Safe(() => p.Value.Pattern.Value.Value),
            ["readOnly"] = Safe(() => p.Value.Pattern.IsReadOnly.Value.ToString()),
        };
    if (p.RangeValue.IsSupported)
        patterns["rangeValue"] = new JsonObject
        {
            ["value"] = Safe(() => p.RangeValue.Pattern.Value.Value.ToString()),
            ["min"] = Safe(() => p.RangeValue.Pattern.Minimum.Value.ToString()),
            ["max"] = Safe(() => p.RangeValue.Pattern.Maximum.Value.ToString()),
            ["readOnly"] = Safe(() => p.RangeValue.Pattern.IsReadOnly.Value.ToString()),
        };
    if (p.SelectionItem.IsSupported)
        patterns["selectionItem"] = Safe(() => p.SelectionItem.Pattern.IsSelected.Value.ToString());
    if (p.ExpandCollapse.IsSupported)
        patterns["expandCollapse"] = Safe(() => p.ExpandCollapse.Pattern.ExpandCollapseState.Value.ToString());
    if (patterns.Count > 0) node["patterns"] = patterns;

    if (depth < maxDepth)
    {
        var children = new JsonArray();
        foreach (var child in Safe(() => element.FindAllChildren()) ?? [])
            children.Add(Describe(child, depth + 1, maxDepth, counts));
        if (children.Count > 0) node["children"] = children;
    }
    return node;
}

// "<id>#<n>" targets the n-th child (0-based) of the element matching <id>.
AutomationElement? FindTarget(AutomationElement window, string pattern)
{
    var hash = pattern.LastIndexOf('#');
    if (hash > 0 && int.TryParse(pattern[(hash + 1)..], out var index))
    {
        var parent = window.FindAllDescendants().FirstOrDefault(e => IdMatches(e, pattern[..hash]));
        var children = parent?.FindAllChildren();
        return children is not null && index < children.Length ? children[index] : null;
    }
    return window.FindAllDescendants().FirstOrDefault(e => IdMatches(e, pattern));
}

// "=1" matches an AutomationId exactly; anything else matches as a suffix.
bool IdMatches(AutomationElement e, string pattern)
{
    var id = Safe(() => e.AutomationId) ?? "";
    return pattern.StartsWith('=') ? id == pattern[1..] : id.EndsWith(pattern, StringComparison.Ordinal);
}

int ToggleById(string idPattern)
{
    var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
    if (process is null) { Console.Error.WriteLine($"{ProcessName}.exe is not running."); return 2; }
    using var app = Application.Attach(process);
    using var automation = new UIA3Automation();
    foreach (var window in app.GetAllTopLevelWindows(automation))
    {
        var match = window.FindAllDescendants().FirstOrDefault(e => IdMatches(e, idPattern));
        if (match is null) continue;
        if (!match.Patterns.Toggle.IsSupported) { Console.Error.WriteLine($"'{match.AutomationId}' has no Toggle pattern"); return 4; }
        match.Patterns.Toggle.Pattern.Toggle();
        Console.Error.WriteLine($"toggled {match.AutomationId} -> {match.Patterns.Toggle.Pattern.ToggleState.Value}");
        return 0;
    }
    Console.Error.WriteLine($"no element matching '{idPattern}'");
    return 5;
}

int SetById(string idPattern, string value)
{
    var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
    if (process is null) { Console.Error.WriteLine($"{ProcessName}.exe is not running."); return 2; }
    using var app = Application.Attach(process);
    using var automation = new UIA3Automation();
    foreach (var window in app.GetAllTopLevelWindows(automation))
    {
        var match = window.FindAllDescendants().FirstOrDefault(e => IdMatches(e, idPattern));
        if (match is null) continue;
        if (match.Patterns.Value.IsSupported) match.Patterns.Value.Pattern.SetValue(value);
        else if (match.Patterns.RangeValue.IsSupported) match.Patterns.RangeValue.Pattern.SetValue(double.Parse(value));
        else { Console.Error.WriteLine($"'{match.AutomationId}' has no Value or RangeValue pattern"); return 4; }
        Console.Error.WriteLine($"set {match.AutomationId} = {value}");
        return 0;
    }
    Console.Error.WriteLine($"no element matching '{idPattern}'");
    return 5;
}

[System.Runtime.InteropServices.DllImport("user32.dll")]
static extern bool SetProcessDpiAwarenessContext(IntPtr value);

// UIA calls on a foreign process can throw for elements that vanish or refuse a property.
T? Safe<T>(Func<T> read)
{
    try { return read(); }
    catch { return default; }
}
