using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace WanzhiTalkStudioInstaller
{
    internal static class Program
    {
        private const string ProductName = "万智口播工坊";
        private const string Version = "1.19";
        private const int FooterSize = 64;
        private static readonly byte[] FooterMagic = Encoding.ASCII.GetBytes("WZTS_PAYLOAD_V1\0");

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                var options = Options.Parse(args);
                ValidatePayload();
                if (options.Silent)
                {
                    Install(options, null);
                    if (!options.NoLaunch) Launch(options.InstallDir);
                    return 0;
                }
                Application.Run(new InstallForm(options));
                return 0;
            }
            catch (Exception error)
            {
                if (!HasFlag(args, "--silent"))
                    MessageBox.Show(error.Message, ProductName + " 安装程序", MessageBoxButtons.OK, MessageBoxIcon.Error);
                else
                    Console.Error.WriteLine(error.Message);
                return 1;
            }
        }

        private static bool HasFlag(string[] args, string flag)
        {
            foreach (var arg in args) if (string.Equals(arg, flag, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        private static string DefaultInstallDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "WanzhiTalkStudio", Version);
        }

        private static void ValidatePayload()
        {
            using (var stream = OpenPayload())
            {
                var actual = Sha256(stream);
                stream.Position = 0;
                byte[] header = new byte[FooterSize];
                using (var file = File.OpenRead(Assembly.GetExecutingAssembly().Location))
                {
                    file.Position = file.Length - FooterSize;
                    ReadExactly(file, header, FooterSize);
                }
                var expected = new byte[32];
                Buffer.BlockCopy(header, 16, expected, 0, 32);
                if (!FixedEquals(actual, expected)) throw new InvalidDataException("安装包校验失败，文件可能已被修改或未下载完整。");
            }
        }

        private static byte[] Sha256(Stream stream)
        {
            using (var sha = SHA256.Create()) return sha.ComputeHash(stream);
        }

        private static bool FixedEquals(byte[] left, byte[] right)
        {
            if (left == null || right == null || left.Length != right.Length) return false;
            int diff = 0;
            for (int i = 0; i < left.Length; i++) diff |= left[i] ^ right[i];
            return diff == 0;
        }

        private static Stream OpenPayload()
        {
            var file = File.OpenRead(Assembly.GetExecutingAssembly().Location);
            if (file.Length < FooterSize + 22) throw new InvalidDataException("安装包不完整。");
            byte[] footer = new byte[FooterSize];
            file.Position = file.Length - FooterSize;
            ReadExactly(file, footer, FooterSize);
            var magic = new byte[FooterMagic.Length];
            Buffer.BlockCopy(footer, FooterSize - magic.Length, magic, 0, magic.Length);
            if (!FixedEquals(magic, FooterMagic)) throw new InvalidDataException("安装包格式无效。");
            long offset = BitConverter.ToInt64(footer, 0);
            long size = BitConverter.ToInt64(footer, 8);
            if (offset < 0 || size < 22 || offset + size != file.Length - FooterSize)
                throw new InvalidDataException("安装包负载范围无效。");
            file.Position = 0;
            return new SubStream(file, offset, size);
        }

        private static void ReadExactly(Stream input, byte[] buffer, int count)
        {
            int done = 0;
            while (done < count)
            {
                int read = input.Read(buffer, done, count - done);
                if (read <= 0) throw new EndOfStreamException();
                done += read;
            }
        }

        internal static void Install(Options options, Action<int> progress)
        {
            var target = Path.GetFullPath(options.InstallDir);
            if (File.Exists(target) || Directory.Exists(target))
                throw new IOException("目标目录已存在。为保留已有程序，请选择一个新目录，或先卸载同版本。");
            var parent = Path.GetDirectoryName(target);
            if (String.IsNullOrWhiteSpace(parent)) throw new IOException("安装目录无效。");
            Directory.CreateDirectory(parent);
            var staging = Path.Combine(parent, ".wzts-install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            try
            {
                using (var payload = OpenPayload())
                using (var archive = new ZipArchive(payload, ZipArchiveMode.Read, false))
                {
                    long total = 0;
                    foreach (var entry in archive.Entries) total += entry.Length;
                    long done = 0;
                    var root = Path.GetFullPath(staging) + Path.DirectorySeparatorChar;
                    foreach (var entry in archive.Entries)
                    {
                        var relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        if (String.IsNullOrEmpty(relative)) continue;
                        var destination = Path.GetFullPath(Path.Combine(staging, relative));
                        if (!destination.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("安装包包含不安全路径。");
                        if (String.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destination);
                            continue;
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(destination));
                        using (var input = entry.Open())
                        using (var output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        {
                            byte[] buffer = new byte[1024 * 1024];
                            int read;
                            while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                            {
                                output.Write(buffer, 0, read);
                                done += read;
                                if (progress != null && total > 0) progress((int)Math.Min(100, done * 100L / total));
                            }
                        }
                    }
                }
                if (!File.Exists(Path.Combine(staging, ProductName + ".exe")))
                    throw new InvalidDataException("安装包缺少主程序。");
                var info = "{\r\n  \"version\": \"" + Version + "\",\r\n  \"installedAtUtc\": \"" +
                           DateTime.UtcNow.ToString("o") + "\",\r\n  \"installerPayloadSha256\": \"" +
                           BitConverter.ToString(Sha256FromFooter()).Replace("-", "").ToLowerInvariant() + "\"\r\n}\r\n";
                File.WriteAllText(Path.Combine(staging, "installer-info.json"), info, new UTF8Encoding(false));
                Directory.Move(staging, target);
            }
            catch
            {
                try { if (Directory.Exists(staging)) Directory.Delete(staging, true); } catch { }
                throw;
            }
            if (!options.NoShortcuts) CreateShortcuts(target, options);
            WriteUninstallRegistration(target);
            if (progress != null) progress(100);
        }

        private static byte[] Sha256FromFooter()
        {
            byte[] footer = new byte[FooterSize];
            using (var file = File.OpenRead(Assembly.GetExecutingAssembly().Location))
            {
                file.Position = file.Length - FooterSize;
                ReadExactly(file, footer, FooterSize);
            }
            var hash = new byte[32];
            Buffer.BlockCopy(footer, 16, hash, 0, 32);
            return hash;
        }

        private static void CreateShortcuts(string target, Options options)
        {
            var main = Path.Combine(target, ProductName + ".exe");
            Directory.CreateDirectory(options.DesktopDir);
            foreach (var old in Directory.GetFiles(options.DesktopDir, "*.lnk"))
            {
                var name = Path.GetFileNameWithoutExtension(old);
                if (name.StartsWith(ProductName, StringComparison.OrdinalIgnoreCase))
                    try { File.Delete(old); } catch { }
            }
            CreateShortcut(options.DesktopDir, ProductName + " V" + Version + ".lnk", main, target);
            var startDir = options.StartMenuDir;
            if (String.IsNullOrWhiteSpace(startDir))
                startDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "WanzhiTalkStudio");
            Directory.CreateDirectory(startDir);
            foreach (var old in Directory.GetFiles(startDir, "*.lnk"))
            {
                var name = Path.GetFileName(old);
                if (name.StartsWith(ProductName + " V", StringComparison.OrdinalIgnoreCase))
                    try { File.Delete(old); } catch { }
            }
            CreateShortcut(startDir, ProductName + ".lnk", main, target);
        }

        private static void CreateShortcut(string directory, string fileName, string target, string workingDirectory)
        {
            Directory.CreateDirectory(directory);
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new InvalidOperationException("系统快捷方式组件不可用。");
            object shell = Activator.CreateInstance(shellType);
            try
            {
                object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell,
                    new object[] { Path.Combine(directory, fileName) });
                var type = shortcut.GetType();
                type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { target });
                type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDirectory });
                type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { target + ",0" });
                type.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { ProductName + " " + Version });
                type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
            finally
            {
                if (shell != null && System.Runtime.InteropServices.Marshal.IsComObject(shell))
                    System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
            }
        }

        private static void WriteUninstallRegistration(string installDir)
        {
            var keyName = "WanzhiTalkStudio_" + Version.Replace(".", "_");
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + keyName))
            {
                key.SetValue("DisplayName", ProductName + " " + Version);
                key.SetValue("DisplayVersion", Version);
                key.SetValue("Publisher", ProductName);
                key.SetValue("InstallLocation", installDir);
                key.SetValue("DisplayIcon", Path.Combine(installDir, ProductName + ".exe"));
                var uninstall = Path.Combine(installDir, "Uninstall.exe");
                key.SetValue("UninstallString", "\"" + uninstall + "\"");
                key.SetValue("QuietUninstallString", "\"" + uninstall + "\" --silent");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        private static void Launch(string installDir)
        {
            var main = Path.Combine(installDir, ProductName + ".exe");
            if (File.Exists(main)) Process.Start(new ProcessStartInfo(main) { WorkingDirectory = installDir, UseShellExecute = true });
        }

        internal sealed class Options
        {
            public bool Silent;
            public bool NoShortcuts;
            public bool NoLaunch;
            public string InstallDir = DefaultInstallDir();
            public string DesktopDir;
            public string StartMenuDir;

            public static Options Parse(string[] args)
            {
                var value = new Options();
                value.DesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                for (int i = 0; i < args.Length; i++)
                {
                    switch (args[i].ToLowerInvariant())
                    {
                        case "--silent": value.Silent = true; break;
                        case "--no-shortcuts": value.NoShortcuts = true; break;
                        case "--no-launch": value.NoLaunch = true; break;
                        case "--install-dir": value.InstallDir = Need(args, ref i, "--install-dir"); break;
                        case "--desktop-dir": value.DesktopDir = Need(args, ref i, "--desktop-dir"); break;
                        case "--start-menu-dir": value.StartMenuDir = Need(args, ref i, "--start-menu-dir"); break;
                        default: throw new ArgumentException("不支持的安装参数：" + args[i]);
                    }
                }
                return value;
            }

            private static string Need(string[] args, ref int i, string name)
            {
                if (++i >= args.Length || String.IsNullOrWhiteSpace(args[i])) throw new ArgumentException(name + " 缺少参数值。");
                return args[i];
            }
        }
    }

    internal sealed class InstallForm : Form
    {
        private readonly Program.Options options;
        private readonly TextBox path = new TextBox();
        private readonly ProgressBar bar = new ProgressBar();
        private readonly Label status = new Label();
        private readonly Button install = new Button();
        private readonly Button browse = new Button();
        private readonly Button cancel = new Button();
        private bool working;

        public InstallForm(Program.Options options)
        {
            this.options = options;
            Text = "万智口播工坊 V1.19 安装";
            Width = 620;
            Height = 350;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            Font = new Font("Microsoft YaHei UI", 9.5f);
            BackColor = Color.FromArgb(246, 248, 248);

            var title = new Label
            {
                Text = "万智口播工坊 V1.19",
                Font = new Font(Font, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(28, 24)
            };
            var description = new Label
            {
                Text = "安装到当前用户目录，创建桌面与开始菜单入口。\r\n不会携带账号、密钥、用户素材或历史项目；卸载也不会删除用户数据。",
                AutoSize = true,
                Location = new Point(30, 60)
            };
            var label = new Label { Text = "安装目录", AutoSize = true, Location = new Point(30, 126) };
            path.Location = new Point(30, 150);
            path.Width = 450;
            path.Text = options.InstallDir;
            browse.Text = "浏览…";
            browse.Location = new Point(490, 148);
            browse.Width = 82;
            browse.Click += (sender, args) => Browse();
            bar.Location = new Point(30, 198);
            bar.Width = 542;
            bar.Height = 22;
            status.Text = "请核对安装目录。";
            status.Location = new Point(30, 228);
            status.AutoSize = true;
            install.Text = "安装";
            install.Location = new Point(390, 270);
            install.Width = 86;
            install.Click += async (sender, args) => await StartInstall();
            cancel.Text = "取消";
            cancel.Location = new Point(488, 270);
            cancel.Width = 84;
            cancel.Click += (sender, args) => Close();
            Controls.AddRange(new Control[] { title, description, label, path, browse, bar, status, install, cancel });
            FormClosing += (sender, args) => { if (working) args.Cancel = true; };
        }

        private void Browse()
        {
            using (var dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择新的安装目录";
                dialog.SelectedPath = Path.GetDirectoryName(path.Text);
                if (dialog.ShowDialog(this) == DialogResult.OK) path.Text = dialog.SelectedPath;
            }
        }

        private async Task StartInstall()
        {
            if (working) return;
            options.InstallDir = path.Text.Trim();
            if (String.IsNullOrWhiteSpace(options.InstallDir))
            {
                MessageBox.Show(this, "请填写安装目录。", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            working = true;
            install.Enabled = browse.Enabled = path.Enabled = cancel.Enabled = false;
            status.Text = "正在校验并安装…";
            try
            {
                await Task.Run(() => Program.Install(options, value =>
                {
                    BeginInvoke(new Action(() => bar.Value = Math.Max(0, Math.Min(100, value))));
                }));
                working = false;
                var launch = MessageBox.Show(this, "安装完成。是否现在启动？", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes;
                if (launch) Process.Start(new ProcessStartInfo(Path.Combine(options.InstallDir, "万智口播工坊.exe"))
                {
                    WorkingDirectory = options.InstallDir, UseShellExecute = true
                });
                Close();
            }
            catch (Exception error)
            {
                working = false;
                install.Enabled = browse.Enabled = path.Enabled = cancel.Enabled = true;
                status.Text = "安装未完成。";
                MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    internal sealed class SubStream : Stream
    {
        private readonly Stream inner;
        private readonly long start;
        private readonly long length;
        private long position;

        public SubStream(Stream inner, long start, long length)
        {
            this.inner = inner;
            this.start = start;
            this.length = length;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } }
        public override long Position { get { return position; } set { Seek(value, SeekOrigin.Begin); } }

        public override int Read(byte[] buffer, int offset, int count)
        {
            long remaining = length - position;
            if (remaining <= 0) return 0;
            inner.Position = start + position;
            int read = inner.Read(buffer, offset, (int)Math.Min(count, remaining));
            position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long value = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? position + offset : length + offset;
            if (value < 0 || value > length) throw new IOException("offset");
            position = value;
            return position;
        }

        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }

        protected override void Dispose(bool disposing)
        {
            if (disposing) inner.Dispose();
            base.Dispose(disposing);
        }
    }
}
