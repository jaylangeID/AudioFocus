<p align="center"><img src="edge-extension/icon128.png" width="80" height="80" alt=""></p>

<h1 align="center">AudioFocus</h1>

<p align="center"><strong>Hear what you’re looking at.</strong><br>
AudioFocus uses your webcam to fade or pause audio as you look between monitors.</p>

<h2 align="center"><a href="https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-0.1.0-beta.1-win-x64.msi">↓ Download AudioFocus for Windows</a></h2>

<p align="center">Windows 10 or 11 (x64) · 141 MB installer (.msi) · Unsigned beta<br>
Double-click the downloaded file, then open <strong>AudioFocus</strong> from the Start menu.</p>

<p align="center"><a href="docs/AudioFocus-demo.mp4">Watch the 20-second demo</a> · <a href="#get-started">Get started</a> · <a href="https://github.com/jaylangeID/AudioFocus/releases/tag/v0.1.0-beta.1">Release notes</a> · <a href="PRIVACY.md">Privacy</a></p>

Play a game on your centre screen and keep a video on the left. Look left and the game fades to a level you choose. Look back and the video pauses. Turn away to talk to someone and both can go quiet.

AudioFocus estimates which monitor you’re facing from head movement and eye position. **Camera frames stay on your PC.** It never asks for microphone access. The demo uses simulated screens and original audio.

![AudioFocus with Centre in focus, one Edge window set to fade, another set to pause and Teams ignored. The screenshot uses sample apps.](docs/audiofocus.png)

## Get started

**Windows x64 beta** · Windows 10 build 19041 or newer, or Windows 11 · [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) · two or three displays side by side.

1. [Download the Windows installer](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-0.1.0-beta.1-win-x64.msi) and double-click it. Open **AudioFocus** from the Start menu. This beta is unsigned, so Windows may show an unknown publisher warning.
2. Play something on each screen. In AudioFocus, press **Start** and allow camera access when prompted.
3. Look naturally at each dot and press **Space**. Each screen has three targets. **Esc** cancels without replacing an existing calibration.
4. In **Audio mixer**, check each app’s screen. Select **Auto** to follow its window or choose a fixed screen. Then pick what happens when you look away.

| Setting | What happens |
| --- | --- |
| **Fade** | The app keeps playing at your chosen percentage of its original level. Set the transition time with **Fade duration**. |
| **Pause** | A supported player pauses. AudioFocus resumes only media it paused. |
| **Ignore** | The app keeps its usual behaviour, including when you look away from all screens. |
| **No screen** | Lower all controlled apps to one level, use individual levels, mute, restore normal volume or assume Centre. |

**Close or minimise** to keep working in the tray. Double-click the tray icon to reopen. **Stop & restore** stops the camera and releases audio control. Right-click the tray icon and choose **Quit AudioFocus** to exit. Quit before updating or moving a portable copy.

**Prefer a portable copy?** [Download the portable ZIP](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-0.1.0-beta.1-win-x64.zip), extract the whole folder and open `AudioFocus.exe`. Both downloads include the tracking model, Node.js and .NET.

Both packages are unsigned. Check the download source and compare the file’s SHA-256 with the [published checksums](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/SHA256SUMS.txt). See the [third-party notices](THIRD-PARTY-NOTICES.md) for the terms that apply to bundled components.

## Two Edge windows

Windows can give multiple Edge windows a shared volume slider. **Pause** can still work through Windows media controls. For separate volume fades, use the included, optional **AudioFocus Tab Volume** extension.

1. Put one visible Edge window on each screen. Choose **Fade** for the window you want to lower.
2. In that Edge profile, open `edge://extensions/`, enable **Developer mode**, then choose **Load unpacked**. Select the **edge-extension** folder inside AudioFocus. The in-app **Missing from Extensions?** instructions show its location. The installer puts it in `%LOCALAPPDATA%\Programs\AudioFocus\edge-extension`.
3. Return to the video tab and choose **Extensions → AudioFocus Tab Volume** once. Check for **Tab volume connected** in AudioFocus. Leave tabs set to Pause alone.

Click again to disconnect. Reloading the page may require reconnecting. Use one connected media tab per screen. If your organisation disables developer mode, use **Pause** or leave that window off.

| Badge | What to check |
| --- | --- |
| ON | AudioFocus found a player and matched the window. |
| 0 | Start playback. Some sites use inaccessible embedded players or restrict volume changes. |
| ? | Keep one visible Edge window per display. Differences in display scaling can prevent a match. |
| … | Start AudioFocus and check the connection. |
| ! | Edge could not grant access to this page. Try a regular video page. |

## Make it feel natural

- **Switching too quickly?** Increase **Attention delay** in **Camera & tracking**. There is extra protection against repeated switching at screen edges.
- **Losing tracking on a wide turn?** Try **Remember turns when my face disappears**. This can also hold the last direction if you walk away mid-turn. With two screens, adjust **Right of Centre** for conversations off to your right.
- **New camera or moved monitors?** Quit and reopen the app, then use **Recalibrate**. Good lighting and a fixed camera help. Head direction is the fallback when eye measurements are unclear.
- **Want to check the mix without a camera?** Choose **Test Left** or **Test Centre** in the mixer and press **Test audio**. Use **Stop & restore** when done.

## Beta limitations

AudioFocus controls apps on the default Windows multimedia output. Some apps share an audio session or expose no playback controls. Where possible, an unsupported Pause falls back to a fade on a dedicated session. Shared Edge volume stays untouched. Live streams can fall behind after a pause. Manual volume changes take priority. A helper watchdog releases control after three seconds without commands. Forcibly terminating the helper can prevent restoration.

If a setup behaves differently, open a GitHub issue with the app version, display layout, scaling and steps to reproduce. Leave out camera images, private titles, URLs and account details.

## Support AudioFocus

I built AudioFocus because I got tired of reaching for the volume slider every time I looked at another screen. If it’s made your setup a little easier too, you can [buy me a coffee ☕](https://buymeacoffee.com/jaylange).

## Licence

© 2026 AudioFocus contributors. Original code is released under the [MIT licence](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for the model, runtimes and Windows components.

[Build from source](docs/DEVELOPMENT.md)
