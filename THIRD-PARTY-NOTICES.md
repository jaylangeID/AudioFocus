# Third-party notices

AudioFocus © 2026 AudioFocus contributors. The [MIT licence](LICENSE) covers the original AudioFocus code. The third-party components below retain their own licences and notices. Keep this file and the `licenses` directory with the Windows distribution.

## Windows binaries

Using or distributing the Windows binaries requires agreement to the [Microsoft Windows SDK terms](licenses/Windows-SDK-LICENSE.txt) for the included Windows SDK components. If you disagree, do not use or redistribute those components. Microsoft lists the WinRT projections in its [Windows SDK redistribution list](https://learn.microsoft.com/en-us/legal/windows-sdk/redist#microsoftwindowssdknetref).

| Component | Purpose | Terms and notices |
| --- | --- | --- |
| [Windows SDK for .NET 10.0.19041.57](https://www.nuget.org/packages/Microsoft.Windows.SDK.NET.Ref/10.0.19041.57) | Windows media controls via `Microsoft.Windows.SDK.NET.dll` and `WinRT.Runtime.dll` | © Microsoft Corporation. [SDK terms](licenses/Windows-SDK-LICENSE.txt) and [C#/WinRT runtime licence](licenses/CSharp-WinRT-LICENSE.txt) |
| [.NET 10.0.16](https://www.nuget.org/packages/Microsoft.NETCore.App.Runtime.win-x64/10.0.16) and [Windows Desktop 10.0.16](https://www.nuget.org/packages/Microsoft.WindowsDesktop.App.Runtime.win-x64/10.0.16) | Self-contained desktop app and mixer | © .NET Foundation and contributors. MIT licences for [the runtime](licenses/dotnet-LICENSE.txt) and [Windows Desktop](licenses/dotnet-WindowsDesktop-LICENSE.txt), plus [third-party notices](licenses/dotnet-THIRD-PARTY-NOTICES.txt) |
| [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) | WebView2 SDK assemblies and loader | © Microsoft Corporation. [BSD-style licence](licenses/WebView2-LICENSE.txt) and [notices](licenses/WebView2-NOTICE.txt) |
| [NAudio.Core and NAudio.Wasapi 2.2.1](https://github.com/naudio/NAudio/tree/v2.2.1) | Windows audio session control | © Mark Heath 2023, per NuGet package metadata. [MIT licence from the source release](licenses/NAudio-LICENSE.txt) |
| [Node.js 26.15.1](https://github.com/nodejs/node/tree/v26.15.1) | Local server | © Node.js contributors. [Runtime licence and bundled notices](licenses/Node.js-LICENSE.txt) |

The Microsoft Edge WebView2 Runtime is a separate system prerequisite. AudioFocus packages the SDK loader and uses the runtime installed on the PC.

## Camera tracking

The MediaPipe Authors provide [MediaPipe Tasks Vision 0.10.35](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.35) under the [Apache License, Version 2.0](licenses/MediaPipe-LICENSE.txt). The Windows distribution includes the JavaScript and WebAssembly runtime from the npm package. See [additional notices](licenses/MediaPipe-THIRD-PARTY-NOTICES.txt) for components used by that runtime.

`models/face.task` is an unmodified copy of Google's [Face Landmarker float16 bundle, version 1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task). It contains BlazeFace, Face Mesh V2, Blendshape V2 and facial geometry metadata. The [model card](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) identifies this exact bundle under the [Apache License, Version 2.0](licenses/MediaPipe-LICENSE.txt). The model file has 3,758,596 bytes and SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`.
