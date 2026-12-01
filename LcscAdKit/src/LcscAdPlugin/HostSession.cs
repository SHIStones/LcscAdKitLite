// LcscAdKit — 后端进程守护 + /host/* 通道 + 任务派发(原创实现)
// 协议:后端 iDesignADBackend.exe(--session-file --altium-root --version --data-dir
//       --launch-token --host-pid)监听 127.0.0.1:<port>;
//       插件以 host_token 为 Bearer 调 /host/host_poll|host_ack|host_theme。
using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace LcscAdKit
{
    public class HostSession
    {
        private SessionInfo session;
        private Process backend;
        private readonly Timer pollTimer = new Timer();
        private readonly HttpClient http = new HttpClient();
        private bool busy;

        public SessionInfo Session { get { return this.session; } }

        // 启动后端并建立会话(幂等)。
        public async Task<SessionInfo> EnsureStarted()
        {
            if (this.session != null) { return this.session; }
            if (this.busy) { while (this.session == null) { await Task.Delay(100); } return this.session; }
            this.busy = true;
            try
            {
                this.session = await StartCore();
                this.pollTimer.Interval = 500;
                this.pollTimer.Tick += Poll;
                this.pollTimer.Start();
            }
            finally { this.busy = false; }
            return this.session;
        }

        private async Task<SessionInfo> StartCore()
        {
            string pluginDir = Path.GetDirectoryName(typeof(HostSession).Assembly.Location);
            string backendExe = Path.Combine(pluginDir, "iDesignADBackend.exe");
            if (!File.Exists(backendExe))
            {
                throw new FileNotFoundException("缺少后端 iDesignADBackend.exe", backendExe);
            }

            string dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LcscAdKit");
            string sessionDir = Path.Combine(dataDir, "sessions", Process.GetCurrentProcess().Id.ToString());
            Directory.CreateDirectory(sessionDir);
            string sessionFile = Path.Combine(sessionDir, "session.json");
            string launchToken = Guid.NewGuid().ToString("N");

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = backendExe,
                Arguments = "--session-file " + Quote(sessionFile)
                    + " --altium-root " + Quote(GetAltiumRoot())
                    + " --version " + Quote(Application.ProductVersion)
                    + " --data-dir " + Quote(dataDir)
                    + " --launch-token " + Quote(launchToken)
                    + " --host-pid " + Process.GetCurrentProcess().Id.ToString(),
                UseShellExecute = false,
                CreateNoWindow = true
            };
            this.backend = Process.Start(psi);

            // 等待后端写出 session.json(port/token/host_token)
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            while (DateTime.UtcNow < deadline)
            {
                if (File.Exists(sessionFile))
                {
                    try
                    {
                        SessionInfo info = JsonHelper.Read<SessionInfo>(
                            File.ReadAllText(sessionFile, Encoding.UTF8));
                        if (info.port > 0 && info.launch_token == launchToken)
                        {
                            this.http.BaseAddress = new Uri("http://127.0.0.1:" + info.port + "/");
                            return info;
                        }
                    }
                    catch (Exception) { /* 写入未完成,继续等 */ }
                }
                await Task.Delay(200);
            }
            throw new TimeoutException("后端启动超时");
        }

        // 通用 host 调用:POST /host/<op>,Bearer host_token。
        public async Task<string> HostCall(string op, string json)
        {
            if (this.session == null) { await EnsureStarted(); }
            using (HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, "host/" + op))
            {
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", this.session.host_token);
                req.Content = new StringContent(json ?? "{}", Encoding.UTF8, "application/json");
                using (HttpResponseMessage resp = await this.http.SendAsync(req))
                {
                    return await resp.Content.ReadAsStringAsync();
                }
            }
        }

        // 定时拉取后端队列中的任务并执行。
        private async void Poll(object sender, EventArgs e)
        {
            try
            {
                string body = await HostCall("host_poll", "{}");
                if (body == null || body.Length < 3 || body.IndexOf("\"kind\"") < 0) { return; }
                this.pollTimer.Stop();
                ActionRequest action = JsonHelper.Read<ActionRequest>(body);
                Ack ack = Execute(action);
                await HostCall("host_ack", JsonHelper.Write<Ack>(ack));
            }
            catch (Exception) { /* 单次轮询失败不中断 */ }
            finally { this.pollTimer.Start(); }
        }

        private Ack Execute(ActionRequest action)
        {
            if (action == null || action.kind == null)
            {
                return new Ack { state = "error", message = "任务参数无效" };
            }
            try
            {
                if (action.kind == "place" || action.kind == "footprint_place")
                {
                    return PlacementScript.Run(action);
                }
                return new Ack { id = action.id, state = "error", message = "未知任务类型" };
            }
            catch (Exception ex)
            {
                return new Ack { id = action.id, state = "error", message = ex.Message };
            }
        }

        // 主题上报(面板深浅色)。
        public async Task SetTheme(bool dark)
        {
            await HostCall("host_theme", "{\"theme\":\"" + (dark ? "dark" : "light") + "\"}");
        }

        public static string Quote(string value)
        {
            return "\"" + (value ?? "").Replace("\"", "\\\"") + "\"";
        }

        // Pascal 字符串转义(单引号双写)。
        public static string Pascal(string value)
        {
            return (value ?? "").Replace("'", "''");
        }

        private static string GetAltiumRoot()
        {
            // 宿主根目录:由 X2.EXE 所在目录推得(与安装期校验一致)。
            try
            {
                string exe = Process.GetCurrentProcess().MainModule.FileName;
                return Path.GetDirectoryName(exe);
            }
            catch (Exception) { return ""; }
        }
    }
}
