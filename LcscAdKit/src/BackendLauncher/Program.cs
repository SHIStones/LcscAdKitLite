// LcscAdKit 后端启动器:以 iDesignADBackend.exe 名义拉起 Python 后端。
// 契约:与插件 HostSession 的命令行参数完全一致,原样转发给 python -m lcsc_ad_kit。
// PYTHONPATH 指向 <exe目录>\backend;web 根为 <exe目录>\web。
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;

namespace LcscAdKit
{
    public static class BackendLauncher
    {
        public static int Main(string[] args)
        {
            string exeDir = Path.GetDirectoryName(Assembly.GetEntryAssembly().Location);
            string backendDir = Path.Combine(exeDir, "backend");
            string webRoot = Path.Combine(exeDir, "web");

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = FindPython();
            psi.Arguments = "-m lcsc_ad_kit " + JoinArgs(args) + " --web-root \"" + webRoot + "\"";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.EnvironmentVariables["PYTHONPATH"] = backendDir;
            psi.WorkingDirectory = exeDir;

            try
            {
                using (Process p = Process.Start(psi))
                {
                    p.WaitForExit();
                    return p.ExitCode;
                }
            }
            catch (Exception ex)
            {
                File.WriteAllText(Path.Combine(Path.GetTempPath(), "lcsc-backend-launch-error.txt"), ex.ToString());
                return 1;
            }
        }

        // 参数带空格/引号时按 Windows 规则重新加引号。
        private static string JoinArgs(string[] args)
        {
            StringBuilder sb = new StringBuilder();
            foreach (string a in args)
            {
                if (sb.Length > 0) { sb.Append(' '); }
                if (a.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0)
                {
                    sb.Append(a);
                }
                else
                {
                    sb.Append('"').Append(a.Replace("\"", "\\\"")).Append('"');
                }
            }
            return sb.ToString();
        }

        private static string FindPython()
        {
            string exeDir = Path.GetDirectoryName(Assembly.GetEntryAssembly().Location);
            string[] embedded = new string[] {
                Path.Combine(exeDir, "runtime", "python.exe"),
                Path.Combine(exeDir, "python", "python.exe"),
                Path.Combine(exeDir, "python.exe")
            };
            foreach (string p in embedded)
            {
                if (File.Exists(p)) return p;
            }

            string[] candidates = new string[] { "python.exe", "python3.exe" };
            foreach (string name in candidates)
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = "where.exe";
                    psi.Arguments = name;
                    psi.UseShellExecute = false;
                    psi.RedirectStandardOutput = true;
                    psi.CreateNoWindow = true;
                    using (Process p = Process.Start(psi))
                    {
                        string first = p.StandardOutput.ReadLine();
                        p.WaitForExit();
                        if (!string.IsNullOrEmpty(first) && File.Exists(first.Trim()))
                        {
                            return first.Trim();
                        }
                    }
                }
                catch (Exception) { }
            }
            return "python.exe";  // 兜底:依赖 PATH
        }
    }
}
