// LcscAdKit — DXP.ServerModule 服务模块(原创实现)
// 职责:命令注册(ShowPanel)、面板工厂、启动行为。
// 面板生命周期遵循 DXP 约定:MakeView 按名字缓存 view/form;
// 显示前需模块级 + 客户端级双重注册,再由 IGUIManager 显示并激活。
using System;
using System.IO;
using DXP;

namespace LcscAdKit
{
    public class CatalogModule : ServerModule
    {
        public const string PanelName = "LcscAdKit";

        // 字段初始化器在 base(...) 之前执行 —— 必须如此:
        // DXP.ServerModule 基类构造期间就会调用 InitializeCommands()。
        private readonly HostSession hostSession = new HostSession();
        private bool startupHandled;

        // 面板缓存:每个面板名只创建一次 view/form(与 DXP 的视图注册模型匹配)。
        private ServerPanelView view;
        private PluginPanelForm panel;

        public CatalogModule(IClient client)
            : base(client, "LcscAdKit")
        {
            PluginLog.Write("CatalogModule ctor");
        }

        // 命令注册:名字与 .ins/.rcs 中的命令名对应(模块名:命令名)。
        protected override void InitializeCommands()
        {
            CommandLauncher launcher = (CommandLauncher)base.CommandLauncher;
            launcher.RegisterCommand("ShowPanel", new CommandProc(ShowPanel), null);
            PluginLog.Write("InitializeCommands done");
        }

        public void ShowPanel(IServerDocumentView document, ref string parameters)
        {
            PluginLog.Write("command ShowPanel invoked");
            try
            {
                ShowPanelView(PanelName);
            }
            catch (Exception ex)
            {
                PluginLog.Write("ShowPanel exception: " + ex);
            }
        }

        // 面板显示:模块级 + 客户端级注册后显示并激活。
        protected void ShowPanelView(string name)
        {
            this.startupHandled = true;
            ServerPanelView view = MakeView(name);
            if (view == null)
            {
                PluginLog.Write("ShowPanelView: MakeView(" + name + ") -> null");
                return;
            }
            IClient client = GlobalVars.Client;
            if (IClientHelper.GetServerViewFromName(client, name) == null)
            {
                bool present = false;
                for (int i = 0; i < GetViewCount(); i++)
                {
                    if (Internal_GetViews(i) == view) { present = true; break; }
                }
                PluginLog.Write("ShowPanelView: " + name + " not at client, presentInModule=" + present);
                if (!present)
                {
                    AddServerView(view);
                }
                client.AddServerView(view);
            }
            IGUIManager gui = IClientHelper.GetGUIManager(client);
            if (gui != null)
            {
                gui.SetPanelVisibleInCurrentForm(name, true);
                gui.SetPanelActiveInCurrentForm(name);
            }
            PluginLog.Write("ShowPanelView: " + name + " shown");
        }

        // 面板工厂:每个面板名对应一个 ServerPanelForm 宿主(缓存复用)。
        protected override IServerView CreateServerViewImpl(string name)
        {
            return MakeView(name);
        }

        protected ServerPanelView MakeView(string name)
        {
            if (string.Equals(name, PanelName, StringComparison.OrdinalIgnoreCase))
            {
                if (this.view == null)
                {
                    this.panel = new PluginPanelForm(this.hostSession);
                    this.view = new PluginPanelView(this.panel, PanelName, "LcscAdKit");
                    PluginLog.Write("MakeView: created main view");
                }
                return this.view;
            }
            return null;
        }

        protected override IServerDocument NewDocumentInstance(string kind, string fileName)
        {
            return null; // 本模块不创建文档
        }

        // AD 空闲时:读取 %LOCALAPPDATA%\LcscAdKit\settings.json 的 auto_open_plugin 决定自动开面板。
        protected override void ApplicationIdleImpl()
        {
            base.ApplicationIdleImpl();
            if (this.startupHandled) { return; }
            IGUIManager gui = IClientHelper.GetGUIManager(GlobalVars.Client);
            if (gui == null || gui.GetCurrentFormHandle() == 0) { return; }
            this.startupHandled = true;

            StartupSettings settings = new StartupSettings();
            try
            {
                string path = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "LcscAdKit", "settings.json");
                if (File.Exists(path))
                {
                    settings = JsonHelper.Read<StartupSettings>(File.ReadAllText(path, System.Text.Encoding.UTF8));
                }
            }
            catch (Exception) { /* 设置损坏时按默认处理 */ }

            if (settings.auto_open_plugin)
            {
                PluginLog.Write("ApplicationIdleImpl: auto-open");
                string empty = "";
                ShowPanel(null, ref empty);
            }
            else if (gui.IsPanelVisibleInCurrentForm(PanelName))
            {
                gui.SetPanelVisibleInCurrentForm(PanelName, false);
            }
        }
    }

    // 诊断日志:%LOCALAPPDATA%\LcscAdKit\plugin.log(失败静默)。
    internal static class PluginLog
    {
        public static void Write(string message)
        {
            try
            {
                string dir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LcscAdKit");
                Directory.CreateDirectory(dir);
                File.AppendAllText(
                    Path.Combine(dir, "plugin.log"),
                    DateTime.Now.ToString("HH:mm:ss") + " " + message + Environment.NewLine);
            }
            catch (Exception) { }
        }
    }
}
