// LcscAdKit — 会话契约与 DTO(原创实现)
// 与后端 lcsc_ad_kit 的 JSON 协议对应(字段名保持协议一致)。
using System;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;

namespace LcscAdKit
{
    [DataContract]
    public class SessionInfo
    {
        [DataMember(Name = "port")] public int port;
        [DataMember(Name = "token")] public string token;
        [DataMember(Name = "host_token")] public string host_token;
        [DataMember(Name = "pid")] public int pid;
        [DataMember(Name = "launch_token")] public string launch_token;
    }

    [DataContract]
    public class ActionRequest
    {
        [DataMember(Name = "id")] public string id;
        [DataMember(Name = "kind")] public string kind;        // place | footprint_place
        [DataMember(Name = "schlib")] public string schlib;
        [DataMember(Name = "pcblib")] public string pcblib;
        [DataMember(Name = "merge_schlib")] public string merge_schlib;
        [DataMember(Name = "merge_pcblib")] public string merge_pcblib;
        [DataMember(Name = "part")] public string part;
        [DataMember(Name = "footprint")] public string footprint;
        [DataMember(Name = "files")] public LibraryFile[] files;
        [DataMember(Name = "library_path")] public string library_path;
        [DataMember(Name = "component_name")] public string component_name;
        [DataMember(Name = "pattern_name")] public string pattern_name;
    }

    [DataContract]
    public class LibraryFile
    {
        [DataMember(Name = "path")] public string path;
        [DataMember(Name = "sha256")] public string sha256;
    }

    [DataContract]
    public class Ack
    {
        [DataMember(Name = "id")] public string id;
        [DataMember(Name = "ok")] public bool ok;
        [DataMember(Name = "message")] public string message;
        [DataMember(Name = "state")] public string state;      // done|error|cancelled|waiting|unconfirmed
        [DataMember(Name = "data")] public string data;
    }

    [DataContract]
    public class StartupSettings
    {
        [DataMember(Name = "auto_open_plugin")] public bool auto_open_plugin;
    }

    // 极简 JSON 读写(DataContractJsonSerializer)。
    public static class JsonHelper
    {
        public static T Read<T>(string json)
        {
            DataContractJsonSerializer ser = new DataContractJsonSerializer(typeof(T));
            using (MemoryStream ms = new MemoryStream(Encoding.UTF8.GetBytes(json)))
            {
                return (T)ser.ReadObject(ms);
            }
        }

        public static string Write<T>(T value)
        {
            DataContractJsonSerializer ser = new DataContractJsonSerializer(typeof(T));
            using (MemoryStream ms = new MemoryStream())
            {
                ser.WriteObject(ms, value);
                return Encoding.UTF8.GetString(ms.ToArray());
            }
        }
    }
}
