# JellySnip

Clip a moment from a Jellyfin video as a short MP4 or a looping GIF, with the dialogue burned in, right from the web player. Then send the file to a friend.

![JellySnip making a looping GIF from a cartoon in Jellyfin Web](JellySnip-sample.gif)

JellySnip is a small Jellyfin server plugin plus a Firefox bookmark. The clip is made by your own server with the FFmpeg Jellyfin already uses. Nothing is uploaded anywhere else, and it needs no other web plugin or separate FFmpeg install.

It is free and open source under the [GPL-3.0 license](LICENSE). It is an unofficial plugin and is not affiliated with the Jellyfin project.

There are two parts, and most people need only one:

- **Server plugin:** installed once by whoever runs the Jellyfin server. See [For server owners](#for-server-owners).
- **Firefox bookmark:** added by each person who wants to make clips. See [For Jellyfin users](#for-jellyfin-users).

## For Jellyfin users

Use this if someone else runs your Jellyfin server and has already installed the JellySnip plugin. Not sure? Ask them.

You need:

- Firefox on a computer. The bookmark does not work in the Jellyfin phone, TV or desktop apps, or in browsers other than Firefox.
- Your server's own Jellyfin Web page, the one you sign in to in the browser.
- A Jellyfin account that is allowed to download and to transcode audio and video. If clips fail with a permission message, ask the server owner to turn those on for your user.

Steps:

1. Download **Start-here.html** from the latest [Release](../../releases/latest).
2. Open it in Firefox. Press Ctrl + Shift + B if the bookmarks toolbar is hidden.
3. Drag the **JellySnip** button onto the bookmarks toolbar. You can delete the downloaded file afterward.
4. Play something in Jellyfin in Firefox, then follow [Clip a moment](#clip-a-moment).

When the server owner upgrades JellySnip, replace your bookmark using the new Start-here.html from that release.

## For server owners

You need Jellyfin Server 12.1 through 12.4. Clips use the FFmpeg Jellyfin already has.

1. Download **JellySnip-1.1.zip** from the latest [Release](../../releases/latest) and unzip it.
2. Stop Jellyfin. Copy the **JellySnip** folder from the zip into your server's plugins folder, keeping the DLL and meta.json together inside it. Start Jellyfin. [TrueNAS and Docker](#truenas-and-docker) below explains how to find the plugins folder.
3. Check Dashboard → Plugins for JellySnip, or look for `Loaded plugin: JellySnip 1.1.0.0` in the server log.
4. Make sure each user who will make clips is allowed to download and to transcode audio and video (Dashboard → Users → the user → Profile).
5. To make clips yourself, open **Start here.html** from the zip in Firefox and add the bookmark. Point your other users to [For Jellyfin users](#for-jellyfin-users), or send them the Start-here.html file.

**Upgrading from 1.0?** Stop Jellyfin, replace both files in the existing JellySnip plugin folder, restart Jellyfin, then replace your old Firefox bookmark using the new Start here.html. Tell your users to replace theirs too.

To uninstall, stop Jellyfin, remove only the JellySnip plugin folder, then start Jellyfin. Users can delete their bookmark.

## TrueNAS and Docker

1. Check the server version and its data path on the Jellyfin dashboard. Use the existing plugins folder under that data path. The official Docker image normally uses /config/plugins. Other images can use /config/data/plugins or a custom path.
2. In the TrueNAS app storage settings, find the host dataset mounted at that container path or its parent. For example, if /mnt/pool/apps/jellyfin is mounted at /config, the plugin folder will be /mnt/pool/apps/jellyfin/plugins/JellySnip. The example path is only illustrative. If you use an app-managed volume, use its existing storage mapping instead of guessing a path.
3. Stop the Jellyfin app. Copy the whole JellySnip folder from the extracted ZIP into that plugins directory, preserving both files directly inside the folder. Only the plugin files belong on the server. Use the same ownership and permissions as neighboring plugins. Jellyfin should be able to read the DLL and update meta.json.
4. Start the app. Check Dashboard → Plugins or look for “Loaded plugin: JellySnip 1.1.0.0” in the server log. Keep your existing GPU pass-through. The plugin runs the FFmpeg configured in Jellyfin, inside the existing container.
5. Add the Firefox bookmark as described in [For server owners](#for-server-owners), step 5.

## Clip a moment

In your server's own Jellyfin Web player, click JellySnip after the line or scene you want. The video pauses. A preset goes back from that point. You can enter seconds or minutes and seconds, including tenths. For 1 hour and 3 minutes enter 63:00.0. Choose MP4 or Looping GIF. Under Burn in subtitles, choose the track you want, type a single caption of up to 100 characters, or choose Off. GIFs default to the active supported track, then the first non-forced supported track, then any supported track. Check the language and preview. MP4 starts with subtitles off. Your explicit subtitle choice sticks as you switch formats in the same panel.

Click Create, preview, use Adjust clip to change timing or subtitles, then save and attach the file in your messaging app. Close with × and resume playback manually.

The plugin uses the signed-in user and device's current playback session. The bookmark sends the selection to your Jellyfin origin with the existing session in the authorization header. It doesn't store credentials, create public links or send your media elsewhere. Anyone who receives a saved file can play and forward it. Only share material you have permission to share.

## What to expect

- Looping GIFs are silent and run from 0.5 to 10 seconds. Presets are 2, 3, 5, 8 and 10 seconds. The default is the last 5 seconds. The CPU renders an optimized palette at up to 480 pixels on the longest side and 12 frames per second. An oversized GIF gets a second pass at up to 320 pixels and 8 frames per second. Files that still exceed the 8 MB cap require a shorter selection.
- Captions become part of the picture. Embedded text tracks and local sidecar subtitles use Jellyfin’s subtitle reader. SRT and embedded MOV text were tested. ASS, SSA and WebVTT are converted to plain subtitles when Jellyfin can read them. Original styling and player-specific timing offsets are not preserved. Image subtitles like PGS and VobSub are unsupported. If no dialogue overlaps the selection, change the range, type a caption, or choose Off. For a missing language or empty squares, check installed fonts in your container. First use of an embedded track can take longer while Jellyfin fills its subtitle cache.
- MP4 supports 0.5–60 seconds, H.264 video up to 1280 × 720, AAC stereo when audio is present. Server output must be below 8,000,000 bytes. If it exceeds that limit the server retries with a lower bitrate. Very busy scenes and longer clips can lose detail.
- Single local video file with an embedded audio track. The plugin uses the audio index reported by Jellyfin when available, otherwise the first embedded track. Wait a moment after switching tracks. No external audio, HDR tone mapping, live TV, disc folders, or support for alternate versions with a different source ID. Check the preview before sending.
- One export at a time, with a 110-second encoding timeout. A temporary file is removed after processing. Closing the panel aborts the browser request. The original video is untouched.
- All users with access to the item and permissions to download and transcode audio and video can use this plugin. It rejects API keys. It does not grant new library permissions.
- For MP4, with Linux Quick Sync and hardware encoding enabled in Jellyfin, the plugin uses the configured QSV device or defaults to /dev/dri/renderD128. Decoding and scaling use CPU. The finished panel shows **Quick Sync** or **CPU**. If the hardware encoder fails, it retries in software. If you expected Quick Sync and see CPU, check Jellyfin's hardware encoding setting, device mapping, container permissions and JellySnip FFmpeg messages in the server log.
- If the bookmark cannot find playback, use one active Jellyfin Web playback tab, wait a few seconds, pause, and try again. Check that the displayed title and time match, especially on transcoded streams where Jellyfin can report a delayed clock. If the panel never opens, use the bookmark URL field on the setup page and check that your site allows bookmarklets. Use your own Jellyfin Web origin rather than a separate hosted client.

## Validation

Tested with temporary Windows Jellyfin Server 12.1 and 12.4 instances, Firefox 162, synthetic media and CPU encoding. Firefox saved both an animated GIF and an MP4. Five seconds of synthetic footage took about 1.21 MB as a 60-frame GIF. The included original cartoon took 0.81 MB. A 15-second MP4 was approximately 4 MB. Subtitle checks included switching cues, a partial first cue, a gap with no caption, a custom caption and a selection without any dialogue. The tests also verified audio track selection, refusal of invalid ranges, a mismatched item and a signed-out request. Linux, Intel hardware, reverse proxies and your library were not part of the test.

## Build it yourself

Needs the .NET 10 SDK and Node.js. From the repository folder, run:

    dotnet build server -c Release
    node build.cjs

The generated Install folder contains the two plugin files and the Firefox setup page. Install those together when updating.

What's where:

- `server/Snip.cs` is the whole server plugin: the clip endpoint, subtitle handling and FFmpeg calls.
- `bookmark.js` is the Firefox bookmark. It runs only when you click it, and relies on Jellyfin Web exposing `window.ApiClient`, which could change in future releases.
- `setup.html` is the template for Start here.html. `build.cjs` puts the bookmark into it.
- `qa/` holds the end-to-end checks used for testing. They start a temporary portable Jellyfin server on Windows from `qa/scratch` and drive headless Firefox.

## Issues and contributions

Bug reports and pull requests are welcome on [GitHub Issues](../../issues). Please include your Jellyfin version, how it is installed, and any JellySnip lines from the server log.

## License

Copyright (C) 2026 Nick Nero. JellySnip is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License, version 3 or later. See [LICENSE](LICENSE).

References: [Jellyfin container storage](https://jellyfin.org/docs/general/installation/container/), [plugin guide](https://jellyfin.org/docs/general/server/plugins/) and [Intel hardware acceleration](https://jellyfin.org/docs/general/post-install/transcoding/hardware-acceleration/intel/).

