# Developing AudioFocus

Use x64 Windows, a supported .NET 10 SDK, Node.js 26 with npm, Windows PowerShell and the WebView2 Runtime. PowerShell 7.4 or later is required for packaging. The release build uses SDK 10.0.405 and Node.js 26.15.1.

## Source checkout

Quit any running copy from the tray before launching a different build. Run from the repository root.

```powershell
npm ci --ignore-scripts
dotnet build mixer -c Release
dotnet build desktop -c Release
npm test
.\AudioFocus.cmd
```

The launcher builds missing components. Rebuild explicitly after C# changes. The desktop app hosts the local controller at `http://127.0.0.1:48327/`. It opens a dedicated WebView2 profile and monitors its own Node.js process. The server loads model assets locally, reads the Windows display layout and sends relative levels and playback requests to the mixer.

For the browser-only development controller use `npm start`. Keep the controller visible and use just one controller at a time. It has separate site storage and manual capture controls. The desktop version is the target for guided calibration and tray operation.

## Checks

```powershell
npm test
dotnet run --project checks/playback -c Release -- --routing-only
dotnet run --project checks/interface -c Release
```

The routing tests use simulated windows. The interface check requires an interactive Windows desktop with WebView2. It runs in a hidden test window with its own profile, simulated camera tracks, sample apps and a local test page. It checks calibration, cancellation, camera shutdown, audio tests, Edge setup, screen sizes, zoom, empty lists and disconnection. Screenshots stay under `checks/interface/bin`. Only publish screenshots from this fixture.

For live Windows integration tests, first quit AudioFocus and any other copy of the test apps. `npm run check:audio` starts a silent mixer session and tests its fade and recovery. `dotnet run --project checks/playback -c Release` checks playback with a dedicated silent media session. These checks interact with Windows media controls and require a working audio device.

## Build the Windows release

```powershell
pwsh -File scripts/build-release.ps1
```

The build requires access to npm, NuGet and the official Node.js distribution if the matching runtime is unavailable. It installs WiX in the ignored build folder. The script runs automated tests, builds the Windows app and mixer, verifies the model and runtime digests, stages an explicit file list, and generates a per-user MSI, a portable ZIP and SHA-256 checksums in `dist/release`. The installer and ZIP are unsigned.

Use a clean checkout for release builds. Verify both formats on Windows before shipping. Confirm a first launch without developer tools, cancellation of camera access, six or nine targets, switching, manual adjustments, tray operation, Stop, Quit and removal. Inspect the package file list, licences and checksums. Update the npm version and project versions together, and review the pinned runtime and notices when dependencies change.

The Windows GitHub workflow builds pull requests and main-branch changes. A manual workflow run or a matching version tag retains the packages for review. It has no permission to publish a release.

## Code map

- `public/` contains the controller, calibration, tracking and routing logic.
- `desktop/` hosts WebView2, the tray icon, calibration targets and server lifecycle.
- `mixer/` handles Core Audio sessions, monitor placement and Windows media playback.
- `server.js` and `edge-tabs.js` manage local controller messages and display matching.
- `edge-extension/` supplies opt-in control of HTML media elements.
- `checks/` contains Windows-specific regression tests.

Please include a regression test when fixing routing, restoration or calibration behaviour. Keep local defaults, profiles, recordings and diagnostic logs out of commits.
