using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DeadlockBuildsEditor
{
    internal static class Program
    {
        private const string WindowTitle = "Deadlock 离线配装编辑器";

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // 更新助手 / 哈希探针模式：必须在获取单实例 Mutex 之前处理
            bool applyUpdate = false;
            bool checkHashes = false;
            bool enableDevTools = false;
            string postCleanupDir = null;
            string hashTargetDir = null;
            string hashOutFile = null;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (string.Equals(a, "--apply-update", StringComparison.OrdinalIgnoreCase))
                {
                    applyUpdate = true;
                }
                else if (string.Equals(a, "--check-local-hashes", StringComparison.OrdinalIgnoreCase))
                {
                    checkHashes = true;
                    if (i + 1 < args.Length) hashTargetDir = args[++i];
                    if (i + 1 < args.Length) hashOutFile = args[++i];
                }
                else if (string.Equals(a, "--post-update-cleanup", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    postCleanupDir = args[++i];
                }
                else if (string.Equals(a, "--devtools", StringComparison.OrdinalIgnoreCase))
                {
                    enableDevTools = true;
                }
            }
            if (applyUpdate)
            {
                return Updater.RunApplyUpdate(args);
            }
            if (checkHashes)
            {
                return Updater.DumpLocalHashes(hashTargetDir, hashOutFile);
            }

            string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            string mutexName = "Local\\DeadlockBuildsEditor_" + ComputeShortHash(exeDir.ToLowerInvariant());

            bool createdNew;
            using (var mutex = new Mutex(true, mutexName, out createdNew))
            {
                if (!createdNew)
                {
                    NativeMethods.ActivateExistingWindow(WindowTitle);
                    return 0;
                }

                try
                {
                    if (!string.IsNullOrEmpty(postCleanupDir))
                    {
                        Updater.StartPostUpdateCleanup(postCleanupDir);
                    }
                    var paths = ResolveRuntimePaths(exeDir);
                    using (var form = new EditorWindow(paths, enableDevTools))
                    {
                        Application.Run(form);
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "启动失败：\n\n" + ex.Message,
                        WindowTitle,
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }
            }
            return 0;
        }

        private static RuntimePaths ResolveRuntimePaths(string exeDir)
        {
            // Release portable layout: <exeDir>\runtime\node.exe + <exeDir>\app\server.mjs
            string portableNode = Path.Combine(exeDir, "runtime", "node.exe");
            string portableServer = Path.Combine(exeDir, "app", "server.mjs");
            if (File.Exists(portableNode) && File.Exists(portableServer))
            {
                string appDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "DeadlockBuildsEditor"
                );
                Directory.CreateDirectory(appDataDir);
                string appConfigPath = Path.Combine(appDataDir, "config.json");
                string appBackupDir = Path.Combine(appDataDir, "backups");
                MigrateLegacyPortableData(exeDir, appConfigPath, appBackupDir);

                return new RuntimePaths
                {
                    NodeExe = portableNode,
                    ServerScript = portableServer,
                    WorkingDir = Path.Combine(exeDir, "app"),
                    ConfigPath = appConfigPath,
                    BackupDir = appBackupDir,
                    PortableDir = exeDir,
                    IsPortable = true,
                };
            }

            // Dev fallback: walk upward to locate editor/server.mjs
            string dir = exeDir;
            for (int i = 0; i < 6 && !string.IsNullOrEmpty(dir); i++)
            {
                string devServer = Path.Combine(dir, "editor", "server.mjs");
                if (File.Exists(devServer))
                {
                    string editorDir = Path.Combine(dir, "editor");
                    return new RuntimePaths
                    {
                        NodeExe = "node",
                        ServerScript = devServer,
                        WorkingDir = editorDir,
                        ConfigPath = Path.Combine(editorDir, "config.json"),
                        BackupDir = Path.Combine(editorDir, "backups"),
                        PortableDir = dir,
                        IsPortable = false,
                    };
                }
                var parent = Directory.GetParent(dir);
                dir = parent != null ? parent.FullName : null;
            }

            throw new FileNotFoundException(
                "未找到编辑器后端文件。\n"
                + "便携版请确保完整解压压缩包（保留 runtime\\ 与 app\\ 目录）；\n"
                + "源码开发请从仓库根目录运行。"
            );
        }

        private static void MigrateLegacyPortableData(string exeDir, string targetConfigPath, string targetBackupDir)
        {
            try
            {
                if (!File.Exists(targetConfigPath))
                {
                    string legacyConfig = Path.Combine(exeDir, "config.json");
                    if (File.Exists(legacyConfig))
                    {
                        File.Copy(legacyConfig, targetConfigPath, false);
                    }
                }
            }
            catch
            {
                // Ignore legacy config migration failures
            }

            try
            {
                string legacyBackups = Path.Combine(exeDir, "backups");
                if (Directory.Exists(legacyBackups))
                {
                    string[] legacyFiles = Directory.GetFiles(legacyBackups, "*.kv3");
                    if (legacyFiles.Length > 0)
                    {
                        Directory.CreateDirectory(targetBackupDir);
                        foreach (string src in legacyFiles)
                        {
                            try
                            {
                                string dst = Path.Combine(targetBackupDir, Path.GetFileName(src));
                                if (!File.Exists(dst))
                                {
                                    File.Copy(src, dst, false);
                                }
                            }
                            catch
                            {
                                // Ignore single file copy failures
                            }
                        }
                    }
                }
            }
            catch
            {
                // Ignore legacy backup migration failures
            }
        }

        private static string ComputeShortHash(string text)
        {
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(text));
                var sb = new StringBuilder(16);
                for (int i = 0; i < 8; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }
    }

    internal sealed class RuntimePaths
    {
        public string NodeExe { get; set; }
        public string ServerScript { get; set; }
        public string WorkingDir { get; set; }
        public string ConfigPath { get; set; }
        public string BackupDir { get; set; }
        public string PortableDir { get; set; }
        public bool IsPortable { get; set; }
    }

    internal sealed class WindowStateStore
    {
        public int X { get; set; }
        public int Y { get; set; }
        public int Width { get; set; } = 1440;
        public int Height { get; set; } = 900;
        public bool Maximized { get; set; }
        public bool HasPos { get; set; }

        private static string StateFilePath()
        {
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(localApp, "DeadlockBuildsEditor", "window.json");
        }

        public static WindowStateStore Load()
        {
            try
            {
                string file = StateFilePath();
                if (!File.Exists(file)) return new WindowStateStore();
                string json = File.ReadAllText(file, Encoding.UTF8);
                var st = new WindowStateStore();
                st.X = ReadInt(json, "x", 0, out bool hasX);
                st.Y = ReadInt(json, "y", 0, out bool hasY);
                st.Width = Math.Max(900, ReadInt(json, "width", 1440, out _));
                st.Height = Math.Max(600, ReadInt(json, "height", 900, out _));
                st.Maximized = Regex.IsMatch(json, "\"maximized\"\\s*:\\s*true", RegexOptions.IgnoreCase);
                st.HasPos = hasX && hasY;
                return st;
            }
            catch
            {
                return new WindowStateStore();
            }
        }

        public void Save()
        {
            try
            {
                string file = StateFilePath();
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                string json = "{\n"
                    + $"  \"x\": {X},\n"
                    + $"  \"y\": {Y},\n"
                    + $"  \"width\": {Width},\n"
                    + $"  \"height\": {Height},\n"
                    + $"  \"maximized\": {(Maximized ? "true" : "false")}\n"
                    + "}\n";
                File.WriteAllText(file, json, Encoding.UTF8);
            }
            catch
            {
                // Ignore window state save failures
            }
        }

        private static int ReadInt(string json, string key, int fallback, out bool found)
        {
            var m = Regex.Match(json, $"\"{key}\"\\s*:\\s*(-?\\d+)");
            if (m.Success && int.TryParse(m.Groups[1].Value, out int v))
            {
                found = true;
                return v;
            }
            found = false;
            return fallback;
        }
    }

    internal sealed class EditorWindow : Form
    {
        private readonly RuntimePaths _paths;
        private readonly bool _enableDevTools;
        private readonly WebView2 _webView;
        private readonly JobObjectGuard _job;
        private readonly UpdaterService _updater;
        private readonly StringBuilder _stderrBuf = new StringBuilder();
        private readonly object _stderrLock = new object();
        private Process _nodeProc;
        private string _serverUrl;
        private bool _isFullScreen;
        private FormWindowState _savedWindowState = FormWindowState.Normal;
        private Rectangle _savedBounds;

        public EditorWindow(RuntimePaths paths, bool enableDevTools)
        {
            _paths = paths;
            _enableDevTools = enableDevTools;
            _job = new JobObjectGuard();
            _updater = new UpdaterService(paths, PostJsonToWeb);

            Text = "Deadlock 离线配装编辑器";
            BackColor = Color.FromArgb(18, 20, 24);
            MinimumSize = new Size(960, 640);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            var ws = WindowStateStore.Load();
            Size = new Size(ws.Width, ws.Height);
            if (ws.HasPos && IsVisibleOnAnyScreen(new Rectangle(ws.X, ws.Y, ws.Width, ws.Height)))
            {
                StartPosition = FormStartPosition.Manual;
                Location = new Point(ws.X, ws.Y);
            }
            else
            {
                StartPosition = FormStartPosition.CenterScreen;
            }
            if (ws.Maximized) WindowState = FormWindowState.Maximized;

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(18, 20, 24),
            };
            _webView.KeyDown += OnWebViewKeyDown;
            Controls.Add(_webView);

            HandleCreated += (s, e) => NativeMethods.EnableDarkTitleBar(Handle);
            Load += async (s, e) => await InitializeAsync();
            FormClosing += OnFormClosing;
        }

        private void ToggleFullScreen()
        {
            if (_isFullScreen) ExitFullScreen();
            else EnterFullScreen();
        }

        private void EnterFullScreen()
        {
            if (_isFullScreen) return;
            var screen = Screen.FromControl(this);
            _savedWindowState = WindowState;
            _savedBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;

            SuspendLayout();
            _isFullScreen = true;
            if (WindowState == FormWindowState.Maximized)
            {
                WindowState = FormWindowState.Normal;
            }
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
            ResumeLayout(true);

            SyncFullScreenStateToWeb();
        }

        private void ExitFullScreen()
        {
            if (!_isFullScreen) return;
            SuspendLayout();
            _isFullScreen = false;
            FormBorderStyle = FormBorderStyle.Sizable;
            WindowState = FormWindowState.Normal;
            if (_savedBounds.Width >= MinimumSize.Width && _savedBounds.Height >= MinimumSize.Height)
            {
                Bounds = _savedBounds;
            }
            if (_savedWindowState == FormWindowState.Maximized)
            {
                WindowState = FormWindowState.Maximized;
            }
            NativeMethods.EnableDarkTitleBar(Handle);
            ResumeLayout(true);

            SyncFullScreenStateToWeb();
        }

        private void SyncFullScreenStateToWeb()
        {
            try
            {
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    string flag = _isFullScreen ? "true" : "false";
                    _webView.CoreWebView2.ExecuteScriptAsync("window.__dbeFullScreen = " + flag + ";");
                }
            }
            catch { }
        }

        private void OnWebViewKeyDown(object sender, KeyEventArgs e)
        {
            bool isF11 = e.KeyCode == Keys.F11 && !e.Control && !e.Alt && !e.Shift;
            bool isAltEnter = e.KeyCode == Keys.Return && e.Alt && !e.Control && !e.Shift;
            if (isF11 || isAltEnter)
            {
                e.Handled = true;
                e.SuppressKeyPress = true;
                ToggleFullScreen();
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.F11 || keyData == (Keys.Alt | Keys.Return))
            {
                ToggleFullScreen();
                return true;
            }
            if (keyData == Keys.Escape && _isFullScreen && (_webView == null || !_webView.ContainsFocus))
            {
                ExitFullScreen();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void PostJsonToWeb(string json)
        {
            if (string.IsNullOrEmpty(json)) return;
            try
            {
                if (IsDisposed || !IsHandleCreated) return;
                BeginInvoke(new Action(() =>
                {
                    try
                    {
                        if (_webView != null && _webView.CoreWebView2 != null)
                        {
                            _webView.CoreWebView2.PostWebMessageAsJson(json);
                        }
                    }
                    catch { }
                }));
            }
            catch { }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                string raw = e.WebMessageAsJson ?? "";
                if (string.IsNullOrWhiteSpace(raw)) return;
                var ser = new System.Web.Script.Serialization.JavaScriptSerializer();
                var msg = ser.Deserialize<System.Collections.Generic.Dictionary<string, object>>(raw);
                string type = Updater.GetString(msg, "type") ?? "";

                if (string.Equals(type, "exitFullscreen", StringComparison.OrdinalIgnoreCase))
                {
                    BeginInvoke(new Action(ExitFullScreen));
                }
                else if (string.Equals(type, "toggleFullscreen", StringComparison.OrdinalIgnoreCase))
                {
                    BeginInvoke(new Action(ToggleFullScreen));
                }
                else if (string.Equals(type, "updater:getState", StringComparison.OrdinalIgnoreCase))
                {
                    _updater?.EmitState();
                }
                else if (string.Equals(type, "updater:check", StringComparison.OrdinalIgnoreCase))
                {
                    bool manual = msg != null && msg.ContainsKey("manual") && Convert.ToBoolean(msg["manual"]);
                    _updater?.TriggerCheck(manual);
                }
                else if (string.Equals(type, "updater:download", StringComparison.OrdinalIgnoreCase))
                {
                    _updater?.StartDownload();
                }
                else if (string.Equals(type, "updater:cancel", StringComparison.OrdinalIgnoreCase))
                {
                    _updater?.CancelDownload();
                }
                else if (string.Equals(type, "updater:install", StringComparison.OrdinalIgnoreCase))
                {
                    BeginInvoke(new Action(() =>
                    {
                        string err = null;
                        if (_updater != null && _updater.TryLaunchInstall(out err))
                        {
                            Close();
                        }
                        else
                        {
                            MessageBox.Show(
                                string.IsNullOrEmpty(err) ? "启动更新助手失败。" : err,
                                Updater.UpdateMessageTitle,
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Warning
                            );
                        }
                    }));
                }
                else if (string.Equals(type, "updater:openUrl", StringComparison.OrdinalIgnoreCase))
                {
                    string url = Updater.GetString(msg, "url");
                    if (Updater.IsAllowedRepoUrl(url)) OpenExternalUrl(url);
                }
            }
            catch { }
        }

        private static bool IsVisibleOnAnyScreen(Rectangle rect)
        {
            foreach (var scr in Screen.AllScreens)
            {
                var inter = Rectangle.Intersect(scr.WorkingArea, rect);
                if (inter.Width >= 120 && inter.Height >= 80) return true;
            }
            return false;
        }

        private async System.Threading.Tasks.Task InitializeAsync()
        {
            try
            {
                _serverUrl = StartBackendServer();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "启动本地编辑服务失败：\n\n" + ex.Message,
                    Text,
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
                return;
            }

            try
            {
                string userDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "DeadlockBuildsEditor",
                    "WebView2"
                );
                Directory.CreateDirectory(userDataDir);

                var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
                await _webView.EnsureCoreWebView2Async(env);

                var settings = _webView.CoreWebView2.Settings;
                settings.IsStatusBarEnabled = false;
                settings.AreDefaultContextMenusEnabled = true;
                settings.AreDevToolsEnabled = _enableDevTools;
                settings.IsZoomControlEnabled = false;

                _webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;
                _webView.CoreWebView2.NavigationStarting += OnNavigationStarting;
                _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
                _webView.CoreWebView2.NavigationCompleted += (s, e) =>
                {
                    SyncFullScreenStateToWeb();
                    _updater?.EmitState();
                };

                _webView.CoreWebView2.Navigate(_serverUrl);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                var dr = MessageBox.Show(
                    "未检测到 Microsoft Edge WebView2 运行时。\n\n"
                    + "Windows 10/11 通常已内置该组件。是否打开微软官方下载页面进行安装？",
                    Text,
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning
                );
                if (dr == DialogResult.Yes)
                {
                    OpenExternalUrl("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
                }
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "初始化 WebView2 界面失败：\n\n" + ex.Message,
                    Text,
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
            }
        }

        private string StartBackendServer()
        {
            string args = string.Format(
                "\"{0}\" --port 0 --config \"{1}\" --backup-dir \"{2}\"",
                _paths.ServerScript,
                _paths.ConfigPath,
                _paths.BackupDir
            );

            var psi = new ProcessStartInfo
            {
                FileName = _paths.NodeExe,
                Arguments = args,
                WorkingDirectory = _paths.WorkingDir,
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };

            _nodeProc = new Process { StartInfo = psi, EnableRaisingEvents = true };
            var readyEvent = new ManualResetEventSlim(false);
            string foundUrl = null;

            _nodeProc.OutputDataReceived += (sender, e) =>
            {
                if (string.IsNullOrEmpty(e.Data)) return;
                if (e.Data.StartsWith("DBE_READY_URL=", StringComparison.Ordinal))
                {
                    foundUrl = e.Data.Substring("DBE_READY_URL=".Length).Trim();
                    readyEvent.Set();
                }
            };
            _nodeProc.ErrorDataReceived += (sender, e) =>
            {
                if (string.IsNullOrEmpty(e.Data)) return;
                lock (_stderrLock)
                {
                    if (_stderrBuf.Length < 4096) _stderrBuf.AppendLine(e.Data);
                }
            };

            _nodeProc.Start();
            _job.Assign(_nodeProc);
            _nodeProc.BeginOutputReadLine();
            _nodeProc.BeginErrorReadLine();

            if (!readyEvent.Wait(TimeSpan.FromSeconds(15)) || string.IsNullOrEmpty(foundUrl))
            {
                string err;
                lock (_stderrLock) { err = _stderrBuf.ToString().Trim(); }
                StopBackendServer();
                throw new InvalidOperationException(
                    "等待本地服务就绪超时（15 秒）。"
                    + (string.IsNullOrEmpty(err) ? "" : "\n\n后端输出：\n" + err)
                );
            }

            return foundUrl;
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (!string.IsNullOrEmpty(e.Uri)) OpenExternalUrl(e.Uri);
        }

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (string.IsNullOrEmpty(e.Uri)) return;
            if (e.Uri.StartsWith("http://127.0.0.1:", StringComparison.OrdinalIgnoreCase)
                || e.Uri.StartsWith("http://localhost:", StringComparison.OrdinalIgnoreCase)
                || e.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase)
                || e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            e.Cancel = true;
            OpenExternalUrl(e.Uri);
        }

        private static void OpenExternalUrl(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            try
            {
                Rectangle bounds;
                bool maximized;
                if (_isFullScreen)
                {
                    bounds = _savedBounds.Width >= MinimumSize.Width && _savedBounds.Height >= MinimumSize.Height
                        ? _savedBounds
                        : RestoreBounds;
                    maximized = _savedWindowState == FormWindowState.Maximized;
                }
                else
                {
                    bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                    maximized = WindowState == FormWindowState.Maximized;
                }
                var st = new WindowStateStore
                {
                    X = bounds.X,
                    Y = bounds.Y,
                    Width = bounds.Width,
                    Height = bounds.Height,
                    Maximized = maximized,
                    HasPos = true,
                };
                st.Save();
            }
            catch { }

            _updater?.Dispose();
            StopBackendServer();
            _job.Dispose();
        }

        private void StopBackendServer()
        {
            try
            {
                if (_nodeProc != null && !_nodeProc.HasExited)
                {
                    _nodeProc.Kill();
                    _nodeProc.WaitForExit(2000);
                }
            }
            catch { }
            finally
            {
                if (_nodeProc != null)
                {
                    _nodeProc.Dispose();
                    _nodeProc = null;
                }
            }
        }
    }

    internal sealed class JobObjectGuard : IDisposable
    {
        private IntPtr _handle;

        public JobObjectGuard()
        {
            _handle = CreateJobObject(IntPtr.Zero, null);
            if (_handle == IntPtr.Zero) return;
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(_handle, JobObjectInfoType.ExtendedLimitInformation, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        public void Assign(Process proc)
        {
            if (_handle != IntPtr.Zero && proc != null)
            {
                AssignProcessToJobObject(_handle, proc.Handle);
            }
        }

        public void Dispose()
        {
            if (_handle != IntPtr.Zero)
            {
                CloseHandle(_handle);
                _handle = IntPtr.Zero;
            }
        }

        private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

        private enum JobObjectInfoType
        {
            ExtendedLimitInformation = 9,
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll")]
        private static extern bool SetInformationJobObject(IntPtr hJob, JobObjectInfoType infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr hObject);
    }

    internal static class NativeMethods
    {
        private const int SW_RESTORE = 9;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1 = 19;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;

        public static void EnableDarkTitleBar(IntPtr hwnd)
        {
            try
            {
                int val = 1;
                if (DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref val, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1, ref val, sizeof(int));
                }
            }
            catch { }
        }

        public static void ActivateExistingWindow(string title)
        {
            IntPtr hwnd = FindWindow(null, title);
            if (hwnd != IntPtr.Zero)
            {
                ShowWindow(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
            }
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);
    }
}
