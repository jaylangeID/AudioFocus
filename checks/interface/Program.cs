using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;

// Isolated WebView, synthetic frames and a simulated mixer. No live hardware.
internal static class InterfaceCheck
{
    [STAThread]
    static int Main()
    {
        ApplicationConfiguration.Initialize();
        using var form = new Form { Opacity = 0, ShowInTaskbar = false, ClientSize = new Size(1024, 1120) };
        var web = new WebView2 { Dock = DockStyle.Fill };
        form.Controls.Add(web);
        int exit = 1;
        form.Shown += async (_, _) =>
        {
            try
            {
                var root = AppContext.BaseDirectory;
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "testprofile"));
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("audiofocus.test", Path.Combine(root, "public"),
                    CoreWebView2HostResourceAccessKind.DenyCors);
                core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
                bool cancel = true;
                int captures = 0;
                string? error = null;
                core.WebMessageReceived += async (_, e) =>
                {
                    using var json = JsonDocument.Parse(e.WebMessageAsJson);
                    var message = json.RootElement;
                    switch (message.GetProperty("type").GetString())
                    {
                        case "target":
                            Console.WriteLine(message.GetProperty("label") + " " + message.GetProperty("hint") + " cancel=" + cancel);
                            if (!cancel && ++captures > 6) { error = "Unexpected calibration step"; return; }
                            await Task.Delay(180);
                            if (!web.IsDisposed) core.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = cancel ? "cancel" : "capture" }));
                            break;
                        case "err":
                            error = message.ToString();
                            break;
                    }
                };
                core.Navigate("https://audiofocus.test/index.html");
                async Task Check(string script)
                {
                    for (int i = 0; i < 65; i++)
                    {
                        await Task.Delay(100);
                        if (error != null) throw new Exception(error);
                        if (await core.ExecuteScriptAsync(script) == "true") return;
                    }
                    throw new Exception("Failed check: " + script);
                }
                async Task Screenshot(string name)
                {
                    await Task.Delay(220);
                    await Check("document.documentElement.scrollWidth <= innerWidth");
                    using var stream = File.Create(Path.Combine(root, name + ".png"));
                    await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                    Console.WriteLine("PASS " + name + " " + await core.ExecuteScriptAsync("[innerWidth, document.documentElement.scrollWidth]"));
                }
                await Check("document.getElementById('power')?.disabled === false");
                await Check("document.querySelector('footer a')?.href === 'https://buymeacoffee.com/jaylange'");
                await Check("document.querySelector('footer a').matches('[target=_blank][rel~=noopener][rel~=noreferrer]')");
                await Screenshot("first");
                await core.ExecuteScriptAsync("reset.click()");
                await Check("window.latestTrack?.readyState === 'ended' && message.textContent.includes('cancelled')");
                cancel = false;
                await core.ExecuteScriptAsync("reset.click()");
                await Check("video.srcObject === null && message.textContent.startsWith('Calibration saved')");
                if (captures != 6) throw new Exception("Expected six captures.");
                await core.ExecuteScriptAsync("power.click()");
                await Check("cameraState.innerText.includes('on') && message.textContent==='Centre screen'");
                await Screenshot("running");
                await core.ExecuteScriptAsync("document.querySelectorAll('nav button')[1].click()");
                await Screenshot("camera");
                await core.ExecuteScriptAsync("power.click()");
                await Check("video.srcObject === null && window.latestTrack.readyState === 'ended'");
                await core.ExecuteScriptAsync("document.querySelectorAll('nav button')[2].click()");
                await Screenshot("away");
                await core.ExecuteScriptAsync("document.querySelectorAll('nav button')[0].click(); window.apps[0].tabPlayers=null");
                await Check("!edgeHelp.hidden && edgeTitle.innerText.includes('Left')");
                await core.ExecuteScriptAsync("edgeSetup.open=true");
                await Check("edgeFolder.textContent.includes('edge-extension')");
                await Screenshot("missing");
                await core.ExecuteScriptAsync("window.apps[0].tabPlayers=1");
                await Check("edgeHelp.hidden");
                await core.ExecuteScriptAsync("mode.value='0';mode.dispatchEvent(new Event('change'));enable.click()");
                await Check("video.srcObject===null && message.innerText.includes('Left')");
                await core.ExecuteScriptAsync("power.click()");
                form.ClientSize = new Size(320, 1030);
                await Screenshot("narrow");
                await core.ExecuteScriptAsync("count.value='3';count.dispatchEvent(new Event('change'))");
                await Screenshot("triple");
                form.ClientSize = new Size(1024, 980);
                web.ZoomFactor = 2;
                await Screenshot("zoom");
                await core.ExecuteScriptAsync("document.documentElement.dir='rtl'");
                await Screenshot("rtl");
                await core.ExecuteScriptAsync("document.documentElement.dir='ltr';window.apps=[]");
                await Check("unavailable.textContent.includes('Play audio')");
                await core.ExecuteScriptAsync("window.down=true");
                await Check("unavailable.textContent.includes('Waiting')");
                exit = 0;
                Console.WriteLine("PASS calibration, camera release, audio tests, Edge connection help and mixer states.");
            }
            catch (Exception e) { Console.Error.WriteLine(e); }
            finally { form.Close(); }
        };
        Application.Run(form);
        return exit;
    }
}
