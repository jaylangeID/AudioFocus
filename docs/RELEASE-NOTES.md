**Hear what you’re looking at.** Focus on your game and AudioFocus can turn down or pause the video on your other screen. Look back to restore the volume or resume playback. AudioFocus uses your webcam and keeps camera frames on your PC.

## [↓ Download AudioFocus for Windows](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-0.1.0-beta.1-win-x64.msi)

**Windows 10 or 11 (x64) · 141 MB installer (.msi) · Free beta**

Double-click the downloaded **.msi** file, then open **AudioFocus** from the Windows Start menu. The beta is unsigned, so Windows may show an unknown publisher warning.

You’ll need a webcam, two or three monitors side by side, and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). On Windows 10, use build 19041 or newer. No developer tools are required.

[Download the 20-second demo with sound](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-demo.mp4) (simulated) · [Privacy](https://github.com/jaylangeID/AudioFocus/blob/v0.1.0-beta.1/PRIVACY.md)

## First run

1. Play something on each screen. In AudioFocus, press **Start** and allow camera access when prompted.
2. Look at each dot and press **Space**. There are three targets per display. **Esc** cancels calibration.
3. Check the app assignments in the mixer. Try a background level of 25% or choose **Pause** for a video.
4. Closing the window keeps the app in the tray. Use **Stop & restore** to release the camera and sound, or right-click the tray icon and quit.

## Other downloads

- [Portable ZIP for Windows](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/AudioFocus-0.1.0-beta.1-win-x64.zip) — extract the whole folder and open `AudioFocus.exe` to run without installing.
- [SHA-256 checksums](https://github.com/jaylangeID/AudioFocus/releases/download/v0.1.0-beta.1/SHA256SUMS.txt) — compare these with `Get-FileHash` in PowerShell to check the unsigned installer or portable ZIP.

## Before you test

- Some players lack Windows playback controls. Live streams may fall behind after pausing.
- To fade two Edge windows independently, follow the [Edge setup guide](https://github.com/jaylangeID/AudioFocus#two-edge-windows). Use one connected tab per screen. Volume restrictions on a site or mixed display scaling may prevent matching.
- Camera placement, lighting and large head turns affect accuracy. Recalibrate after moving the camera or changing the layout.
- [Report a problem](https://github.com/jaylangeID/AudioFocus/issues/new/choose) with your display arrangement, scaling, media apps and steps to reproduce. Keep faces, account names, URLs and private media titles out of public issues.

If AudioFocus makes your setup a little easier, you can [buy me a coffee](https://buymeacoffee.com/jaylange).

Original code is MIT licensed. The packages include a privacy guide and separate third-party notices, including Microsoft’s Windows SDK terms for the relevant Windows components.
