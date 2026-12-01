using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;

namespace LcscAdKit.Installer
{
    public class AltiumTarget
    {
        public string Name { get; set; }
        public string ExtensionsDir { get; set; }
        public string RegistryPath { get; set; }
        public string Uid { get; set; }

        public override string ToString()
        {
            return Name;
        }
    }

    public class InstallerForm : Form
    {
        private ComboBox cbTargets;
        private Button btnBrowse;
        private Label lblTarget;
        private Label lblStatus;
        private ProgressBar progressBar;
        private Button btnInstall;
        private Button btnUninstall;
        private TextBox txtLog;
        private List<AltiumTarget> targets = new List<AltiumTarget>();

        public InstallerForm()
        {
            InitializeComponent();
            LoadTargets();
        }

        private void InitializeComponent()
        {
            this.Text = "LcscAdKit 安装向导 — 立创元器件 AD 扩展";
            this.Size = new Size(580, 420);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.Font = new Font("Microsoft YaHei", 9F, FontStyle.Regular);
            this.BackColor = Color.FromArgb(245, 247, 250);

            Panel headerPanel = new Panel();
            headerPanel.Dock = DockStyle.Top;
            headerPanel.Height = 70;
            headerPanel.BackColor = Color.FromArgb(24, 144, 255);

            Label titleLabel = new Label();
            titleLabel.Text = "LcscAdKit 安装向导";
            titleLabel.Font = new Font("Microsoft YaHei", 14F, FontStyle.Bold);
            titleLabel.ForeColor = Color.White;
            titleLabel.Location = new Point(20, 12);
            titleLabel.AutoSize = true;
            headerPanel.Controls.Add(titleLabel);

            Label subTitle = new Label();
            subTitle.Text = "在 Altium Designer 中直接检索立创/嘉立创元器件、符号、封装与 3D 模型";
            subTitle.Font = new Font("Microsoft YaHei", 9F, FontStyle.Regular);
            subTitle.ForeColor = Color.FromArgb(230, 247, 255);
            subTitle.Location = new Point(22, 42);
            subTitle.AutoSize = true;
            headerPanel.Controls.Add(subTitle);
            this.Controls.Add(headerPanel);

            lblTarget = new Label();
            lblTarget.Text = "目标 Altium Designer 版本:";
            lblTarget.Location = new Point(25, 90);
            lblTarget.AutoSize = true;
            this.Controls.Add(lblTarget);

            cbTargets = new ComboBox();
            cbTargets.DropDownStyle = ComboBoxStyle.DropDownList;
            cbTargets.Location = new Point(25, 115);
            cbTargets.Size = new Size(395, 26);
            this.Controls.Add(cbTargets);

            btnBrowse = new Button();
            btnBrowse.Text = "手动指定...";
            btnBrowse.Location = new Point(430, 114);
            btnBrowse.Size = new Size(110, 27);
            btnBrowse.BackColor = Color.FromArgb(240, 242, 245);
            btnBrowse.FlatStyle = FlatStyle.Flat;
            btnBrowse.FlatAppearance.BorderColor = Color.FromArgb(217, 217, 217);
            btnBrowse.Cursor = Cursors.Hand;
            btnBrowse.Click += (s, e) => OnBrowseFolder();
            this.Controls.Add(btnBrowse);

            progressBar = new ProgressBar();
            progressBar.Location = new Point(25, 155);
            progressBar.Size = new Size(515, 18);
            progressBar.Style = ProgressBarStyle.Continuous;
            this.Controls.Add(progressBar);

            lblStatus = new Label();
            lblStatus.Text = "就绪。请选择目标版本后点击【一键安装】。";
            lblStatus.Location = new Point(25, 180);
            lblStatus.Size = new Size(515, 20);
            lblStatus.ForeColor = Color.FromArgb(100, 100, 100);
            this.Controls.Add(lblStatus);

            txtLog = new TextBox();
            txtLog.Multiline = true;
            txtLog.ReadOnly = true;
            txtLog.ScrollBars = ScrollBars.Vertical;
            txtLog.Location = new Point(25, 205);
            txtLog.Size = new Size(515, 115);
            txtLog.BackColor = Color.White;
            txtLog.Font = new Font("Consolas", 8.5F);
            this.Controls.Add(txtLog);

            btnInstall = new Button();
            btnInstall.Text = "一键安装 (Install)";
            btnInstall.Location = new Point(295, 335);
            btnInstall.Size = new Size(140, 36);
            btnInstall.BackColor = Color.FromArgb(24, 144, 255);
            btnInstall.ForeColor = Color.White;
            btnInstall.FlatStyle = FlatStyle.Flat;
            btnInstall.FlatAppearance.BorderSize = 0;
            btnInstall.Font = new Font("Microsoft YaHei", 10F, FontStyle.Bold);
            btnInstall.Cursor = Cursors.Hand;
            btnInstall.Click += async (s, e) => await DoInstall();
            this.Controls.Add(btnInstall);

            btnUninstall = new Button();
            btnUninstall.Text = "卸载 (Uninstall)";
            btnUninstall.Location = new Point(445, 335);
            btnUninstall.Size = new Size(95, 36);
            btnUninstall.BackColor = Color.FromArgb(220, 223, 230);
            btnUninstall.ForeColor = Color.FromArgb(96, 98, 102);
            btnUninstall.FlatStyle = FlatStyle.Flat;
            btnUninstall.FlatAppearance.BorderSize = 0;
            btnUninstall.Cursor = Cursors.Hand;
            btnUninstall.Click += async (s, e) => await DoUninstall();
            this.Controls.Add(btnUninstall);
        }

        private void Log(string msg)
        {
            if (this.InvokeRequired)
            {
                this.Invoke(new Action<string>(Log), msg);
                return;
            }
            txtLog.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + msg + Environment.NewLine);
        }

        private void SetStatus(string text, int percent = -1)
        {
            if (this.InvokeRequired)
            {
                this.Invoke(new Action<string, int>(SetStatus), text, percent);
                return;
            }
            lblStatus.Text = text;
            if (percent >= 0 && percent <= 100)
            {
                progressBar.Value = percent;
            }
        }

        private void LoadTargets()
        {
            targets = InstallerCore.FindAltiumTargets();
            cbTargets.Items.Clear();
            if (targets.Count > 0)
            {
                if (targets.Count > 1)
                {
                    cbTargets.Items.Add(new AltiumTarget
                    {
                        Name = "【全部检测到的 Altium 版本】(共 " + targets.Count + " 个)",
                        ExtensionsDir = "ALL"
                    });
                }
                foreach (var t in targets) cbTargets.Items.Add(t);
                cbTargets.SelectedIndex = 0;
                Log("自动检测到 " + targets.Count + " 个 Altium Designer 安装目标。");
            }
            else
            {
                cbTargets.Items.Add("未自动检测到 Altium Designer (请点击右侧【手动指定】)");
                cbTargets.SelectedIndex = 0;
                btnInstall.Enabled = false;
                btnUninstall.Enabled = false;
                Log("未在默认路径下找到 Altium 扩展目录，可点击【手动指定】选择。");
            }
        }

        private void OnBrowseFolder()
        {
            using (FolderBrowserDialog fbd = new FolderBrowserDialog())
            {
                fbd.Description = "请选择 Altium Designer 的 ProgramData 目录或 Extensions 目录:";
                fbd.ShowNewFolderButton = false;
                if (fbd.ShowDialog() == DialogResult.OK)
                {
                    string path = fbd.SelectedPath;
                    string extDir = path;
                    string regFile = Path.Combine(extDir, "ExtensionsRegistry.xml");
                    if (!File.Exists(regFile))
                    {
                        if (Directory.Exists(Path.Combine(path, "Extensions")))
                        {
                            extDir = Path.Combine(path, "Extensions");
                            regFile = Path.Combine(extDir, "ExtensionsRegistry.xml");
                        }
                    }
                    if (!File.Exists(regFile))
                    {
                        try
                        {
                            Directory.CreateDirectory(extDir);
                            File.WriteAllText(regFile, "<?xml version=\"1.0\" encoding=\"utf-8\"?>\r\n<Extensions>\r\n</Extensions>\r\n", new UTF8Encoding(false));
                        }
                        catch (Exception ex)
                        {
                            MessageBox.Show("无法在所选目录配置 ExtensionsRegistry.xml:\n" + ex.Message, "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                            return;
                        }
                    }
                    var customTarget = new AltiumTarget
                    {
                        Name = "自定义: " + path,
                        ExtensionsDir = extDir,
                        RegistryPath = regFile,
                        Uid = "CUSTOM"
                    };
                    targets.Add(customTarget);
                    cbTargets.Items.Add(customTarget);
                    cbTargets.SelectedItem = customTarget;
                    btnInstall.Enabled = true;
                    btnUninstall.Enabled = true;
                    Log("已添加自定义目标: " + extDir);
                }
            }
        }

        private async Task DoInstall()
        {
            if (cbTargets.SelectedItem == null || !(cbTargets.SelectedItem is AltiumTarget)) return;
            var target = (AltiumTarget)cbTargets.SelectedItem;

            btnInstall.Enabled = false;
            btnUninstall.Enabled = false;
            btnBrowse.Enabled = false;
            cbTargets.Enabled = false;

            try
            {
                await Task.Run(() =>
                {
                    if (target.ExtensionsDir == "ALL")
                    {
                        foreach (var t in targets)
                        {
                            if (t.ExtensionsDir != "ALL")
                            {
                                InstallerCore.Install(t, Log, SetStatus);
                            }
                        }
                    }
                    else
                    {
                        InstallerCore.Install(target, Log, SetStatus);
                    }
                });
                MessageBox.Show("LcscAdKit 安装成功！\n\n请启动或重启 Altium Designer，在 Panels 面板或导航中即可打开 LcscAdKit。",
                                "安装完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch (Exception ex)
            {
                Log("安装异常: " + ex.Message);
                MessageBox.Show("安装过程中发生错误:\n" + ex.Message, "安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                btnInstall.Enabled = true;
                btnUninstall.Enabled = true;
                btnBrowse.Enabled = true;
                cbTargets.Enabled = true;
            }
        }

        private async Task DoUninstall()
        {
            if (cbTargets.SelectedItem == null || !(cbTargets.SelectedItem is AltiumTarget)) return;
            var target = (AltiumTarget)cbTargets.SelectedItem;

            if (MessageBox.Show("确定要从 " + target.Name + " 中卸载 LcscAdKit 吗？", "确认卸载",
                                MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                return;

            btnInstall.Enabled = false;
            btnUninstall.Enabled = false;
            btnBrowse.Enabled = false;
            cbTargets.Enabled = false;

            try
            {
                await Task.Run(() =>
                {
                    if (target.ExtensionsDir == "ALL")
                    {
                        foreach (var t in targets)
                        {
                            if (t.ExtensionsDir != "ALL")
                            {
                                InstallerCore.Uninstall(t, Log, SetStatus);
                            }
                        }
                    }
                    else
                    {
                        InstallerCore.Uninstall(target, Log, SetStatus);
                    }
                });
                MessageBox.Show("LcscAdKit 已成功卸载。", "卸载完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch (Exception ex)
            {
                Log("卸载异常: " + ex.Message);
                MessageBox.Show("卸载失败: " + ex.Message, "错误", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally
            {
                btnInstall.Enabled = true;
                btnUninstall.Enabled = true;
                btnBrowse.Enabled = true;
                cbTargets.Enabled = true;
            }
        }
    }

    public static class InstallerCore
    {
        private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);
        public static List<AltiumTarget> FindAltiumTargets()
        {
            var list = new List<AltiumTarget>();
            string programData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            string altiumRoot = Path.Combine(programData, "Altium");
            if (Directory.Exists(altiumRoot))
            {
                foreach (string dir in Directory.GetDirectories(altiumRoot))
                {
                    if (dir.EndsWith("_Security", StringComparison.OrdinalIgnoreCase)) continue;
                    string extDir = Path.Combine(dir, "Extensions");
                    string regFile = Path.Combine(extDir, "ExtensionsRegistry.xml");
                    if (File.Exists(regFile))
                    {
                        string folderName = Path.GetFileName(dir);
                        string uid = "";
                        var match = Regex.Match(folderName, @"\{[A-Fa-f0-9\-]+\}");
                        if (match.Success) uid = match.Value;

                        string displayName = folderName;
                        try
                        {
                            string text = File.ReadAllText(regFile, Encoding.UTF8);
                            var vMatch = Regex.Match(text, @"<PlatformVersions>\s*<DXP BuildNumber=""([^""]+)""");
                            if (vMatch.Success) displayName += " (Build " + vMatch.Groups[1].Value + ")";
                        }
                        catch { }

                        list.Add(new AltiumTarget
                        {
                            Name = displayName,
                            ExtensionsDir = extDir,
                            RegistryPath = regFile,
                            Uid = uid
                        });
                    }
                }
            }
            return list;
        }

        public static void CheckAndCloseAltium(Action<string> log)
        {
            var procs = Process.GetProcessesByName("X2");
            if (procs.Length > 0)
            {
                log("检测到 Altium Designer 正在运行，正在关闭 X2.EXE...");
                foreach (var p in procs)
                {
                    try { p.Kill(); p.WaitForExit(3000); } catch { }
                }
            }
        }

        public static void Install(AltiumTarget target, Action<string> log, Action<string, int> setStatus)
        {
            setStatus("正在检查运行进程...", 10);
            CheckAndCloseAltium(log);

            string appDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string packageRoot = appDir;
            if (!Directory.Exists(Path.Combine(packageRoot, "backend")) && Directory.Exists(Path.Combine(packageRoot, "package")))
            {
                packageRoot = Path.Combine(packageRoot, "package");
            }

            string targetExtDir = Path.Combine(target.ExtensionsDir, "LcscAdKit");
            log("目标安装目录: " + targetExtDir);
            setStatus("正在部署扩展核心文件...", 30);

            Directory.CreateDirectory(targetExtDir);
            string[] topFiles = new string[] { "LcscAdPlugin.dll", "iDesignADBackend.exe", "LcscAdKit.ins", "LcscAdKit.rcs" };
            foreach (var f in topFiles)
            {
                string src = Path.Combine(packageRoot, f);
                if (File.Exists(src))
                {
                    string dst = Path.Combine(targetExtDir, f);
                    File.Copy(src, dst, true);
                    UnblockFile(dst);
                    log("拷贝文件: " + f);
                }
            }

            string[] subDirs = new string[] { "Scripts", "backend", "web", "runtime" };
            int step = 40;
            foreach (var dir in subDirs)
            {
                string srcDir = Path.Combine(packageRoot, dir);
                if (Directory.Exists(srcDir))
                {
                    setStatus("正在部署组件: " + dir + "...", step);
                    log("正在复制目录: " + dir + " (包含独立运行环境及资源)");
                    CopyDirectory(srcDir, Path.Combine(targetExtDir, dir));
                }
                step += 15;
            }

            setStatus("解除文件系统策略锁定...", 80);
            UnblockDirectory(targetExtDir);

            setStatus("正在写入 Altium 扩展注册表...", 85);
            log("写入注册表: " + target.RegistryPath);
            RegisterExtension(target.RegistryPath, targetExtDir, log);

            setStatus("初始化用户配置...", 95);
            InitSettings();

            setStatus("安装完成！", 100);
            log("LcscAdKit 部署完成！");
        }

        public static void Uninstall(AltiumTarget target, Action<string> log, Action<string, int> setStatus)
        {
            setStatus("正在检查运行进程...", 10);
            CheckAndCloseAltium(log);

            string targetExtDir = Path.Combine(target.ExtensionsDir, "LcscAdKit");
            setStatus("正在清理扩展注册表...", 50);
            UnregisterExtension(target.RegistryPath, log);

            setStatus("正在删除文件...", 80);
            if (Directory.Exists(targetExtDir))
            {
                try
                {
                    Directory.Delete(targetExtDir, true);
                    log("已删除目录: " + targetExtDir);
                }
                catch (Exception ex)
                {
                    log("删除目录受阻: " + ex.Message);
                }
            }

            setStatus("卸载完成！", 100);
            log("LcscAdKit 卸载完成。");
        }

        private static void CopyDirectory(string sourceDir, string destinationDir)
        {
            Directory.CreateDirectory(destinationDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string destFile = Path.Combine(destinationDir, Path.GetFileName(file));
                File.Copy(file, destFile, true);
                UnblockFile(destFile);
            }
            foreach (string subDir in Directory.GetDirectories(sourceDir))
            {
                string destSubDir = Path.Combine(destinationDir, Path.GetFileName(subDir));
                CopyDirectory(subDir, destSubDir);
            }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool DeleteFile(string lpFileName);

        public static void UnblockFile(string path)
        {
            try
            {
                DeleteFile(path + ":Zone.Identifier");
            }
            catch { }
        }

        public static void UnblockDirectory(string dirPath)
        {
            try
            {
                if (!Directory.Exists(dirPath)) return;
                foreach (string file in Directory.GetFiles(dirPath, "*", SearchOption.AllDirectories))
                {
                    UnblockFile(file);
                }
            }
            catch { }
        }

        private static void RegisterExtension(string registryXmlPath, string extDir, Action<string> log)
        {
            string raw = File.ReadAllText(registryXmlPath, Encoding.UTF8);

            string backupDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LcscAdKit", "registry-backups");
            Directory.CreateDirectory(backupDir);
            string backupPath = Path.Combine(backupDir, "RegistryBackup-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".xml");
            File.WriteAllText(backupPath, raw, Utf8NoBom);
            log("已备份原登记文件至: " + backupPath);

            double oleDate = (DateTime.Now - new DateTime(1899, 12, 30)).TotalSeconds / 86400.0;
            string itemXml = string.Format(
@"  <Item HRID=""LcscAdKit"" Guid=""{0}"">
    <Path>{1}</Path>
    <Status>0</Status>
    <VaultGuid></VaultGuid>
    <CreatedBy>LcscAdKit</CreatedBy>
    <CategoryGuid>B961F669-1755-4BD0-8C77-53C8BDA2AA50</CategoryGuid>
    <CategoryName></CategoryName>
    <ReadMe></ReadMe>
    <Help></Help>
    <Requirements></Requirements>
    <Title>LcscAdKit</Title>
    <ShortDescription>LCSC component catalog for Altium Designer</ShortDescription>
    <LongDescription></LongDescription>
    <SmallImage></SmallImage>
    <LargeImage></LargeImage>
    <Version>0.1.0.0</Version>
    <VersionGuid>{2}</VersionGuid>
    <ReleasedDate>0</ReleasedDate>
    <ReleaseNotes>Original interoperability scaffold</ReleaseNotes>
    <DateInstalled>{3:F8}</DateInstalled>
    <PlatformVersions>
      <DXP BuildNumber=""0.0.0.0""/>
      <EDP BuildNumber=""0.0.0.0""/>
      <MaxDXP BuildNumber=""0.0.0.0""/>
      <MaxEDP BuildNumber=""0.0.0.0""/>
    </PlatformVersions>
  </Item>
",
                Guid.NewGuid().ToString("B").ToUpper(),
                extDir,
                Guid.NewGuid().ToString("B").ToUpper(),
                oleDate);

            string newText;
            if (raw.Contains("HRID=\"LcscAdKit\""))
            {
                newText = Regex.Replace(raw, @"  <Item HRID=""LcscAdKit"".*?</Item>\r?\n", itemXml, RegexOptions.Singleline);
                log("更新已有 LcscAdKit 登记项");
            }
            else
            {
                int insertPos = raw.LastIndexOf("</Extensions>", StringComparison.OrdinalIgnoreCase);
                if (insertPos < 0)
                {
                    insertPos = raw.LastIndexOf("</ExtensionsRegistry>", StringComparison.OrdinalIgnoreCase);
                }

                if (insertPos >= 0)
                {
                    newText = raw.Substring(0, insertPos) + itemXml + raw.Substring(insertPos);
                    log("插入全新 LcscAdKit 登记项");
                }
                else
                {
                    newText = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n<Extensions>\r\n" + itemXml + "</Extensions>\r\n";
                    log("创建全新 Extensions 根节点并写入登记项");
                }
            }

            File.WriteAllText(registryXmlPath, newText, Utf8NoBom);
        }

        private static void UnregisterExtension(string registryXmlPath, Action<string> log)
        {
            if (!File.Exists(registryXmlPath)) return;
            string raw = File.ReadAllText(registryXmlPath, Encoding.UTF8);
            if (raw.Contains("HRID=\"LcscAdKit\""))
            {
                string newText = Regex.Replace(raw, @"  <Item HRID=""LcscAdKit"".*?</Item>\r?\n", "", RegexOptions.Singleline);
                File.WriteAllText(registryXmlPath, newText, Utf8NoBom);
                log("已从注册表中移除 LcscAdKit 登记项");
            }
        }

        private static void InitSettings()
        {
            try
            {
                string localDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LcscAdKit");
                Directory.CreateDirectory(localDir);
                string settingsPath = Path.Combine(localDir, "settings.json");
                if (!File.Exists(settingsPath))
                {
                    File.WriteAllText(settingsPath, "{\n  \"auto_open_plugin\": true\n}\n", Encoding.UTF8);
                }
            }
            catch { }
        }
    }

    public static class Program
    {
        [STAThread]
        public static int Main(string[] args)
        {
            // 命令行静默安装支持: Setup.exe /S 或 Setup.exe -silent
            bool silent = false;
            foreach (var a in args)
            {
                if (a.Equals("/s", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("-s", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("-silent", StringComparison.OrdinalIgnoreCase) ||
                    a.Equals("--silent", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                }
            }

            if (silent)
            {
                var targets = InstallerCore.FindAltiumTargets();
                if (targets.Count == 0) return 1;
                int success = 0;
                foreach (var t in targets)
                {
                    try
                    {
                        InstallerCore.Install(t, Console.WriteLine, (s, p) => {});
                        success++;
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine("安装失败: " + ex.Message);
                    }
                }
                return success > 0 ? 0 : 2;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
            return 0;
        }
    }
}
