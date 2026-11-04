using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace GitFlowDesktop
{
    static class Program
    {
        private const string Host = "127.0.0.1";
        private const int Port = 8089;
        private static Process _phpProcess = null;
        private static string _runtimeDir = null;

        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // Register cleanup on domain unload and process exit
            AppDomain.CurrentDomain.ProcessExit += (s, e) => TerminateBackend();

            try
            {
                // 1. Determine runtime directory:
                // Check if explicit dev mode requested via --dev argument
                bool forceDevMode = false;
                if (args != null)
                {
                    foreach (string arg in args)
                    {
                        if (arg.Equals("--dev", StringComparison.OrdinalIgnoreCase))
                        {
                            forceDevMode = true;
                            break;
                        }
                    }
                }

                string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
                string parentDir = Directory.GetParent(baseDir) != null ? Directory.GetParent(baseDir).FullName.TrimEnd('\\') : null;

                bool isDevCurrent = forceDevMode &&
                                    File.Exists(Path.Combine(baseDir, "server.php")) &&
                                    Directory.Exists(Path.Combine(baseDir, "public")) &&
                                    (File.Exists(Path.Combine(baseDir, "bin", "php", "php.exe")) || File.Exists(Path.Combine(baseDir, "bin", "php.exe")));

                bool isDevParent = forceDevMode && parentDir != null &&
                                   File.Exists(Path.Combine(parentDir, "server.php")) &&
                                   Directory.Exists(Path.Combine(parentDir, "public")) &&
                                   (File.Exists(Path.Combine(parentDir, "bin", "php", "php.exe")) || File.Exists(Path.Combine(parentDir, "bin", "php.exe")));

                string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string appDir = Path.Combine(localAppData, "GitFlowDesktop");

                if (isDevCurrent)
                {
                    _runtimeDir = baseDir;
                }
                else if (isDevParent)
                {
                    _runtimeDir = parentDir;
                }
                else
                {
                    // Isolated Standalone Mode:
                    // Extract embedded PHP runtime and server files into %LOCALAPPDATA%\GitFlowDesktop\runtime.
                    // This guarantees that switching branches in any repository (including gitflow-hub_4 itself)
                    // will NEVER modify, lock, or delete the running application server files!
                    _runtimeDir = Path.Combine(appDir, "runtime");
                    EnsureRuntimeExtracted(_runtimeDir);
                }

                // 2. Resolve PHP executable
                string phpPath = ResolvePhpPath(_runtimeDir);
                if (string.IsNullOrEmpty(phpPath) || !File.Exists(phpPath))
                {
                    MessageBox.Show(
                        "PHP CLI binary could not be found.\n\nTried location:\n" + (_runtimeDir ?? "Unknown") +
                        "\n\nPlease ensure the executable is intact.",
                        "GitFlow Desktop - Missing Runtime",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                // 3. Locate Microsoft Edge executable
                string edgePath = ResolveEdgePath();
                if (string.IsNullOrEmpty(edgePath))
                {
                    MessageBox.Show(
                        "Microsoft Edge could not be found.\nGitFlow Desktop requires Microsoft Edge for its ultra-lightweight app runtime.",
                        "GitFlow Desktop - Browser Engine Missing",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                // 4. Free up any stale process on port
                KillPortProcess(Port);

                // 5. Start local PHP server in the background (silent, zero console window)
                string publicDir = Path.Combine(_runtimeDir, "public");
                string serverScript = Path.Combine(_runtimeDir, "server.php");
                StartPhpBackend(phpPath, _runtimeDir, publicDir, serverScript);

                // 6. Wait for PHP web server socket
                bool serverReady = WaitForPort(Host, Port, 8000);
                if (!serverReady)
                {
                    MessageBox.Show(
                        "GitFlow Desktop internal server failed to respond on port " + Port + " within timeout.",
                        "Startup Warning",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                }

                // 7. Launch Microsoft Edge in native standalone App Mode
                string appUrl = string.Format("http://{0}:{1}", Host, Port);
                string edgeArgs = string.Format("--app=\"{0}\" --window-size=1280,820", appUrl);

                string hbFile = Path.Combine(Path.GetTempPath(), "gitflow_hb.tmp");
                if (File.Exists(hbFile))
                {
                    try { File.Delete(hbFile); } catch { }
                }

                ProcessStartInfo edgePsi = new ProcessStartInfo
                {
                    FileName = edgePath,
                    Arguments = edgeArgs,
                    UseShellExecute = false
                };

                Process.Start(edgePsi);

                // 8. Robust Lifetime Monitoring:
                // Edge delegates to the system browser and its starter process exits immediately.
                // We monitor the actual top-level GitFlow Desktop window and browser heartbeat,
                // keeping the PHP backend running continuously until the window is truly closed!
                WaitForAppExit(hbFile);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "An unexpected error occurred:\n" + ex.Message,
                    "GitFlow Desktop Error",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
            finally
            {
                TerminateBackend();
            }
        }

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        private static IntPtr FindGitFlowWindow()
        {
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (IsWindowVisible(hWnd))
                {
                    StringBuilder sb = new StringBuilder(256);
                    GetWindowText(hWnd, sb, 256);
                    string title = sb.ToString();
                    if (!string.IsNullOrEmpty(title) &&
                        (title.IndexOf("GitFlow Desktop", StringComparison.OrdinalIgnoreCase) >= 0 ||
                         title.IndexOf("127.0.0.1:8089", StringComparison.OrdinalIgnoreCase) >= 0))
                    {
                        found = hWnd;
                        return false;
                    }
                }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        private static void WaitForAppExit(string heartbeatFile)
        {
            // Initial grace period: wait up to 15 seconds for the window to appear or the first heartbeat
            IntPtr appWindow = IntPtr.Zero;
            int startupWaited = 0;
            while (startupWaited < 15000)
            {
                Thread.Sleep(300);
                startupWaited += 300;

                appWindow = FindGitFlowWindow();
                if (appWindow != IntPtr.Zero || File.Exists(heartbeatFile))
                {
                    break;
                }
            }

            // Main monitoring loop
            while (true)
            {
                Thread.Sleep(1000);

                if (appWindow != IntPtr.Zero)
                {
                    if (!IsWindow(appWindow))
                    {
                        // Window was closed by user
                        break;
                    }
                }
                else
                {
                    appWindow = FindGitFlowWindow();
                }

                // If heartbeat file exists, check freshness (fail-safe for when window title is altered)
                if (File.Exists(heartbeatFile))
                {
                    try
                    {
                        TimeSpan age = DateTime.UtcNow - File.GetLastWriteTimeUtc(heartbeatFile);
                        if (age.TotalSeconds > 7)
                        {
                            // Heartbeat stopped: app window closed
                            break;
                        }
                    }
                    catch { }
                }
            }
        }

        private static void StartPhpBackend(string phpPath, string appDir, string publicDir, string serverScript)
        {
            string arguments = string.Format("-n -S {0}:{1} -t \"{2}\" \"{3}\"", Host, Port, publicDir, serverScript);

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = phpPath,
                Arguments = arguments,
                WorkingDirectory = appDir,
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden
            };

            _phpProcess = Process.Start(psi);
        }

        private static void TerminateBackend()
        {
            if (_phpProcess != null && !_phpProcess.HasExited)
            {
                try
                {
                    _phpProcess.Kill();
                    _phpProcess.WaitForExit(1000);
                }
                catch { }
                finally
                {
                    _phpProcess.Dispose();
                    _phpProcess = null;
                }
            }
        }

        private static void KillPortProcess(int port)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = string.Format("/c for /f \"tokens=5\" %a in ('netstat -aon ^| findstr /R /C:\":{0} \"') do if not \"%a\"==\"0\" taskkill /f /pid %a >nul 2>&1", port),
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                Process proc = Process.Start(psi);
                if (proc != null)
                {
                    proc.WaitForExit(2000);
                }
            }
            catch { }
        }

        private static bool WaitForPort(string host, int port, int timeoutMilliseconds)
        {
            int elapsed = 0;
            while (elapsed < timeoutMilliseconds)
            {
                try
                {
                    using (TcpClient client = new TcpClient())
                    {
                        var result = client.BeginConnect(host, port, null, null);
                        bool success = result.AsyncWaitHandle.WaitOne(200);
                        if (success && client.Connected)
                        {
                            client.EndConnect(result);
                            return true;
                        }
                    }
                }
                catch { }

                Thread.Sleep(100);
                elapsed += 100;
            }
            return false;
        }

        private static void EnsureRuntimeExtracted(string runtimeDir)
        {
            string markerFile = Path.Combine(runtimeDir, ".extracted_version");
            string exePath = Assembly.GetExecutingAssembly().Location;
            string expectedVersion = File.Exists(exePath) ? File.GetLastWriteTimeUtc(exePath).Ticks.ToString() : "v1";

            if (Directory.Exists(runtimeDir) && File.Exists(markerFile))
            {
                try
                {
                    string currentVersion = File.ReadAllText(markerFile).Trim();
                    if (currentVersion == expectedVersion && !string.IsNullOrEmpty(ResolvePhpPath(runtimeDir)))
                    {
                        return; // Cache valid, instant start!
                    }
                }
                catch { }
            }

            if (!Directory.Exists(runtimeDir))
            {
                Directory.CreateDirectory(runtimeDir);
            }

            Assembly assembly = Assembly.GetExecutingAssembly();

            // 1. Extract PHP runtime bundle
            using (Stream phpStream = assembly.GetManifestResourceStream("php_runtime.zip"))
            {
                if (phpStream != null)
                {
                    using (ZipArchive archive = new ZipArchive(phpStream, ZipArchiveMode.Read))
                    {
                        ExtractZipArchive(archive, runtimeDir);
                    }
                }
            }

            // 2. Extract app files (server.php and public/ directory)
            using (Stream appStream = assembly.GetManifestResourceStream("app_bundle.zip"))
            {
                if (appStream != null)
                {
                    using (ZipArchive archive = new ZipArchive(appStream, ZipArchiveMode.Read))
                    {
                        ExtractZipArchive(archive, runtimeDir);
                    }
                }
            }

            try
            {
                File.WriteAllText(markerFile, expectedVersion);
            }
            catch { }
        }

        private static void ExtractZipArchive(ZipArchive archive, string destinationDir)
        {
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name) && (entry.FullName.EndsWith("/") || entry.FullName.EndsWith("\\")))
                {
                    string dirPath = Path.Combine(destinationDir, entry.FullName);
                    if (!Directory.Exists(dirPath))
                    {
                        Directory.CreateDirectory(dirPath);
                    }
                    continue;
                }

                string filePath = Path.Combine(destinationDir, entry.FullName);
                string parentDir = Path.GetDirectoryName(filePath);
                if (!string.IsNullOrEmpty(parentDir) && !Directory.Exists(parentDir))
                {
                    Directory.CreateDirectory(parentDir);
                }

                entry.ExtractToFile(filePath, true);
            }
        }

        private static string ResolvePhpPath(string runtimeDir)
        {
            if (!string.IsNullOrEmpty(runtimeDir))
            {
                string[] localCandidates = new string[]
                {
                    Path.Combine(runtimeDir, @"bin\php\php.exe"),
                    Path.Combine(runtimeDir, @"php\php.exe"),
                    Path.Combine(runtimeDir, @"bin\php.exe"),
                    Path.Combine(runtimeDir, @"php.exe")
                };

                foreach (string path in localCandidates)
                {
                    if (File.Exists(path))
                    {
                        return path;
                    }
                }
            }

            // Fallback: check Laravel Herd default paths
            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string[] herdCandidates = new string[]
            {
                Path.Combine(userProfile, @".config\herd\bin\php84\php.exe"),
                Path.Combine(userProfile, @".config\herd\bin\php83\php.exe"),
                Path.Combine(userProfile, @".config\herd\bin\php82\php.exe"),
                @"C:\tools\php\php.exe",
                @"C:\php\php.exe"
            };

            foreach (string candidate in herdCandidates)
            {
                if (File.Exists(candidate))
                {
                    return candidate;
                }
            }

            // Fallback: check system PATH
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] paths = pathEnv.Split(';');
            foreach (string dir in paths)
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                string exe = Path.Combine(dir.Trim(), "php.exe");
                if (File.Exists(exe))
                {
                    return exe;
                }
            }

            return null;
        }

        private static string ResolveEdgePath()
        {
            string progFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string progFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                Path.Combine(progFilesX86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(progFiles, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(localAppData, @"Microsoft\Edge\Application\msedge.exe")
            };

            foreach (string candidate in candidates)
            {
                if (File.Exists(candidate))
                {
                    return candidate;
                }
            }

            return null;
        }
    }
}

