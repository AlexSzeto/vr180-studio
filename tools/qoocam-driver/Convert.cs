// `convert` — the spike's end-to-end proof of concept for the project-file route:
// write a QooCam project (manifest + per-clip renderconfig) from files, then drive QooCam
// only to open it and export, reading progress and completion from QooCam's own log.
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;

static class QooCamConvert
{
    const string ProcessName = "QooCamStudio";
    static readonly string AppData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
    static readonly string LogRoot = Path.Combine(AppData, "QooCamStudio", "log", "QooCamStudio");

    sealed class StepFailed(string code, string message) : Exception(message)
    {
        public string Code { get; } = code;
    }

    public static int Run(string[] args)
    {
        if (args.Length < 2) return Usage();
        string input = Path.GetFullPath(args[0]);
        string outputDir = Path.GetFullPath(args[1]);
        string? settingsPath = null, templatePath = null, projectsRoot = null, exePath = null;
        for (var i = 2; i < args.Length; i++)
        {
            if (args[i] == "--settings" && i + 1 < args.Length) settingsPath = args[++i];
            else if (args[i] == "--template" && i + 1 < args.Length) templatePath = args[++i];
            else if (args[i] == "--projects-root" && i + 1 < args.Length) projectsRoot = args[++i];
            else if (args[i] == "--exe" && i + 1 < args.Length) exePath = args[++i];
            else return Usage();
        }
        if (settingsPath is null || templatePath is null || projectsRoot is null || exePath is null) return Usage();

        // The QooCam project this run creates; deleted again however the run ends.
        string projectId = Guid.NewGuid().ToString();
        bool projectWritten = false;
        try
        {
            if (!File.Exists(input)) throw new StepFailed("input-missing", $"input not found: {input}");
            if (!File.Exists(exePath)) throw new StepFailed("qoocam-missing", $"QooCam Studio not found: {exePath}");
            if (!Directory.Exists(projectsRoot)) throw new StepFailed("projects-root-missing", $"QooCam projects folder not found: {projectsRoot}");
            Directory.CreateDirectory(outputDir);
            var sw = Stopwatch.StartNew();

            Step("quit-qoocam");
            QuitQooCam();

            Step("write-project");
            int frames = ProbeFrameCount(input);
            projectWritten = true; // set first, so a half-written folder is cleaned up too
            WriteProject(projectId, input, frames, settingsPath, templatePath, projectsRoot);
            Emit(new JsonObject { ["event"] = "project", ["projectId"] = projectId, ["frames"] = frames });

            Step("launch");
            var startedAt = DateTime.Now;
            Process.Start(new ProcessStartInfo(exePath) { WorkingDirectory = Path.GetDirectoryName(exePath)!, UseShellExecute = true });
            using var automation = new UIA3Automation();
            var projectWindow = WaitFor(() => FindWindow(automation, "ProjectWidget"), TimeSpan.FromSeconds(60), "launch-timeout", "QooCam's project list did not appear");

            Step("open-project");
            var main = OpenFirstProject(automation, projectWindow);

            Step("verify-project");
            var clipName = WaitFor(() => ChildOf(main, "ImportWidget.fileListWidget", 0)?.Name, TimeSpan.FromSeconds(15), "no-clip", "the opened project has no clip");
            if (!string.Equals(clipName, Path.GetFileName(input), StringComparison.OrdinalIgnoreCase))
                throw new StepFailed("wrong-project", $"opened project holds '{clipName}', expected '{Path.GetFileName(input)}'");
            RequireVr180Mode(main);

            Step("export");
            string outputName = Path.GetFileNameWithoutExtension(input) + "_qoocam";
            string expectedOutput = Path.Combine(outputDir, outputName + ".mp4");
            if (File.Exists(expectedOutput)) throw new StepFailed("output-exists", $"output already exists: {expectedOutput}");
            Need(main, "mainwindowTitleBarContainer.expBtn").Patterns.Invoke.Pattern.Invoke();
            var dialog = WaitFor(() => FindDescendant(main, "MainWindow.OutputSettingDialog"), TimeSpan.FromSeconds(15), "export-dialog-timeout", "the Export Settings dialog did not open");
            Need(dialog, "fileNameWidget.filenameLineEdit").Patterns.Value.Pattern.SetValue(outputName);
            SetExportFolder(main, dialog, outputDir);

            var log = WaitFor(() => NewestLog(startedAt), TimeSpan.FromSeconds(10), "no-log", "could not find QooCam's log for this session");
            long logOffset = new FileInfo(log).Length;
            Need(dialog, "bottomContainer.exportBtn").Patterns.Invoke.Pattern.Invoke();
            FollowExport(log, logOffset, frames, outputDir, outputName);

            Step("close-project");
            var ok = WaitFor(() => FindDescendantAnywhere(automation, "messgeBoxBtnContainer.messgeBox_okBtn"), TimeSpan.FromSeconds(15), "no-completion-box", "the Export Completed box did not appear");
            ok.Patterns.Invoke.Pattern.Invoke();
            Thread.Sleep(500);
            ById(main, "mainwindowTitleBarContainer.closeBtn")?.Patterns.Invoke.Pattern.Invoke();

            if (!File.Exists(expectedOutput)) throw new StepFailed("output-missing", $"export finished but {expectedOutput} is missing");

            Step("delete-project");
            DeleteProject(projectsRoot, projectId);
            projectWritten = false;
            Emit(new JsonObject { ["event"] = "done", ["output"] = expectedOutput, ["seconds"] = Math.Round(sw.Elapsed.TotalSeconds, 1) });
            return 0;
        }
        catch (StepFailed failure)
        {
            if (projectWritten) CleanUpAfterFailure(projectsRoot, projectId);
            Emit(new JsonObject { ["event"] = "error", ["code"] = failure.Code, ["message"] = failure.Message });
            return failure.Code == "wrong-mode" ? 3 : 1;
        }
        catch (Exception unexpected)
        {
            if (projectWritten) CleanUpAfterFailure(projectsRoot, projectId);
            Emit(new JsonObject { ["event"] = "error", ["code"] = "unexpected", ["message"] = unexpected.Message });
            Console.Error.WriteLine(unexpected);
            return 1;
        }
    }

    static int Usage()
    {
        Console.Error.WriteLine("usage: qoocam-driver convert <input.mp4> <outputDir> --settings <settings.json> --template <renderconfig.json> --projects-root <dir> --exe <QooCamStudio.exe>");
        return 64;
    }

    static void Step(string name) => Emit(new JsonObject { ["event"] = "step", ["name"] = name });

    static void Emit(JsonObject line)
    {
        Console.WriteLine(line.ToJsonString());
        Console.Out.Flush();
    }

    // ---------- project files ----------

    static void WriteProject(string projectId, string input, int frames, string settingsPath, string templatePath, string projectsRoot)
    {
        var settings = JsonNode.Parse(File.ReadAllText(settingsPath))!.AsObject();
        var render = JsonNode.Parse(File.ReadAllText(templatePath))!.AsObject();
        ApplySettings(render, settings);
        render["cur_frm_idx"] = 0;
        render["start_frm_idx"] = 0;
        render["end_frm_idx"] = frames - 1;

        string clipId = Guid.NewGuid().ToString();
        string clipPath = input.Replace('\\', '/');
        string stamp = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
        var manifest = new JsonObject
        {
            ["createTime"] = stamp,
            ["defaultItem"] = clipId,
            ["iconPath"] = "",
            ["lastModifyTime"] = stamp,
            ["outputParams"] = new JsonObject(),
            ["product"] = "QoocamStudio",
            ["productVersion"] = 3030018,
            ["projectName"] = "vr180-studio " + Path.GetFileNameWithoutExtension(input),
            ["uuid"] = projectId,
            ["vecCustomLogo"] = new JsonArray(),
            ["vecItemData"] = new JsonArray(new JsonObject
            {
                ["displayName"] = clipPath,
                ["uuid"] = clipId,
                ["vecFilePath"] = new JsonArray(new JsonArray(clipPath)),
            }),
        };
        string dir = Path.Combine(projectsRoot, projectId);
        Directory.CreateDirectory(Path.Combine(dir, "renderconfig"));
        var indented = new JsonSerializerOptions { WriteIndented = true, TypeInfoResolver = new System.Text.Json.Serialization.Metadata.DefaultJsonTypeInfoResolver() };
        File.WriteAllText(Path.Combine(dir, projectId + ".kdproj"), manifest.ToJsonString(indented));
        File.WriteAllText(Path.Combine(dir, "renderconfig", clipId + ".json"), render.ToJsonString(indented));
    }

    // Deletes the project folder this run created, and nothing else: the folder must be named
    // after this run's project id and sit directly under the projects root. QooCam keeps listing
    // it until its next restart, which every convert run starts with anyway.
    static void DeleteProject(string projectsRoot, string projectId)
    {
        string root = Path.GetFullPath(projectsRoot);
        string dir = Path.GetFullPath(Path.Combine(root, projectId));
        if (!Guid.TryParse(projectId, out _) || !string.Equals(Path.GetDirectoryName(dir), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
            throw new StepFailed("cleanup-refused", $"refusing to delete {dir}");
        if (!Directory.Exists(dir)) return;
        // QooCam may still be flushing an autosave right after the project closes; retry briefly.
        for (var attempt = 1; ; attempt++)
        {
            try { Directory.Delete(dir, recursive: true); break; }
            catch (IOException) when (attempt < 5) { Thread.Sleep(1000); }
            catch (UnauthorizedAccessException) when (attempt < 5) { Thread.Sleep(1000); }
        }
        if (Directory.Exists(dir)) throw new StepFailed("cleanup-failed", $"could not delete {dir}");
        Emit(new JsonObject { ["event"] = "project-deleted", ["projectId"] = projectId });
    }

    // Best effort after a failed step: close the project in QooCam (it autosaves into the folder)
    // and the export dialog or completion box if one is up, then delete the folder.
    static void CleanUpAfterFailure(string projectsRoot, string projectId)
    {
        try
        {
            using var automation = new UIA3Automation();
            FindDescendantAnywhere(automation, "messgeBoxBtnContainer.messgeBox_okBtn")?.Patterns.Invoke.Pattern.Invoke();
            var main = FindWindow(automation, "MainWindow");
            if (main is not null) ById(main, "mainwindowTitleBarContainer.closeBtn")?.Patterns.Invoke.Pattern.Invoke();
            Thread.Sleep(1000);
        }
        catch { /* QooCam may not be running; deletion still applies */ }
        try { DeleteProject(projectsRoot, projectId); }
        catch (Exception e) { Emit(new JsonObject { ["event"] = "warning", ["code"] = "cleanup-failed", ["message"] = e.Message }); }
    }

    // Maps the settings file (see the spike card's "Settings file") onto renderconfig keys,
    // per the mapping verified by diffing QooCam's own writes.
    static void ApplySettings(JsonObject render, JsonObject s)
    {
        bool antiShake = (string?)s["stabilization"] == "anti-shake";
        render["stab_mode"] = antiShake ? 1 : 0;
        render["gravity_correction"] = !antiShake; // QooCam flips both together
        render["parallax_adjust"] = (int)s["convergence"]!;
        render["lens_cover_mode"] = (string?)s["stitchingMode"] == "lens-protector" ? 2 : 0;
        if (s["aberrationCorrection"] is JsonNode ab) render["color_correction_on"] = (bool)ab;
        if (s["noiseReduction"] is JsonNode nr)
            render["noise_reduction_level"] = (string?)nr switch { "low" => 1, "medium" => 2, "high" => 3, _ => 0 };
        if (s["windNoiseReduction"] is JsonNode wn) render["wind_noise_reduction"] = (bool)wn;

        var color = s["color"]!.AsObject();
        render["use_color_adjust"] = (bool)color["enabled"]!;
        // color_adjust_params slot order as stored by QooCam; slots 0 and 9 are not shown in the UI.
        string[] slots = ["", "exposure", "contrast", "temp", "tint", "highlights", "shadows", "whites", "blacks", "", "vibrance", "saturation"];
        var values = new JsonArray();
        foreach (var key in slots) values.Add(key == "" ? 0 : (int)(color[key] ?? 0));
        render["color_adjust_params"] = values;
    }

    static int ProbeFrameCount(string input)
    {
        var psi = new ProcessStartInfo("ffprobe", $"-v error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 \"{input}\"")
        {
            RedirectStandardOutput = true, UseShellExecute = false, CreateNoWindow = true,
        };
        using var p = Process.Start(psi) ?? throw new StepFailed("ffprobe", "could not start ffprobe");
        string text = p.StandardOutput.ReadToEnd().Trim();
        p.WaitForExit();
        return int.TryParse(text, out var n) && n > 0 ? n : throw new StepFailed("ffprobe", $"could not read the frame count of {input}");
    }

    // ---------- QooCam process ----------

    // QooCam only scans its projects folder at startup, so a new project needs a fresh launch.
    // Quitting can crash it; the crash reporter is closed unsent.
    static void QuitQooCam()
    {
        if (Process.GetProcessesByName(ProcessName).Length == 0) return;
        using var automation = new UIA3Automation();
        for (var attempt = 0; attempt < 20 && Process.GetProcessesByName(ProcessName).Length > 0; attempt++)
        {
            var crash = FindWindow(automation, "CrashFeedbackWidget");
            var box = FindDescendantAnywhere(automation, "messgeBoxBtnContainer.messgeBox_okBtn");
            var main = FindWindow(automation, "MainWindow");
            var list = FindWindow(automation, "ProjectWidget");
            if (crash is not null) ById(crash, "titlebar.titleBarContainer.closeBtn")?.Patterns.Invoke.Pattern.Invoke();
            else if (box is not null) box.Patterns.Invoke.Pattern.Invoke();
            else if (main is not null) ById(main, "mainwindowTitleBarContainer.closeBtn")?.Patterns.Invoke.Pattern.Invoke();
            else if (list is not null) ById(list, "projectTitleBar.titleBarContainer.closeBtn")?.Patterns.Invoke.Pattern.Invoke();
            Thread.Sleep(1500);
        }
        foreach (var stuck in Process.GetProcessesByName(ProcessName))
            throw new StepFailed("quit-failed", $"QooCam (pid {stuck.Id}) did not quit");
    }

    // A double-click can be lost while the list is still loading, so it is repeated as long as
    // the editor has not opened.
    static AutomationElement OpenFirstProject(UIA3Automation automation, AutomationElement projectWindow)
    {
        for (var attempt = 1; ; attempt++)
        {
            var tile = WaitFor(() => ChildOf(projectWindow, "existProjectWidget.listWidget", 0), TimeSpan.FromSeconds(15), "no-project-tile", "the project list is empty");
            if (!SafeClick.Click(projectWindow, tile, doubleClick: true))
                throw new StepFailed("window-covered", "another window stays on top of QooCam");
            try { return WaitFor(() => FindWindow(automation, "MainWindow"), TimeSpan.FromSeconds(12), "open-timeout", "the editor did not open"); }
            catch (StepFailed) when (attempt < 3) { }
        }
    }

    // The mode buttons are drawn after the clip list, so a missing or unlit VR180 button only
    // means the wrong mode once the editor has had time to finish.
    static void RequireVr180Mode(AutomationElement main)
    {
        string seen = "no mode buttons";
        var deadline = DateTime.Now.AddSeconds(20);
        while (DateTime.Now < deadline)
        {
            try
            {
                var radios = main.FindAllDescendants(cf => cf.ByControlType(ControlType.RadioButton))
                    .Select(r => (Label: r.FindFirstChild(cf => cf.ByControlType(ControlType.Text))?.Name,
                        On: r.Patterns.Toggle.PatternOrDefault?.ToggleState.ValueOrDefault == ToggleState.On))
                    .ToList();
                if (radios.Any(r => r.Label == "VR180" && r.On)) return;
                if (radios.Count > 0) seen = string.Join(", ", radios.Select(r => $"{r.Label ?? "?"}={(r.On ? "on" : "off")}"));
            }
            catch { /* element churn while the editor loads */ }
            Thread.Sleep(500);
        }
        throw new StepFailed("wrong-mode", $"QooCam is not in 180 3D Normal mode (Menu > 2D / 3D Switch); switch it and restart QooCam. It showed: {seen}");
    }

    static void SetExportFolder(AutomationElement main, AutomationElement dialog, string folder)
    {
        var label = ById(dialog, "exportPathBtn.container.textLabel");
        string want = folder.Replace('\\', '/').TrimEnd('/');
        if (string.Equals(label?.Name?.TrimEnd('/'), want, StringComparison.OrdinalIgnoreCase)) return;
        if (!SafeClick.Click(main, Need(dialog, "exportPathWidget.exportPathBtn")))
            throw new StepFailed("window-covered", "another window stays on top of QooCam");
        var picker = WaitFor(() => main.FindFirstDescendant(cf => cf.ByName("Please choose export path")), TimeSpan.FromSeconds(10), "folder-picker-timeout", "the export folder picker did not open");
        WaitFor(() => picker.FindFirstDescendant(cf => cf.ByAutomationId("1152")), TimeSpan.FromSeconds(10), "folder-picker-timeout", "the folder picker has no path field").Patterns.Value.Pattern.SetValue(folder);
        WaitFor(() => picker.FindFirstDescendant(cf => cf.ByAutomationId("1").And(cf.ByControlType(ControlType.Button))), TimeSpan.FromSeconds(10), "folder-picker-timeout", "the folder picker has no confirm button").Patterns.Invoke.Pattern.Invoke();
        // The label updates a moment after the picker closes, so wait for it to match.
        var deadline = DateTime.Now.AddSeconds(5);
        string? after = null;
        while (DateTime.Now < deadline)
        {
            try { after = ById(dialog, "exportPathBtn.container.textLabel")?.Name; } catch { /* element churn */ }
            if (ExportFolderLabel.Matches(after, folder)) return;
            Thread.Sleep(250);
        }
        throw new StepFailed("folder-not-set", $"export folder reads '{after}', expected '{want}'");
    }

    // ---------- log following ----------

    static string? NewestLog(DateTime since)
    {
        if (!Directory.Exists(LogRoot)) return null;
        return Directory.EnumerateFiles(LogRoot, "Client-*.log", SearchOption.AllDirectories)
            .Select(f => new FileInfo(f))
            .Where(f => f.LastWriteTime >= since.AddSeconds(-5))
            .OrderByDescending(f => f.LastWriteTime)
            .FirstOrDefault()?.FullName;
    }

    static readonly Regex JobFinished = new(@"Job finished: (\d+)", RegexOptions.Compiled);

    static void FollowExport(string log, long offset, int frames, string outputDir, string outputName)
    {
        string target = (outputDir.Replace('\\', '/').TrimEnd('/') + "/" + outputName + ".").ToLowerInvariant();
        var deadline = DateTime.Now.AddMinutes(30);
        int lastFrame = -1;
        while (DateTime.Now < deadline)
        {
            Thread.Sleep(1000);
            using var stream = new FileStream(log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            stream.Seek(offset, SeekOrigin.Begin);
            using var reader = new StreamReader(stream);
            string chunk = reader.ReadToEnd();
            offset = stream.Position;
            foreach (var line in chunk.Split('\n'))
            {
                var m = JobFinished.Match(line);
                if (m.Success && int.Parse(m.Groups[1].Value) > lastFrame)
                {
                    lastFrame = int.Parse(m.Groups[1].Value);
                    Emit(new JsonObject { ["event"] = "progress", ["frame"] = lastFrame, ["total"] = frames });
                }
                var lower = line.ToLowerInvariant();
                if (lower.Contains("render task:") && lower.Contains(target) && lower.Contains("normal finished"))
                {
                    Emit(new JsonObject { ["event"] = "progress", ["frame"] = frames, ["total"] = frames });
                    return;
                }
                if (lower.Contains("render task:") && lower.Contains(target) && !lower.Contains("start render task") && !lower.Contains("normal finished"))
                    throw new StepFailed("export-failed", line.Trim());
            }
        }
        throw new StepFailed("export-timeout", "export did not finish within 30 minutes");
    }

    // ---------- UIA helpers ----------

    static T WaitFor<T>(Func<T?> probe, TimeSpan timeout, string code, string message)
    {
        var deadline = DateTime.Now + timeout;
        while (DateTime.Now < deadline)
        {
            try { var value = probe(); if (value is not null) return value; } catch { /* element churn while the UI changes */ }
            Thread.Sleep(500);
        }
        throw new StepFailed(code, message);
    }

    // A control that must be there; it may still be loading, so wait for it.
    static AutomationElement Need(AutomationElement root, string idSuffix) =>
        WaitFor(() => ById(root, idSuffix), TimeSpan.FromSeconds(15), "control-missing", $"QooCam's '{idSuffix}' did not appear");

    static AutomationElement? FindWindow(UIA3Automation automation, string automationId)
    {
        var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
        if (process is null) return null;
        return automation.GetDesktop()
            .FindAllChildren(cf => cf.ByProcessId(process.Id))
            .FirstOrDefault(w => w.Properties.AutomationId.ValueOrDefault == automationId);
    }

    static AutomationElement? FindDescendantAnywhere(UIA3Automation automation, string idSuffix)
    {
        var process = Process.GetProcessesByName(ProcessName).FirstOrDefault();
        if (process is null) return null;
        foreach (var w in automation.GetDesktop().FindAllChildren(cf => cf.ByProcessId(process.Id)))
        {
            if ((w.Properties.AutomationId.ValueOrDefault ?? "").EndsWith(idSuffix, StringComparison.Ordinal)) return w;
            var hit = ById(w, idSuffix);
            if (hit is not null) return hit;
        }
        return null;
    }

    static AutomationElement? FindDescendant(AutomationElement root, string automationId) =>
        root.FindFirstDescendant(cf => cf.ByAutomationId(automationId));

    static AutomationElement? ById(AutomationElement root, string idSuffix) =>
        root.FindAllDescendants().FirstOrDefault(e => (e.Properties.AutomationId.ValueOrDefault ?? "").EndsWith(idSuffix, StringComparison.Ordinal));

    static AutomationElement? ChildOf(AutomationElement root, string parentIdSuffix, int index)
    {
        var children = ById(root, parentIdSuffix)?.FindAllChildren();
        return children is not null && index < children.Length ? children[index] : null;
    }
}
