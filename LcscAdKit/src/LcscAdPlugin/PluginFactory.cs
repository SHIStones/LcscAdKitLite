// LcscAdKit — Altium Designer 插件入口(原创实现)
// 入口约定:CSharpPlugin.PluginFactory.InvokePluginFactory(DXP.IClient)
// 由 AD 扩展加载器反射调用(与 AD C# 扩展约定一致)。
using System;
using DXP;

namespace CSharpPlugin
{
    public class PluginFactory
    {
        public object InvokePluginFactory(IClient client)
        {
            return new LcscAdKit.CatalogModule(client);
        }
    }
}
