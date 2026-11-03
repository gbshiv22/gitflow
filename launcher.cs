using System;
using System.Diagnostics;
using System.IO;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

namespace GitFlowDesktop
{
    static class Program
    {
        private const string Host = "127.0.0.1";
        private const int Port = 8089;
        private static Process phpProcess = null;

        [STAThread]
        static void Main()
        {
            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string publicDir = Path.Combine(appDir, "public");
            string serverScript = Path.Combine(appDir, "server.php");

            // 1. Locate PHP executable
            string phpPath = ResolvePhpPath();
            if (string.IsNullOrEmpty(phpPath))
            {
                MessageBox.Show(
                    "PHP executable could not be found.\n\nPlease ensure PHP or Laravel Herd is installed.",
                    "GitFlow Desktop - Missing Runtime",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            // 2. Locate Microsoft Edge executable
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

            // 3. Register cleanup on application exit and domain unload
            AppDomain.CurrentDomain.ProcessExit += (s, e) => TerminateBackend();

            try
            {
                // 4. Start PHP server in the background without console window
                StartPhpBackend(phpPath, appDir, publicDir, serverScript);

                // Wait briefly for the server port to be ready
                WaitForPort(Host, Port, 3000);

                // 5. Launch Microsoft Edge in App Mode
                string appUrl = string.Format("http://{0}:{1}", Host, Port);
                string edgeArgs = string.Format("--app=\"{0}\" --window-size=1280,820", appUrl);

                ProcessStartInfo edgePsi = new ProcessStartInfo
                {
                    FileName = edgePath,
                    Arguments = edgeArgs,
                    UseShellExecute = false
                };

                using (Process edgeProcess = Process.Start(edgePsi))
                {
                    if (edgeProcess != null)
                    {
                        // Wait until the Edge application window is closed by the user
                        edgeProcess.WaitForExit();
                    }
                }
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
                // Cleanly kill the PHP backend process so no orphan sockets remain
                TerminateBackend();
            }
        }

        private static void StartPhpBackend(string phpPath, string appDir, string publicDir, string serverScript)
        {
            // php -n -S 127.0.0.1:8089 -t public server.php
            // Using -n flag bypasses local opcache ASLR issues on Windows while maintaining ultra-fast execution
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

            phpProcess = Process.Start(psi);
        }

        private static void TerminateBackend()
        {
            if (phpProcess != null && !phpProcess.HasExited)
            {
                try
                {
                    phpProcess.Kill();
                    phpProcess.WaitForExit(1000);
                }
                catch
                {
                    // Ignore cleanup exceptions
                }
                finally
                {
                    phpProcess.Dispose();
                    phpProcess = null;
                }
            }
        }

        private static void WaitForPort(string host, int port, int timeoutMilliseconds)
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
                            return;
                        }
                    }
                }
                catch
                {
                    // Port not ready yet
                }

                Thread.Sleep(100);
                elapsed += 100;
            }
        }

        private static string ResolvePhpPath()
        {
            string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

            // Herd common PHP versions
            string[] candidatePaths = new string[]
            {
                Path.Combine(userProfile, @".config\herd\bin\php84\php.exe"),
                Path.Combine(userProfile, @".config\herd\bin\php83\php.exe"),
                Path.Combine(userProfile, @".config\herd\bin\php82\php.exe"),
                @"C:\tools\php\php.exe",
                @"C:\php\php.exe"
            };

            foreach (string candidate in candidatePaths)
            {
                if (File.Exists(candidate))
                {
                    return candidate;
                }
            }

            // Fallback: check PATH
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
