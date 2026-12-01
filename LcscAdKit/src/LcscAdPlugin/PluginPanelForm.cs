// LcscAdKit — 面板窗体:内嵌浏览器宿主 + 主题融合
// 浏览器宿主:优先加载 AD 的 WebAppHost 模块(IWebAppHostModule / CEF Chromium),
// 失败时回退 WinForms WebBrowser(带全键盘快捷键过滤与粘贴支持)。
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using DXP;

namespace LcscAdKit
{
    public class PluginPanelForm : ServerPanelForm
    {
        private readonly HostSession hostSession;
        private readonly string sceneName;
        private readonly string pageName;
        private IExternalForm browser;
        private IExternalForm browserHeader;
        private ExternalFormComponent browserHolder;
        private WebBrowser fallbackBrowser;
        private Label errorLabel;
        private bool starting;

        public PluginPanelForm(HostSession hostSession)
        {
            this.hostSession = hostSession;
            this.sceneName = "LcscAdKit";
            this.pageName = "index.html";
            this.Text = "LcscAdKit";
            this.ClientSize = new Size(OpeningWidth(), 700);

            this.errorLabel = new Label
            {
                Dock = DockStyle.Fill,
                AutoSize = false,
                Text = "正在启动 LcscAdKit…",
                Padding = new Padding(20),
                BackColor = this.BackColor,
                ForeColor = this.ForeColor
            };
            this.Controls.Add(this.errorLabel);

            this.Resize += PluginPanelForm_Resize;
            this.VisibleChanged += PluginPanelForm_VisibleChanged;
            this.FormClosing += PluginPanelForm_FormClosing;

            Start();
        }

        public int OpeningWidth() { return 700; }

        private void PluginPanelForm_Resize(object sender, EventArgs e)
        {
            if (this.browser != null)
            {
                this.browser.SetBounds(0, 0, this.ClientSize.Width, this.ClientSize.Height);
            }
        }

        private void PluginPanelForm_VisibleChanged(object sender, EventArgs e)
        {
            if (!this.starting && this.Visible)
            {
                this.starting = true;
                Start();
            }
        }

        private void PluginPanelForm_FormClosing(object sender, FormClosingEventArgs e)
        {
        }

        // 启动:等后端就绪后导航到面板页面(带 token 于 URL hash)。
        public async void Start()
        {
            if (this.browser != null || this.fallbackBrowser != null) { return; }
            try
            {
                SessionInfo session = await this.hostSession.EnsureStarted();
                string url = "http://127.0.0.1:" + session.port + "/" + this.pageName + "#" + session.token;

                if (TryCreateWebAppHost(url))
                {
                    this.errorLabel.Visible = false;
                    await this.hostSession.SetTheme(HostIsDark());
                    return;
                }

                // 回退:WinForms WebBrowser
                CreateFallbackBrowser(url);
                this.errorLabel.Visible = false;
                await this.hostSession.SetTheme(HostIsDark());
            }
            catch (Exception ex)
            {
                ShowError("LcscAdKit 面板启动失败: " + ex.Message);
            }
        }

        public bool HostIsDark()
        {
            try
            {
                IUITheme theme = GlobalVars.UIThemeManager.CurrentUITheme();
                if (theme != null)
                {
                    return theme.GetHRID().ToLowerInvariant().Contains("dark");
                }
            }
            catch { }
            try
            {
                Color bg = SystemColors.Control;
                return (bg.R + bg.G + bg.B) < 380;
            }
            catch { return false; }
        }

        // 尝试用 AD 自带 WebAppHost 创建内嵌 Chromium 浏览器(CEF / IExternalForm)。
        private bool TryCreateWebAppHost(string url)
        {
            try
            {
                IClient client = GlobalVars.Client;
                if (client == null) { return false; }

                // 确保 WebAppHost 模块已启动加载(与 iDesign AD 行为完全一致)
                try { client.StartServer("WebAppHost"); } catch { }

                IServerModule sm = IClientHelper.GetServerModuleByName(client, "WebAppHost");
                IWebAppHostModule host = sm as IWebAppHostModule;
                if (host == null) { return false; }

                host.CreateWebBrowserScene(this.sceneName, out this.browser, out this.browserHeader, url, this.Text, url);
                if (this.browser == null) { return false; }

                this.browserHolder = new ExternalFormComponent(this);
                this.browserHolder.SetExternalForm(this.browser);
                this.browser.SetBounds(0, 0, this.ClientSize.Width, this.ClientSize.Height);

                IHTMLViewExternalForm htmlView = this.browser as IHTMLViewExternalForm;
                if (htmlView != null)
                {
                    htmlView.NavigateTo("document://" + this.sceneName);
                }
                this.browser.Show();
                return true;
            }
            catch (Exception ex)
            {
                return false;
            }
        }

        private void CreateFallbackBrowser(string url)
        {
            WebBrowser wb = new WebBrowser();
            wb.Dock = DockStyle.Fill;
            wb.ScriptErrorsSuppressed = true;
            wb.IsWebBrowserContextMenuEnabled = true;
            wb.WebBrowserShortcutsEnabled = true;
            this.fallbackBrowser = wb;
            this.Controls.Add(wb);
            wb.Navigate(url);
        }

        private void ShowError(string message)
        {
            this.errorLabel.Text = message;
            this.errorLabel.ForeColor = Color.Firebrick;
            this.errorLabel.Visible = true;
        }
    }
}
