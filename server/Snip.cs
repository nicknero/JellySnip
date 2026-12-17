using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Common.Api;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.MediaEncoding;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using MediaBrowser.Model.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.JellySnip;

public sealed class Plugin(IApplicationPaths paths, IXmlSerializer xml)
    : BasePlugin<BasePluginConfiguration>(paths, xml)
{
    public override string Name => "JellySnip";
    public override string Description => "Make a short MP4 or looping GIF with optional burned-in subtitles.";
    public override Guid Id => new("bc008dcd-1e77-4167-b49b-7fc74cba10ce");
}

public record Selection(Guid Id, double Start, double End, string Format = "mp4",
    int? Subtitle = null, string? Caption = null);

[ApiController]
[Authorize(Policy = Policies.Download)]
[Route("JellySnip")]
public sealed class SnipController(
    IAuthorizationContext auth, ISessionManager sessions, ILibraryManager library,
    IMediaSourceManager sources, IMediaEncoder encoder, ISubtitleEncoder subtitles, IConfigurationManager config,
    IApplicationPaths paths, ILogger<SnipController> log) : ControllerBase
{
    private static readonly SemaphoreSlim Slot = new(1, 1);
    private const int MaxBytes = 8_000_000;
    private sealed record Playing(Video Item, double Duration, int? Audio, long? Position, int? Subtitle);
    private static bool CanRender(MediaStream track) =>
        track.Type == MediaStreamType.Subtitle && track.IsExternalUrl != true &&
        (!track.IsExternal || (Path.IsPathFullyQualified(track.Path ?? "") && System.IO.File.Exists(track.Path))) &&
        track.Codec?.ToLowerInvariant() is "subrip" or "srt" or "ass" or "ssa" or "webvtt" or "vtt" or "mov_text";

    private async Task<Playing?> FindPlaying()
    {
        var info = await auth.GetAuthorizationInfo(HttpContext);
        var user = info.User;
        if (info.IsApiKey || user is null || string.IsNullOrEmpty(info.DeviceId) ||
            !user.HasPermission(PermissionKind.EnableContentDownloading) ||
            !user.HasPermission(PermissionKind.EnableVideoPlaybackTranscoding) ||
            !user.HasPermission(PermissionKind.EnableAudioPlaybackTranscoding)) return null;
        var session = sessions.Sessions.FirstOrDefault(s =>
            s.UserId == user.Id && s.DeviceId == info.DeviceId && s.NowPlayingItem != null);
        var now = session?.NowPlayingItem;
        if (now == null) return null;
        var state = session!.PlayState;
        var id = now.Id;
        if (!string.IsNullOrEmpty(state?.MediaSourceId) &&
            (!Guid.TryParse(state.MediaSourceId, out Guid active) || active != id)) return null;
        var item = library.GetItemById<Video>(id, user);
        if (item == null || !item.IsVisible(user) || item.GetPlayAccess(user) != PlayAccess.Full ||
            item.RunTimeTicks is not > 0 || !Path.IsPathFullyQualified(item.Path ?? "") ||
            !System.IO.File.Exists(item.Path) || item.Path.EndsWith(".strm", StringComparison.OrdinalIgnoreCase)) return null;
        return new(item, item.RunTimeTicks.Value / 1e7, state?.AudioStreamIndex, state?.PositionTicks, state?.SubtitleStreamIndex);
    }

    [HttpGet("Current")]
    public async Task<IActionResult> Current()
    {
        Response.Headers.CacheControl = "no-store";
        var p = await FindPlaying();
        if (p == null) return Conflict("Play a local video in this tab. Check download and transcoding permissions.");
        var tracks = sources.GetMediaStreams(p.Item.Id).Where(t => t.Type == MediaStreamType.Subtitle)
            .Select(t => new { t.Index, t.Language, t.Title, t.Codec, t.IsForced, t.IsExternal, Supported = CanRender(t) });
        return Ok(new { p.Item.Id, p.Item.Name, p.Duration, Position = p.Position / 1e7, p.Subtitle, Tracks = tracks });
    }

    [HttpPost("Clip")]
    public async Task<IActionResult> Clip([FromBody] Selection range, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        var p = await FindPlaying();
        if (p == null || p.Item.Id != range.Id) return Conflict("Playback changed. Reopen JellySnip.");
        double seconds = range.End - range.Start;
        if (range.Format is not ("mp4" or "gif")) return BadRequest("Choose MP4 or GIF.");
        bool gif = range.Format == "gif";
        if (gif && seconds > 10.001) return BadRequest("Select at most 10 seconds for a GIF.");
        if (!double.IsFinite(seconds) || range.Start < 0 || range.End > p.Duration + .05 ||
            seconds < .49 || seconds > 60.001) return BadRequest("Choose between 0.5 and 60 seconds within this video.");
        var tracks = sources.GetMediaStreams(p.Item.Id);
        if (range.Subtitle is int sub && !tracks.Any(t => t.Index == sub && CanRender(t)))
            return BadRequest("Select a text subtitle track from this video.");
        if (range.Caption != null && (range.Subtitle != null || string.IsNullOrWhiteSpace(range.Caption) ||
            range.Caption.Length > 100 || range.Caption.Any(char.IsControl)))
            return BadRequest("Use a single caption of 1–100 characters or select a subtitle track.");
        var audio = tracks.FirstOrDefault(t => t.Type == MediaStreamType.Audio && t.Index == p.Audio);
        if (!gif && (audio?.IsExternal == true || (p.Audio >= 0 && audio == null)))
            return Conflict("Select an embedded audio track in Jellyfin first.");
        // Jellyfin can assign external subtitles indices ahead of the embedded streams.
        // FFmpeg counts audio tracks in the actual file, excluding all sidecars.
        int? audioOrdinal = audio == null ? null : tracks.Count(t =>
            t.Type == MediaStreamType.Audio && !t.IsExternal && t.Index < audio.Index);
        if (!await Slot.WaitAsync(0, token)) return StatusCode(429, "Another clip is encoding. Try again shortly.");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(110));
        string dest = Path.Combine(paths.TempDirectory, $"jellysnip-{Guid.NewGuid():N}.{range.Format}");
        string? srt = range.Caption != null || range.Subtitle != null ? Path.ChangeExtension(dest, ".srt") : null;
        try
        {
            Directory.CreateDirectory(paths.TempDirectory);
            if (srt != null)
            {
                try
                {
                    if (!await PrepareSubtitles(p.Item, range, srt, deadline.Token))
                        return UnprocessableEntity("No subtitles in this selection. Adjust timing, switch tracks or type a caption.");
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    log.LogWarning(e, "JellySnip could not read subtitle track {Index}", range.Subtitle);
                    return UnprocessableEntity("Could not read those subtitles. Try another track or type a caption.");
                }
            }
            var options = config.GetEncodingOptions();
            bool qsv = !gif && OperatingSystem.IsLinux() && options.EnableHardwareEncoding &&
                options.HardwareAccelerationType == HardwareAccelerationType.qsv;
            string device = string.IsNullOrWhiteSpace(options.QsvDevice) ? "/dev/dri/renderD128" : options.QsvDevice;
            var kbps = Math.Min(2000, (int)(56_000 / seconds) - 112);
            for (int attempt = 0; attempt < 2; attempt++)
            {
                bool gpu = qsv && attempt == 0;
                bool ok = await Encode(p.Item.Path!, dest, range.Start, seconds, audioOrdinal,
                    gpu ? device : null, kbps, Path.GetFileName(srt), gif, attempt, deadline.Token);
                if (ok && new FileInfo(dest).Length is > 0 and < MaxBytes)
                {
                    byte[] bytes = await System.IO.File.ReadAllBytesAsync(dest, deadline.Token);
                    Response.Headers["X-JellySnip-Encoder"] = gpu ? "Quick Sync" : "CPU";
                    return File(bytes, gif ? "image/gif" : "video/mp4", "clip." + range.Format);
                }
                if (ok) kbps = kbps * 2 / 3;
                else if (!gpu) break;
                log.LogWarning("JellySnip retrying with software encoding");
            }
            return UnprocessableEntity("Encoding failed or exceeded 8 MB. Try a shorter selection and check the server log.");
        }
        catch (OperationCanceledException) when (!token.IsCancellationRequested)
        {
            return StatusCode(504, "Encoding timed out. Try a shorter selection.");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            log.LogError(e, "JellySnip could not create the clip");
            return StatusCode(500, "Check FFmpeg and write access to Jellyfin’s temporary folder.");
        }
        finally
        {
            Slot.Release();
            foreach (var file in new[] { dest, srt })
            {
                try { if (file != null) System.IO.File.Delete(file); }
                catch (Exception e) { log.LogWarning(e, "Could not remove JellySnip temporary file"); }
            }
        }
    }

    // Jellyfin may return the original stream for SRT. Always request the full
    // timeline and rebase only cues that overlap the cut, including the first one.
    private async Task<bool> PrepareSubtitles(Video item, Selection range, string path, CancellationToken token)
    {
        var text = new StringBuilder();
        int count = 0;
        static string Stamp(double seconds) =>
            TimeSpan.FromSeconds(seconds).ToString(@"hh\:mm\:ss\,fff", CultureInfo.InvariantCulture);
        void Cue(double start, double end, string line)
        {
            line = Regex.Replace(line, @"\{[^{}]*\}|<[^<>]*>", "").Trim();
            if (line.Length == 0 || end <= start) return;
            text.AppendLine((++count).ToString(CultureInfo.InvariantCulture))
                .AppendLine($"{Stamp(start)} --> {Stamp(end)}").AppendLine(line).AppendLine();
        }
        if (range.Caption != null)
            Cue(0, range.End - range.Start, System.Net.WebUtility.HtmlEncode(range.Caption).Replace("{","（").Replace("}","）"));
        else
        {
            await using var stream = await subtitles.GetSubtitles(item, item.Id.ToString("N"),
                range.Subtitle!.Value, "srt", 0, 0, true, token);
            using var reader = new StreamReader(stream);
            while (await reader.ReadLineAsync(token) is string line)
            {
                if (!line.Contains("-->", StringComparison.Ordinal)) continue;
                var times = line.Replace(',', '.').Split(" --> ");
                if (times.Length != 2 ||
                    !TimeSpan.TryParse(times[0], CultureInfo.InvariantCulture, out var a) ||
                    !TimeSpan.TryParse(times[1].Split(' ')[0], CultureInfo.InvariantCulture, out var b)) continue;
                var content = new StringBuilder();
                while (await reader.ReadLineAsync(token) is { Length: > 0 } part) content.AppendLine(part);
                Cue(Math.Max(a.TotalSeconds, range.Start) - range.Start,
                    Math.Min(b.TotalSeconds, range.End) - range.Start, content.ToString());
            }
        }
        if (count == 0) return false;
        await System.IO.File.WriteAllTextAsync(path, text.ToString(), token);
        return true;
    }

    private async Task<bool> Encode(string input, string dest, double start, double duration,
        int? track, string? device, int kbps, string? srt, bool gif, int attempt, CancellationToken token)
    {
        static string Sec(double n) => n.ToString("0.###", CultureInfo.InvariantCulture);
        var psi = new ProcessStartInfo(encoder.EncoderPath)
        {
            UseShellExecute = false, RedirectStandardError = true, CreateNoWindow = true,
            WorkingDirectory = paths.TempDirectory
        };
        void Add(params string[] args) { foreach (var arg in args) psi.ArgumentList.Add(arg); }
        Add("-hide_banner", "-nostdin", "-loglevel", "error", "-y");
        if (device != null) Add("-init_hw_device", $"vaapi=va:{device}", "-init_hw_device",
            "qsv=qs@va", "-filter_hw_device", "qs");
        Add("-ss", Sec(start), "-t", Sec(duration), "-i", input, "-t", Sec(duration), "-map", "0:V:0",
            "-map_metadata", "-1", "-map_chapters", "-1", "-sn", "-dn");
        string burn = srt == null ? "" : $",subtitles=filename={srt}:force_style='Fontname=Arial,Fontsize=21,Bold=1,Outline=1.6,Shadow=0,Alignment=2,MarginV=12'";
        if (gif)
        {
            var (width, fps) = attempt == 0 ? (480, 12) : (320, 8);
            string filter = $"fps={fps},scale=w='min(iw,{width})':h='min(ih,{width})':force_original_aspect_ratio=decrease:reset_sar=1:flags=lanczos" +
                burn + ",split[x][y];[x]palettegen=reserve_transparent=1[pal];[y][pal]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle";
            Add("-an", "-vf", filter, "-loop", "0", dest);
        }
        else
        {
            Add("-map", track.HasValue ? $"0:a:{track}" : "0:a:0?");
            var scale = "scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2" + burn;
            if (device != null)
                Add("-vf", scale + ",format=nv12,hwupload=extra_hw_frames=64", "-c:v", "h264_qsv", "-preset", "fast");
            else
                Add("-vf", scale + ",format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-threads", "4");
            Add("-b:v", $"{kbps}k", "-maxrate", $"{kbps}k", "-bufsize", $"{kbps * 2}k",
                "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "96k", "-movflags", "+faststart", dest);
        }
        token.ThrowIfCancellationRequested();
        using var process = Process.Start(psi) ?? throw new IOException("FFmpeg did not start");
        var errors = process.StandardError.ReadToEndAsync();
        try { await process.WaitForExitAsync(token); }
        catch (OperationCanceledException)
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync();
            throw;
        }
        var message = await errors;
        if (process.ExitCode != 0)
            log.LogWarning("JellySnip FFmpeg exit {ExitCode}: {Message}", process.ExitCode, message[..Math.Min(message.Length, 600)]);
        return process.ExitCode == 0;
    }
}

