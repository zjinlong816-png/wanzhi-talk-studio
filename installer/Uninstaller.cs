using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

namespace WanzhiTalkStudioUninstaller
{
    internal static class Program
    {
        private const string ProductName = "万智口播工坊";
        private const string Version = "1.19";

        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = false, noDelete = false;
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "WanzhiTalkStudio");
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--silent") silent = true;
                else if (args[i] == "--no-delete") noDelete = true;
                else if (args[i] == "--desktop-dir" && ++i < args.Length) desktop = args[i];
                else if (args[i] == "--start-menu-dir" && ++i < args.Length) startMenu = args[i];
            }
            try
            {
                string dir = Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
                if (!File.Exists(Path.Combine(dir, ProductName + ".exe")) ||
                    !File.Exists(Path.Combine(dir, "installer-info.json")))
                    throw new InvalidOperationException("当前目录不是有效的万智口播工坊安装目录，未删除任何文件。");
                if (!silent)
                {
                    var answer = MessageBox.Show(
                        "将卸载万智口播工坊 V1.19，并保留所有项目、素材、历史记录、模型和密钥配置。\r\n\r\n继续卸载吗？",
                        ProductName + " 卸载", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                    if (answer != DialogResult.Yes) return 0;
                }
                DeleteShortcut(Path.Combine(desktop, ProductName + " V" + Version + ".lnk"));
                try
                {
                    if (Directory.Exists(startMenu))
                    {
                        foreach (var link in Directory.GetFiles(startMenu, "*.lnk"))
                            DeleteShortcut(link);
                        if (Directory.GetFileSystemEntries(startMenu).Length == 0) Directory.Delete(startMenu);
                    }
                }
                catch { }
                try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\WanzhiTalkStudio_" + Version.Replace(".", "_"), false); }
                catch { }
                if (noDelete) return 0;
                var command = "timeout /t 2 /nobreak >nul & rmdir /s /q \"" + dir + "\"";
                Process.Start(new ProcessStartInfo("cmd.exe", "/c " + command)
                {
                    CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden
                });
                if (!silent) MessageBox.Show("已移除入口，用户数据保持不动。", ProductName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 0;
            }
            catch (Exception error)
            {
                if (!silent) MessageBox.Show(error.Message, ProductName + " 卸载", MessageBoxButtons.OK, MessageBoxIcon.Error);
                else Console.Error.WriteLine(error.Message);
                return 1;
            }
        }

        private static void DeleteShortcut(string file)
        {
            if (File.Exists(file)) File.Delete(file);
        }
    }
}
