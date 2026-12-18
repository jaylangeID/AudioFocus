# Privacy in AudioFocus

AudioFocus processes camera frames on your PC. The app has no account, advertising, analytics or crash upload. It does not ask for the microphone, record your screen or capture the audio you hear.

## Camera and calibration

- Start, Recalibrate and Start camera can request camera access. AudioFocus estimates head angle and, when visible, iris position. Images and short-lived side-view samples stay in memory. The app does not save video or photos to disk.
- Closing or minimising the desktop window keeps tracking active in the notification area. **Stop & restore** releases the camera and restores the mix. For a camera-only preview, use **Stop camera**. **Quit AudioFocus** from the tray exits the app.
- Screen layout, a camera identifier, calibration angles, relative iris measurements, app names and your mixing preferences persist in local storage. The desktop profile uses `%LOCALAPPDATA%\AudioFocus\WebView2`. The development browser version uses separate site storage for `http://127.0.0.1:48327`.

## Audio and windows

The Windows helper inspects local audio sessions, process identifiers, visible window positions and display names. To map an Edge pause request to the correct player, it can compare media titles with window captions in memory. It does not forward those titles or captions to the server. Other media apps use the normal Windows playback and volume controls.

The Node.js server listens on this PC's loopback address at port 48327. It sends app names, window identifiers, monitor assignments and playback state to the local interface. It is not a security boundary against other programs running on your PC. Do not expose the port to your network. The bundled tracking model loads locally. Windows, the browser runtime and the media sites you use have their own privacy settings.

## Optional Edge extension

**AudioFocus Tab Volume** asks for access to the tab you activate and the local helper. It looks for video and audio elements on that page and accessible same-origin frames. It sends the display position, screen width and number of players to AudioFocus. It does not send page contents, addresses, media titles or audio. It can adjust player volume. Sites may remember their own volume settings.

Click the extension again on that tab to disconnect it. Stopping the desktop app releases volume control, but a connected tab can keep checking for the local helper. Remove the extension in Edge to disable it entirely.

## Optional support link

Choosing **Buy me a coffee** opens [Buy Me a Coffee](https://buymeacoffee.com/jaylange) in your browser. AudioFocus sends no camera frames, calibration data or app details with the link. The site handles any information you enter there.

## Removing data

Quit AudioFocus, then remove the desktop profile folder above if you want to erase local settings and camera calibration. Uninstalling the app may leave that folder in place. If you ran the development browser version, clear its local site data separately. Remove the optional extension in the Edge profile where you installed it.

The developer-only `--diagnostics` switch writes a local `status.json` beside the executable. It includes app state, calibration target metadata and timestamps. Check screenshots, logs and filenames for personal information before posting a public issue. Do not post camera images or your browser profile.
