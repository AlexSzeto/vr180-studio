static class ExportFolderLabel
{
    // QooCam shortens a long export folder in its label ("F:/library/2026-05-16 Some lo…"),
    // so a shortened label can only be checked up to the ellipsis.
    public static bool Matches(string? label, string folder)
    {
        string want = Normalize(folder);
        string shown = Normalize(label ?? "");
        int cut = shown.IndexOf('…');
        if (cut < 0) cut = shown.IndexOf("...", StringComparison.Ordinal);
        if (cut < 0) return string.Equals(shown, want, StringComparison.OrdinalIgnoreCase);
        string start = shown[..cut];
        string end = shown[cut..].TrimStart('…', '.');
        return start.Length + end.Length > 0
            && start.Length + end.Length <= want.Length
            && want.StartsWith(start, StringComparison.OrdinalIgnoreCase)
            && want.EndsWith(end, StringComparison.OrdinalIgnoreCase);
    }

    static string Normalize(string path) => path.Replace('\\', '/').Trim().TrimEnd('/');
}
