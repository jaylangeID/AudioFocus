# AudioFocus 0.1.0-beta.1

Hear what you’re looking at. AudioFocus uses an ordinary webcam to follow your attention across two or three Windows displays. Fade an app, pause a supported player or leave it alone. Camera processing stays on your computer.

## Choose a download

| File | Use it for |
| --- | --- |
| `AudioFocus-0.1.0-beta.1-win-x64.msi` | Per-user installer with a Start menu shortcut |
| `AudioFocus-0.1.0-beta.1-win-x64.zip` | Portable copy. Extract the entire ZIP and open AudioFocus.exe |
| `SHA256SUMS.txt` | Compare the release files with the output of Get-FileHash in PowerShell |
| `AudioFocus-demo.mp4` | 20-second simulated example with sound |

The MSI and ZIP are unsigned. Use Windows 10 x64 build 19041 or newer, or Windows 11 x64, with the WebView2 Runtime and two or three side-by-side displays. No developer tools are needed to run the packaged app.

## First run

1. Start playing audio and press **Start**. Allow the camera when prompted.
2. Look at each dot and press **Space**. There are three targets per display. **Esc** cancels calibration.
3. Check the app assignments in the mixer. Try a background level of 25% or choose **Pause** for a video.
4. Closing the window keeps the app in the tray. Use **Stop & restore** to release the camera and sound, or right-click the tray icon and quit.

## Before you test

- Some players lack Windows playback controls. Live streams may fall behind after pausing.
- Edge windows that share a Windows volume slider need the optional unpacked extension for individual fades. Use one connected tab per screen. Volume restrictions on a site or mixed display scaling may prevent matching.
- Camera placement, lighting and large head turns affect accuracy. Recalibrate after moving the camera or changing the layout.
- Please report problems with your display arrangement, scaling, media apps and steps to reproduce. Keep faces, account names, URLs and private media titles out of public issues.

Original code is MIT licensed. The packages include a privacy guide and separate third-party notices, including Microsoft’s Windows SDK terms for the relevant Windows components.
