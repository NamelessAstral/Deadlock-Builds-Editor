using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace DeadlockBuildsEditor
{
    internal static class Updater
    {
        public const string RepoSlug = "NamelessAstral/Deadlock-Builds-Editor";
        public const string LatestReleaseApiUrl = "https://api.github.com/repos/" + RepoSlug + "/releases/latest";
        public const string ReleasesBaseUrl = "https://github.com/" + RepoSlug;
        public const string AllowedDownloadPrefix = "https://github.com/" + RepoSlug + "/releases/download/";
        public const string UpdateMessageTitle = "Deadlock 离线配装编辑器 - 自动更新";

        public static void EnsureTls12()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            }
            catch { }
        }

        public static string NormalizeVersion(string v)
        {
            if (string.IsNullOrWhiteSpace(v)) return "0.0.0";
            string s = v.Trim();
            if (s.StartsWith("v", StringComparison.OrdinalIgnoreCase)) s = s.Substring(1);
            int dash = s.IndexOf('-');
            if (dash >= 0) s = s.Substring(0, dash);
            int plus = s.IndexOf('+');
            if (plus >= 0) s = s.Substring(0, plus);
            return s.Trim();
        }

        public static int CompareSemver(string a, string b)
        {
            int[] pa = ParseSemverParts(a);
            int[] pb = ParseSemverParts(b);
            for (int i = 0; i < 3; i++)
            {
                if (pa[i] != pb[i]) return pa[i] < pb[i] ? -1 : 1;
            }
            return 0;
        }

        private static int[] ParseSemverParts(string v)
        {
            string norm = NormalizeVersion(v);
            string[] split = norm.Split('.');
            int[] parts = new int[3];
            for (int i = 0; i < 3 && i < split.Length; i++)
            {
                int n;
                if (int.TryParse(split[i], out n) && n >= 0) parts[i] = n;
            }
            return parts;
        }

        public static bool IsAllowedRepoUrl(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return false;
            return url.StartsWith(ReleasesBaseUrl, StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsAllowedDownloadUrl(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return false;
            return url.StartsWith(AllowedDownloadPrefix, StringComparison.OrdinalIgnoreCase);
        }

        public static string ToHexLower(byte[] bytes)
        {
            if (bytes == null) return "";
            var sb = new StringBuilder(bytes.Length * 2);
            for (int i = 0; i < bytes.Length; i++) sb.Append(bytes[i].ToString("x2"));
            return sb.ToString();
        }

        public static string ComputeFileSha256(string filePath)
        {
            using (var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var sha = SHA256.Create())
            {
                return ToHexLower(sha.ComputeHash(fs));
            }
        }

        // 与 scripts/build-release.mjs computeAssetsContentHash 严格一致：
        // 小写 POSIX 相对路径按 Ordinal 排序，拼接 "${rel}:${sha256}\n" 后计算 UTF-8 SHA256
        public static string ComputeAssetsContentHash(string assetsDir, out int fileCount)
        {
            fileCount = 0;
            if (string.IsNullOrEmpty(assetsDir) || !Directory.Exists(assetsDir)) return "";
            string baseFull = Path.GetFullPath(assetsDir)
                .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                + Path.DirectorySeparatorChar;
            string[] allFiles = Directory.GetFiles(assetsDir, "*", SearchOption.AllDirectories);
            var entries = new List<KeyValuePair<string, string>>(allFiles.Length);
            foreach (string fp in allFiles)
            {
                string full = Path.GetFullPath(fp);
                if (!full.StartsWith(baseFull, StringComparison.OrdinalIgnoreCase)) continue;
                string rel = full.Substring(baseFull.Length).Replace('\\', '/').ToLowerInvariant();
                string sha = ComputeFileSha256(full);
                entries.Add(new KeyValuePair<string, string>(rel, sha));
            }
            entries.Sort((a, b) => string.Compare(a.Key, b.Key, StringComparison.Ordinal));
            var sb = new StringBuilder(entries.Count * 96);
            foreach (var kv in entries)
            {
                sb.Append(kv.Key).Append(':').Append(kv.Value).Append('\n');
            }
            using (var sha = SHA256.Create())
            {
                fileCount = entries.Count;
                return ToHexLower(sha.ComputeHash(Encoding.UTF8.GetBytes(sb.ToString())));
            }
        }

        public static string ReadInstalledVersion(RuntimePaths paths)
        {
            try
            {
                if (paths != null && !string.IsNullOrEmpty(paths.WorkingDir))
                {
                    string versionJson = Path.Combine(paths.WorkingDir, "version.json");
                    if (File.Exists(versionJson))
                    {
                        var ser = new JavaScriptSerializer();
                        var dict = ser.Deserialize<Dictionary<string, object>>(File.ReadAllText(versionJson, Encoding.UTF8));
                        string v = GetString(dict, "version");
                        if (!string.IsNullOrEmpty(v)) return NormalizeVersion(v);
                    }
                    string pkgJson = Path.GetFullPath(Path.Combine(paths.WorkingDir, "..", "package.json"));
                    if (File.Exists(pkgJson))
                    {
                        var ser = new JavaScriptSerializer();
                        var dict = ser.Deserialize<Dictionary<string, object>>(File.ReadAllText(pkgJson, Encoding.UTF8));
                        string v = GetString(dict, "version");
                        if (!string.IsNullOrEmpty(v)) return NormalizeVersion(v);
                    }
                }
            }
            catch { }

            try
            {
                Version av = Assembly.GetExecutingAssembly().GetName().Version;
                if (av != null) return string.Format("{0}.{1}.{2}", av.Major, av.Minor, Math.Max(0, av.Build));
            }
            catch { }

            return "1.2.1";
        }

        public static bool IsDirectoryWritable(string dir)
        {
            try
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
                string probe = Path.Combine(dir, ".dbe-write-probe-" + Guid.NewGuid().ToString("N"));
                File.WriteAllText(probe, "ok", Encoding.UTF8);
                File.Delete(probe);
                return true;
            }
            catch
            {
                return false;
            }
        }

        public static int DumpLocalHashes(string portableDir, string outFile)
        {
            try
            {
                if (string.IsNullOrEmpty(portableDir) || string.IsNullOrEmpty(outFile)) return 1;
                string nodeExe = Path.Combine(portableDir, "runtime", "node.exe");
                string assetsDir = Path.Combine(portableDir, "app", "public", "assets");
                string runtimeHash = File.Exists(nodeExe) ? ComputeFileSha256(nodeExe) : "";
                int fileCount;
                string assetsHash = ComputeAssetsContentHash(assetsDir, out fileCount);
                var ser = new JavaScriptSerializer();
                var payload = new Dictionary<string, object>
                {
                    { "runtimeHash", runtimeHash },
                    { "assetsHash", assetsHash },
                    { "assetsFileCount", fileCount },
                };
                string parent = Path.GetDirectoryName(Path.GetFullPath(outFile));
                if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                File.WriteAllText(outFile, ser.Serialize(payload), Encoding.UTF8);
                return 0;
            }
            catch
            {
                return 1;
            }
        }

        public static string GetUpdatesRootDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeadlockBuildsEditor",
                "updates"
            );
        }

        public static void ExtractZipSafe(string zipPath, string destDir, string stripPrefix = null)
        {
            string destFull = Path.GetFullPath(destDir)
                .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                + Path.DirectorySeparatorChar;
            Directory.CreateDirectory(destFull);

            string normPrefix = null;
            bool autoDetectSingleRoot = string.Equals((stripPrefix ?? "").Trim(), "*", StringComparison.Ordinal);
            if (!autoDetectSingleRoot && !string.IsNullOrEmpty(stripPrefix))
            {
                normPrefix = stripPrefix.Replace('\\', '/').Trim('/') + "/";
            }

            using (var archive = ZipFile.OpenRead(zipPath))
            {
                if (autoDetectSingleRoot)
                {
                    string singleRoot = null;
                    bool hasCommonRoot = true;
                    foreach (var entry in archive.Entries)
                    {
                        string raw = (entry.FullName ?? "").Replace('\\', '/').TrimStart('/');
                        if (string.IsNullOrEmpty(raw)) continue;
                        int slashIdx = raw.IndexOf('/');
                        if (slashIdx <= 0)
                        {
                            hasCommonRoot = false;
                            break;
                        }
                        string top = raw.Substring(0, slashIdx);
                        if (singleRoot == null) singleRoot = top;
                        else if (!string.Equals(singleRoot, top, StringComparison.OrdinalIgnoreCase))
                        {
                            hasCommonRoot = false;
                            break;
                        }
                    }
                    if (hasCommonRoot && !string.IsNullOrEmpty(singleRoot))
                    {
                        normPrefix = singleRoot + "/";
                    }
                }

                foreach (var entry in archive.Entries)
                {
                    string rawName = (entry.FullName ?? "").Replace('\\', '/');
                    if (string.IsNullOrEmpty(rawName)) continue;

                    string rel = rawName;
                    if (normPrefix != null)
                    {
                        if (string.Equals(rel.TrimEnd('/'), normPrefix.TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }
                        if (rel.StartsWith(normPrefix, StringComparison.OrdinalIgnoreCase))
                        {
                            rel = rel.Substring(normPrefix.Length);
                        }
                    }

                    if (string.IsNullOrEmpty(rel) || rel.EndsWith("/", StringComparison.Ordinal)) continue;
                    string winRel = rel.Replace('/', Path.DirectorySeparatorChar);
                    if (Path.IsPathRooted(winRel))
                    {
                        throw new InvalidOperationException("更新包包含非法绝对路径: " + rawName);
                    }
                    string targetPath = Path.GetFullPath(Path.Combine(destFull, winRel));
                    if (!targetPath.StartsWith(destFull, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("更新包包含路径穿越项: " + rawName);
                    }
                    string parent = Path.GetDirectoryName(targetPath);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    entry.ExtractToFile(targetPath, true);
                }
            }
        }

        private sealed class BackupRecord
        {
            public string BackupPath;
            public string TargetPath;
            public bool IsDirectory;
            public bool ExistedBefore;
        }

        public static int RunApplyUpdate(string[] args)
        {
            int oldPid = 0;
            string targetDir = null;
            string stagingDir = null;
            string mode = "core";
            string cleanupDir = null;
            bool noRelaunch = false;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--pid" && i + 1 < args.Length) int.TryParse(args[++i], out oldPid);
                else if (a == "--target" && i + 1 < args.Length) targetDir = args[++i];
                else if (a == "--staging" && i + 1 < args.Length) stagingDir = args[++i];
                else if (a == "--mode" && i + 1 < args.Length) mode = (args[++i] ?? "core").Trim().ToLowerInvariant();
                else if (a == "--cleanup" && i + 1 < args.Length) cleanupDir = args[++i];
                else if (a == "--no-relaunch") noRelaunch = true;
            }

            if (string.IsNullOrEmpty(targetDir) || string.IsNullOrEmpty(stagingDir)
                || !Directory.Exists(targetDir) || !Directory.Exists(stagingDir))
            {
                if (!noRelaunch)
                {
                    MessageBox.Show("更新参数无效或暂存目录不存在，已中止更新。", UpdateMessageTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }

            targetDir = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar);
            stagingDir = Path.GetFullPath(stagingDir).TrimEnd(Path.DirectorySeparatorChar);

            // 等待旧主进程完全退出并释放 exe/dll/node.exe 句柄
            if (oldPid > 0)
            {
                try
                {
                    var oldProc = Process.GetProcessById(oldPid);
                    oldProc.WaitForExit(15000);
                }
                catch { }
                Thread.Sleep(350);
            }

            string stamp = DateTime.Now.ToString("yyyyMMddHHmmss");
            string backupRoot = Path.Combine(targetDir, "_update_backup_" + stamp);
            var records = new List<BackupRecord>();
            int backupSeq = 0;

            try
            {
                Directory.CreateDirectory(backupRoot);

                // 1) 根目录桌面壳文件与使用说明
                foreach (string srcFile in Directory.GetFiles(stagingDir))
                {
                    string name = Path.GetFileName(srcFile);
                    string ext = Path.GetExtension(name).ToLowerInvariant();
                    if (ext == ".exe" || ext == ".dll" || string.Equals(name, "使用说明.txt", StringComparison.OrdinalIgnoreCase))
                    {
                        ReplaceFileWithBackup(srcFile, Path.Combine(targetDir, name), backupRoot, ref backupSeq, records);
                    }
                }

                // 2) app 顶层关键文件
                string[] appFiles = new[]
                {
                    Path.Combine("app", "server.mjs"),
                    Path.Combine("app", "config.example.json"),
                    Path.Combine("app", "version.json"),
                    Path.Combine("app", "public", "shop.html"),
                };
                foreach (string rel in appFiles)
                {
                    string src = Path.Combine(stagingDir, rel);
                    if (File.Exists(src))
                    {
                        ReplaceFileWithBackup(src, Path.Combine(targetDir, rel), backupRoot, ref backupSeq, records);
                    }
                }

                // 3) core 目录（整体替换以清理旧版残留文件）
                string[] coreDirs = new[]
                {
                    Path.Combine("app", "lib"),
                    Path.Combine("app", "public", "css"),
                    Path.Combine("app", "public", "js"),
                };
                foreach (string rel in coreDirs)
                {
                    string src = Path.Combine(stagingDir, rel);
                    if (Directory.Exists(src))
                    {
                        ReplaceDirectoryWithBackup(src, Path.Combine(targetDir, rel), backupRoot, ref backupSeq, records);
                    }
                }

                // 4) assets 目录（assets 或 full 模式）
                if (mode == "assets" || mode == "full")
                {
                    string srcAssets = Path.Combine(stagingDir, "app", "public", "assets");
                    if (Directory.Exists(srcAssets))
                    {
                        ReplaceDirectoryWithBackup(
                            srcAssets,
                            Path.Combine(targetDir, "app", "public", "assets"),
                            backupRoot,
                            ref backupSeq,
                            records
                        );
                    }
                }

                // 5) runtime 目录（仅 full 模式）
                if (mode == "full")
                {
                    string srcRuntime = Path.Combine(stagingDir, "runtime");
                    if (Directory.Exists(srcRuntime))
                    {
                        ReplaceDirectoryWithBackup(
                            srcRuntime,
                            Path.Combine(targetDir, "runtime"),
                            backupRoot,
                            ref backupSeq,
                            records
                        );
                    }
                }

                TryDeleteDirectoryWithRetry(backupRoot);

                if (!noRelaunch)
                {
                    string exePath = Path.Combine(targetDir, "DeadlockBuildsEditor.exe");
                    if (File.Exists(exePath))
                    {
                        string launchArgs = string.IsNullOrEmpty(cleanupDir)
                            ? ""
                            : "--post-update-cleanup \"" + cleanupDir.TrimEnd('\\') + "\"";
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = exePath,
                            Arguments = launchArgs,
                            WorkingDirectory = targetDir,
                            UseShellExecute = true,
                        });
                    }
                }
                return 0;
            }
            catch (Exception ex)
            {
                // 逆序回滚
                for (int i = records.Count - 1; i >= 0; i--)
                {
                    var rec = records[i];
                    try
                    {
                        if (rec.IsDirectory)
                        {
                            if (Directory.Exists(rec.TargetPath)) TryDeleteDirectoryWithRetry(rec.TargetPath);
                            if (rec.ExistedBefore && Directory.Exists(rec.BackupPath))
                            {
                                RetryIo(() => Directory.Move(rec.BackupPath, rec.TargetPath));
                            }
                        }
                        else
                        {
                            if (File.Exists(rec.TargetPath)) RetryIo(() => File.Delete(rec.TargetPath));
                            if (rec.ExistedBefore && File.Exists(rec.BackupPath))
                            {
                                RetryIo(() => File.Move(rec.BackupPath, rec.TargetPath));
                            }
                        }
                    }
                    catch { }
                }

                TryDeleteDirectoryWithRetry(backupRoot);

                if (!noRelaunch)
                {
                    MessageBox.Show(
                        "安装更新失败，已自动回滚到原有版本：\n\n" + ex.Message,
                        UpdateMessageTitle,
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    try
                    {
                        string exePath = Path.Combine(targetDir, "DeadlockBuildsEditor.exe");
                        if (File.Exists(exePath))
                        {
                            Process.Start(new ProcessStartInfo
                            {
                                FileName = exePath,
                                WorkingDirectory = targetDir,
                                UseShellExecute = true,
                            });
                        }
                    }
                    catch { }
                }
                return 1;
            }
        }

        private static void ReplaceFileWithBackup(
            string srcFile,
            string dstFile,
            string backupRoot,
            ref int seq,
            List<BackupRecord> records
        )
        {
            string parent = Path.GetDirectoryName(dstFile);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

            string tmpNew = dstFile + ".dbe_new";
            if (File.Exists(tmpNew)) RetryIo(() => File.Delete(tmpNew));
            RetryIo(() => File.Copy(srcFile, tmpNew, true));

            string bakPath = Path.Combine(backupRoot, "f_" + (++seq) + "_" + Path.GetFileName(dstFile));
            bool existed = File.Exists(dstFile);
            if (existed)
            {
                RetryIo(() => File.Move(dstFile, bakPath));
            }
            RetryIo(() => File.Move(tmpNew, dstFile));
            records.Add(new BackupRecord
            {
                BackupPath = bakPath,
                TargetPath = dstFile,
                IsDirectory = false,
                ExistedBefore = existed,
            });
        }

        private static void ReplaceDirectoryWithBackup(
            string srcDir,
            string dstDir,
            string backupRoot,
            ref int seq,
            List<BackupRecord> records
        )
        {
            string parent = Path.GetDirectoryName(dstDir);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

            string tmpNew = dstDir + ".dbe_new";
            if (Directory.Exists(tmpNew)) TryDeleteDirectoryWithRetry(tmpNew);
            CopyDirectoryRecursive(srcDir, tmpNew);

            string bakPath = Path.Combine(backupRoot, "d_" + (++seq) + "_" + Path.GetFileName(dstDir));
            bool existed = Directory.Exists(dstDir);
            if (existed)
            {
                RetryIo(() => Directory.Move(dstDir, bakPath));
            }
            RetryIo(() => Directory.Move(tmpNew, dstDir));
            records.Add(new BackupRecord
            {
                BackupPath = bakPath,
                TargetPath = dstDir,
                IsDirectory = true,
                ExistedBefore = existed,
            });
        }

        private static void CopyDirectoryRecursive(string srcDir, string dstDir)
        {
            Directory.CreateDirectory(dstDir);
            foreach (string file in Directory.GetFiles(srcDir))
            {
                string dst = Path.Combine(dstDir, Path.GetFileName(file));
                File.Copy(file, dst, true);
            }
            foreach (string dir in Directory.GetDirectories(srcDir))
            {
                CopyDirectoryRecursive(dir, Path.Combine(dstDir, Path.GetFileName(dir)));
            }
        }

        private static void RetryIo(Action act)
        {
            Exception last = null;
            for (int i = 0; i < 10; i++)
            {
                try
                {
                    act();
                    return;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    last = ex;
                    Thread.Sleep(300);
                }
            }
            if (last != null) throw last;
        }

        private static void TryDeleteDirectoryWithRetry(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            for (int i = 0; i < 5; i++)
            {
                try
                {
                    Directory.Delete(dir, true);
                    return;
                }
                catch
                {
                    Thread.Sleep(250);
                }
            }
        }

        public static void StartPostUpdateCleanup(string cleanupDir)
        {
            Task.Run(async () =>
            {
                try
                {
                    await Task.Delay(1200).ConfigureAwait(false);
                    if (!string.IsNullOrEmpty(cleanupDir))
                    {
                        string updatesRoot = Path.GetFullPath(GetUpdatesRootDir()).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                        string fullCleanup = Path.GetFullPath(cleanupDir);
                        if (fullCleanup.StartsWith(updatesRoot, StringComparison.OrdinalIgnoreCase) && Directory.Exists(fullCleanup))
                        {
                            TryDeleteDirectoryWithRetry(fullCleanup);
                        }
                    }

                    string root = GetUpdatesRootDir();
                    if (Directory.Exists(root))
                    {
                        foreach (string sub in Directory.GetDirectories(root))
                        {
                            try
                            {
                                var age = DateTime.UtcNow - Directory.GetLastWriteTimeUtc(sub);
                                if (age.TotalDays >= 1) TryDeleteDirectoryWithRetry(sub);
                            }
                            catch { }
                        }
                    }
                }
                catch { }
            });
        }

        internal static string GetString(Dictionary<string, object> dict, string key)
        {
            if (dict == null || !dict.ContainsKey(key) || dict[key] == null) return null;
            return Convert.ToString(dict[key]);
        }

        internal static long GetLong(Dictionary<string, object> dict, string key)
        {
            if (dict == null || !dict.ContainsKey(key) || dict[key] == null) return 0;
            try { return Convert.ToInt64(dict[key]); } catch { return 0; }
        }

        internal static Dictionary<string, object> GetDict(Dictionary<string, object> dict, string key)
        {
            if (dict == null || !dict.ContainsKey(key)) return null;
            return dict[key] as Dictionary<string, object>;
        }
    }

    internal sealed class DownloadItem
    {
        public string Role; // "core" | "assets" | "full"
        public string FileName;
        public string Url;
        public string ExpectedSha256;
        public string Sha256FileUrl; // 仅无 manifest 旧版 full 回退使用
        public long ExpectedSize;
        public string StripPrefix;
    }

    internal sealed class UpdaterService : IDisposable
    {
        private readonly RuntimePaths _paths;
        private readonly Action<string> _emitJson;
        private readonly HttpClient _http;
        private readonly JavaScriptSerializer _ser = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
        private readonly object _lock = new object();

        private readonly string _currentVersion;
        private string _status = "idle"; // idle | checking | up-to-date | available | downloading | verifying | extracting | ready | error
        private string _latestVersion = "";
        private string _releaseUrl = Updater.ReleasesBaseUrl + "/releases/latest";
        private string _releaseNotes = "";
        private string _publishedAt = "";
        private string _planMode = ""; // incremental-core | incremental-assets | full
        private string _applyMode = "core"; // core | assets | full
        private bool _canSelfUpdate;
        private long _downloadBytes;
        private long _downloadedBytes;
        private int _percent;
        private long _speedBps;
        private string _error = "";
        private string _checkedAt = "";
        private string _stagingDir = "";
        private string _cleanupDir = "";
        private List<DownloadItem> _planItems = new List<DownloadItem>();
        private CancellationTokenSource _downloadCts;
        private bool _isChecking;
        private bool _isDownloading;

        public UpdaterService(RuntimePaths paths, Action<string> emitJson)
        {
            Updater.EnsureTls12();
            _paths = paths;
            _emitJson = emitJson;
            _currentVersion = Updater.ReadInstalledVersion(paths);
            var handler = new HttpClientHandler
            {
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
                UseProxy = true,
            };
            _http = new HttpClient(handler)
            {
                Timeout = Timeout.InfiniteTimeSpan,
            };
            _http.DefaultRequestHeaders.UserAgent.ParseAdd("Deadlock-Builds-Editor/" + _currentVersion);
            _http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
        }

        public void EmitState()
        {
            Dictionary<string, object> payload;
            lock (_lock)
            {
                payload = new Dictionary<string, object>
                {
                    { "status", _status },
                    { "currentVersion", _currentVersion },
                    { "latestVersion", _latestVersion },
                    { "releaseUrl", _releaseUrl },
                    { "releaseNotes", _releaseNotes },
                    { "publishedAt", _publishedAt },
                    { "planMode", _planMode },
                    { "canSelfUpdate", _canSelfUpdate },
                    { "isPortable", _paths != null && _paths.IsPortable },
                    { "downloadBytes", _downloadBytes },
                    { "downloadedBytes", _downloadedBytes },
                    { "percent", _percent },
                    { "speedBps", _speedBps },
                    { "error", _error },
                    { "checkedAt", _checkedAt },
                };
            }
            var envelope = new Dictionary<string, object>
            {
                { "type", "updater:state" },
                { "payload", payload },
            };
            try
            {
                _emitJson?.Invoke(_ser.Serialize(envelope));
            }
            catch { }
        }

        public void TriggerCheck(bool manual)
        {
            lock (_lock)
            {
                if (_isChecking || _isDownloading || _status == "ready")
                {
                    EmitState();
                    return;
                }
                _isChecking = true;
                if (manual)
                {
                    _status = "checking";
                    _error = "";
                }
            }
            if (manual) EmitState();

            Task.Run(async () =>
            {
                try
                {
                    await CheckInternalAsync(manual).ConfigureAwait(false);
                }
                finally
                {
                    lock (_lock) { _isChecking = false; }
                    EmitState();
                }
            });
        }

        private async Task CheckInternalAsync(bool manual)
        {
            try
            {
                using (var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15)))
                using (var res = await _http.GetAsync(Updater.LatestReleaseApiUrl, cts.Token).ConfigureAwait(false))
                {
                    if (!res.IsSuccessStatusCode)
                    {
                        if (manual) SetError("检查更新失败：HTTP " + (int)res.StatusCode);
                        return;
                    }
                    string body = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                    var release = _ser.Deserialize<Dictionary<string, object>>(body);
                    string tag = Updater.GetString(release, "tag_name") ?? "";
                    string latest = Updater.NormalizeVersion(tag);
                    string htmlUrl = Updater.GetString(release, "html_url") ?? (Updater.ReleasesBaseUrl + "/releases/latest");
                    if (!Updater.IsAllowedRepoUrl(htmlUrl)) htmlUrl = Updater.ReleasesBaseUrl + "/releases/latest";
                    string notes = Updater.GetString(release, "body") ?? "";
                    string publishedAt = Updater.GetString(release, "published_at") ?? "";
                    string checkedAt = DateTime.UtcNow.ToString("o");

                    if (Updater.CompareSemver(latest, _currentVersion) <= 0)
                    {
                        lock (_lock)
                        {
                            _status = "up-to-date";
                            _latestVersion = latest;
                            _releaseUrl = htmlUrl;
                            _releaseNotes = notes;
                            _publishedAt = publishedAt;
                            _checkedAt = checkedAt;
                            _planItems.Clear();
                            _planMode = "";
                            _downloadBytes = 0;
                            _canSelfUpdate = false;
                            _error = "";
                        }
                        return;
                    }

                    // 收集 release assets
                    var assetsByName = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
                    if (release != null && release.ContainsKey("assets") && release["assets"] is System.Collections.ArrayList arr)
                    {
                        foreach (var item in arr)
                        {
                            var ad = item as Dictionary<string, object>;
                            string an = Updater.GetString(ad, "name");
                            if (!string.IsNullOrEmpty(an)) assetsByName[an] = ad;
                        }
                    }

                    bool isPortable = _paths != null && _paths.IsPortable;
                    var planItems = new List<DownloadItem>();
                    string planMode = "";
                    string applyMode = "core";
                    long totalBytes = 0;
                    bool canSelf = false;

                    if (isPortable)
                    {
                        if (assetsByName.ContainsKey("update-manifest.json"))
                        {
                            string manifestUrl = Updater.GetString(assetsByName["update-manifest.json"], "browser_download_url");
                            if (Updater.IsAllowedDownloadUrl(manifestUrl))
                            {
                                using (var mcts = new CancellationTokenSource(TimeSpan.FromSeconds(15)))
                                using (var mres = await _http.GetAsync(manifestUrl, mcts.Token).ConfigureAwait(false))
                                {
                                    if (mres.IsSuccessStatusCode)
                                    {
                                        string mBody = await mres.Content.ReadAsStringAsync().ConfigureAwait(false);
                                        var manifest = _ser.Deserialize<Dictionary<string, object>>(mBody);
                                        canSelf = BuildPlanFromManifest(manifest, assetsByName, out planItems, out planMode, out applyMode, out totalBytes);
                                    }
                                }
                            }
                        }

                        // 回退：旧版 Release 无 update-manifest.json 时直接下载全量包 + .sha256
                        if (!canSelf)
                        {
                            canSelf = BuildLegacyFullPlan(assetsByName, latest, out planItems, out planMode, out applyMode, out totalBytes);
                        }
                    }

                    lock (_lock)
                    {
                        _status = "available";
                        _latestVersion = latest;
                        _releaseUrl = htmlUrl;
                        _releaseNotes = notes;
                        _publishedAt = publishedAt;
                        _checkedAt = checkedAt;
                        _planItems = planItems;
                        _planMode = planMode;
                        _applyMode = applyMode;
                        _downloadBytes = totalBytes;
                        _downloadedBytes = 0;
                        _percent = 0;
                        _speedBps = 0;
                        _canSelfUpdate = canSelf;
                        _error = "";
                    }
                }
            }
            catch (Exception ex)
            {
                if (manual)
                {
                    SetError("无法连接 GitHub（请确认系统代理或网络）：" + ex.Message);
                }
            }
        }

        private bool BuildPlanFromManifest(
            Dictionary<string, object> manifest,
            Dictionary<string, Dictionary<string, object>> assetsByName,
            out List<DownloadItem> items,
            out string planMode,
            out string applyMode,
            out long totalBytes
        )
        {
            items = new List<DownloadItem>();
            planMode = "";
            applyMode = "core";
            totalBytes = 0;

            var core = Updater.GetDict(manifest, "core");
            var assets = Updater.GetDict(manifest, "assets");
            var runtime = Updater.GetDict(manifest, "runtime");
            var full = Updater.GetDict(manifest, "full");
            if (core == null || assets == null || runtime == null || full == null) return false;

            string targetRuntimeSha = (Updater.GetString(runtime, "sha256") ?? "").ToLowerInvariant();
            string targetAssetsHash = (Updater.GetString(assets, "contentHash") ?? "").ToLowerInvariant();

            string localNode = Path.Combine(_paths.PortableDir, "runtime", "node.exe");
            string localRuntimeSha = File.Exists(localNode) ? Updater.ComputeFileSha256(localNode) : "";

            string localAssetsDir = Path.Combine(_paths.PortableDir, "app", "public", "assets");
            int localFileCount;
            string localAssetsHash = Updater.ComputeAssetsContentHash(localAssetsDir, out localFileCount);
            int targetFileCount = (int)Updater.GetLong(assets, "fileCount");

            bool runtimeSame = !string.IsNullOrEmpty(targetRuntimeSha) && string.Equals(localRuntimeSha, targetRuntimeSha, StringComparison.OrdinalIgnoreCase);
            bool assetsSame = !string.IsNullOrEmpty(targetAssetsHash)
                && localFileCount == targetFileCount
                && string.Equals(localAssetsHash, targetAssetsHash, StringComparison.OrdinalIgnoreCase);

            if (runtimeSame && assetsSame)
            {
                var coreItem = MakeItemFromManifest(core, assetsByName, "core", null);
                if (coreItem == null) return false;
                items.Add(coreItem);
                planMode = "incremental-core";
                applyMode = "core";
                totalBytes = coreItem.ExpectedSize;
                return true;
            }
            if (runtimeSame)
            {
                var coreItem = MakeItemFromManifest(core, assetsByName, "core", null);
                var assetsItem = MakeItemFromManifest(assets, assetsByName, "assets", null);
                if (coreItem == null || assetsItem == null) return false;
                items.Add(coreItem);
                items.Add(assetsItem);
                planMode = "incremental-assets";
                applyMode = "assets";
                totalBytes = coreItem.ExpectedSize + assetsItem.ExpectedSize;
                return true;
            }

            string rootDir = Updater.GetString(full, "rootDir") ?? "";
            if (string.IsNullOrWhiteSpace(rootDir)) rootDir = "*";
            var fullItem = MakeItemFromManifest(full, assetsByName, "full", rootDir);
            if (fullItem == null) return false;
            items.Add(fullItem);
            planMode = "full";
            applyMode = "full";
            totalBytes = fullItem.ExpectedSize;
            return true;
        }

        private DownloadItem MakeItemFromManifest(
            Dictionary<string, object> entry,
            Dictionary<string, Dictionary<string, object>> assetsByName,
            string role,
            string stripPrefix
        )
        {
            string fileName = Updater.GetString(entry, "file");
            string sha = (Updater.GetString(entry, "sha256") ?? "").ToLowerInvariant();
            long size = Updater.GetLong(entry, "size");
            if (string.IsNullOrEmpty(fileName) || sha.Length != 64 || !assetsByName.ContainsKey(fileName)) return null;
            string url = Updater.GetString(assetsByName[fileName], "browser_download_url");
            if (!Updater.IsAllowedDownloadUrl(url)) return null;
            long assetSize = Updater.GetLong(assetsByName[fileName], "size");
            return new DownloadItem
            {
                Role = role,
                FileName = fileName,
                Url = url,
                ExpectedSha256 = sha,
                ExpectedSize = assetSize > 0 ? assetSize : size,
                StripPrefix = stripPrefix,
            };
        }

        private bool BuildLegacyFullPlan(
            Dictionary<string, Dictionary<string, object>> assetsByName,
            string latestVersion,
            out List<DownloadItem> items,
            out string planMode,
            out string applyMode,
            out long totalBytes
        )
        {
            items = new List<DownloadItem>();
            planMode = "";
            applyMode = "full";
            totalBytes = 0;

            string zipName = null;
            foreach (string k in assetsByName.Keys)
            {
                if (k.EndsWith("-win-x64.zip", StringComparison.OrdinalIgnoreCase))
                {
                    zipName = k;
                    break;
                }
            }
            if (zipName == null) return false;
            string zipUrl = Updater.GetString(assetsByName[zipName], "browser_download_url");
            if (!Updater.IsAllowedDownloadUrl(zipUrl)) return false;
            long size = Updater.GetLong(assetsByName[zipName], "size");

            string shaUrl = null;
            string shaName = zipName + ".sha256";
            if (assetsByName.ContainsKey(shaName))
            {
                string cand = Updater.GetString(assetsByName[shaName], "browser_download_url");
                if (Updater.IsAllowedDownloadUrl(cand)) shaUrl = cand;
            }
            if (string.IsNullOrEmpty(shaUrl)) return false;

            string rootDir = "*";
            items.Add(new DownloadItem
            {
                Role = "full",
                FileName = zipName,
                Url = zipUrl,
                Sha256FileUrl = shaUrl,
                ExpectedSize = size,
                StripPrefix = rootDir,
            });
            planMode = "full";
            applyMode = "full";
            totalBytes = size;
            return true;
        }

        public void StartDownload()
        {
            List<DownloadItem> itemsCopy;
            string targetVersion;
            lock (_lock)
            {
                if (_isDownloading || _status == "ready" || !_canSelfUpdate || _planItems.Count == 0)
                {
                    EmitState();
                    return;
                }
                _isDownloading = true;
                _status = "downloading";
                _error = "";
                _downloadedBytes = 0;
                _percent = 0;
                _speedBps = 0;
                itemsCopy = new List<DownloadItem>(_planItems);
                targetVersion = _latestVersion;
                _downloadCts?.Dispose();
                _downloadCts = new CancellationTokenSource();
            }
            EmitState();

            var token = _downloadCts.Token;
            Task.Run(async () =>
            {
                string versionDir = Path.Combine(Updater.GetUpdatesRootDir(), "v" + targetVersion);
                string stagingDir = Path.Combine(versionDir, "staging");
                try
                {
                    if (Directory.Exists(versionDir)) Directory.Delete(versionDir, true);
                    Directory.CreateDirectory(stagingDir);

                    long grandTotal;
                    lock (_lock) { grandTotal = _downloadBytes; }
                    long bytesBeforeCurrentFile = 0;
                    var sw = Stopwatch.StartNew();
                    long lastEmitMs = 0;

                    var downloadedFiles = new List<KeyValuePair<DownloadItem, string>>();
                    foreach (var item in itemsCopy)
                    {
                        token.ThrowIfCancellationRequested();

                        string expectedSha = item.ExpectedSha256;
                        if (string.IsNullOrEmpty(expectedSha) && !string.IsNullOrEmpty(item.Sha256FileUrl))
                        {
                            using (var sres = await _http.GetAsync(item.Sha256FileUrl, token).ConfigureAwait(false))
                            {
                                sres.EnsureSuccessStatusCode();
                                string shaText = await sres.Content.ReadAsStringAsync().ConfigureAwait(false);
                                var m = Regex.Match(shaText ?? "", @"\b([0-9a-fA-F]{64})\b");
                                if (!m.Success) throw new InvalidOperationException("无法解析 .sha256 校验文件。");
                                expectedSha = m.Groups[1].Value.ToLowerInvariant();
                            }
                        }

                        string localZip = Path.Combine(versionDir, item.FileName);
                        using (var req = new HttpRequestMessage(HttpMethod.Get, item.Url))
                        using (var res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, token).ConfigureAwait(false))
                        {
                            res.EnsureSuccessStatusCode();
                            using (var net = await res.Content.ReadAsStreamAsync().ConfigureAwait(false))
                            using (var fs = new FileStream(localZip, FileMode.Create, FileAccess.Write, FileShare.None, 81920, true))
                            {
                                byte[] buf = new byte[81920];
                                long fileRead = 0;
                                int n;
                                while ((n = await net.ReadAsync(buf, 0, buf.Length, token).ConfigureAwait(false)) > 0)
                                {
                                    await fs.WriteAsync(buf, 0, n, token).ConfigureAwait(false);
                                    fileRead += n;
                                    long totalRead = bytesBeforeCurrentFile + fileRead;
                                    long nowMs = sw.ElapsedMilliseconds;
                                    if (nowMs - lastEmitMs >= 150)
                                    {
                                        lastEmitMs = nowMs;
                                        double secs = Math.Max(0.1, nowMs / 1000.0);
                                        long bps = (long)(totalRead / secs);
                                        int pct = grandTotal > 0 ? (int)Math.Min(100, (totalRead * 100) / grandTotal) : 0;
                                        lock (_lock)
                                        {
                                            _downloadedBytes = totalRead;
                                            _percent = pct;
                                            _speedBps = bps;
                                        }
                                        EmitState();
                                    }
                                }
                                bytesBeforeCurrentFile += fileRead;
                            }
                        }

                        // 强制校验 SHA256
                        lock (_lock)
                        {
                            _status = "verifying";
                            _downloadedBytes = bytesBeforeCurrentFile;
                            _percent = grandTotal > 0 ? (int)Math.Min(100, (bytesBeforeCurrentFile * 100) / grandTotal) : 100;
                        }
                        EmitState();

                        string actualSha = Updater.ComputeFileSha256(localZip);
                        if (!string.Equals(actualSha, expectedSha, StringComparison.OrdinalIgnoreCase))
                        {
                            try { File.Delete(localZip); } catch { }
                            throw new InvalidOperationException(item.FileName + " SHA256 校验失败，已删除损坏文件。");
                        }

                        downloadedFiles.Add(new KeyValuePair<DownloadItem, string>(item, localZip));
                        lock (_lock) { _status = "downloading"; }
                    }

                    // 解压所有下载包到 staging\
                    lock (_lock)
                    {
                        _status = "extracting";
                        _percent = 100;
                        _speedBps = 0;
                    }
                    EmitState();

                    foreach (var pair in downloadedFiles)
                    {
                        token.ThrowIfCancellationRequested();
                        Updater.ExtractZipSafe(pair.Value, stagingDir, pair.Key.StripPrefix);
                    }

                    string stagedExe = Path.Combine(stagingDir, "DeadlockBuildsEditor.exe");
                    string stagedServer = Path.Combine(stagingDir, "app", "server.mjs");
                    if (!File.Exists(stagedExe) || !File.Exists(stagedServer))
                    {
                        throw new InvalidOperationException("解压后的更新包结构不完整（缺少核心启动文件）。");
                    }

                    lock (_lock)
                    {
                        _stagingDir = stagingDir;
                        _cleanupDir = versionDir;
                        _status = "ready";
                        _percent = 100;
                        _error = "";
                    }
                }
                catch (OperationCanceledException)
                {
                    try { if (Directory.Exists(versionDir)) Directory.Delete(versionDir, true); } catch { }
                    lock (_lock)
                    {
                        _status = "available";
                        _downloadedBytes = 0;
                        _percent = 0;
                        _speedBps = 0;
                        _error = "";
                    }
                }
                catch (Exception ex)
                {
                    try { if (Directory.Exists(versionDir)) Directory.Delete(versionDir, true); } catch { }
                    SetError("下载或解压更新失败：" + ex.Message);
                }
                finally
                {
                    lock (_lock) { _isDownloading = false; }
                    EmitState();
                }
            });
        }

        public void CancelDownload()
        {
            lock (_lock)
            {
                if (_isDownloading && _downloadCts != null)
                {
                    try { _downloadCts.Cancel(); } catch { }
                }
            }
        }

        public bool TryLaunchInstall(out string error)
        {
            error = null;
            string stagingDir;
            string cleanupDir;
            string applyMode;
            lock (_lock)
            {
                if (_status != "ready" || string.IsNullOrEmpty(_stagingDir))
                {
                    error = "更新尚未准备就绪。";
                    return false;
                }
                stagingDir = _stagingDir;
                cleanupDir = _cleanupDir;
                applyMode = _applyMode;
            }

            string helperExe = Path.Combine(stagingDir, "DeadlockBuildsEditor.exe");
            if (!File.Exists(helperExe))
            {
                error = "找不到更新助手文件（可能已被安全软件隔离）。";
                return false;
            }

            int pid = Process.GetCurrentProcess().Id;
            string targetDir = _paths.PortableDir.TrimEnd('\\');
            string args = string.Format(
                "--apply-update --pid {0} --target \"{1}\" --staging \"{2}\" --mode {3} --cleanup \"{4}\"",
                pid,
                targetDir,
                stagingDir.TrimEnd('\\'),
                applyMode,
                (cleanupDir ?? "").TrimEnd('\\')
            );

            bool needElevation = !Updater.IsDirectoryWritable(targetDir);
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = helperExe,
                    Arguments = args,
                    WorkingDirectory = stagingDir,
                    UseShellExecute = needElevation,
                    CreateNoWindow = !needElevation,
                };
                if (needElevation) psi.Verb = "runas";
                Process.Start(psi);
                return true;
            }
            catch (Exception ex)
            {
                error = needElevation
                    ? "无法提权启动更新助手（可能已取消 UAC 授权）：" + ex.Message
                    : "启动更新助手失败：" + ex.Message;
                return false;
            }
        }

        private void SetError(string msg)
        {
            lock (_lock)
            {
                _status = "error";
                _error = msg;
                _speedBps = 0;
            }
        }

        public void Dispose()
        {
            try { _downloadCts?.Cancel(); } catch { }
            try { _downloadCts?.Dispose(); } catch { }
            try { _http?.Dispose(); } catch { }
        }
    }
}
