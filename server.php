<?php
/**
 * GitFlow Desktop - Local Router & Git JSON API Server
 * 
 * Serves static assets from /public and provides RESTful endpoints to interact
 * with native Windows Git CLI using proc_open.
 */

// Enable error reporting to error log, not output
ini_set('display_errors', '0');
error_reporting(E_ALL);

$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];
$baseDir = __DIR__;
$publicDir = $baseDir . DIRECTORY_SEPARATOR . 'public';

// CORS & Headers for local API
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Accept');

if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// -------------------------------------------------------------
// 1. Static Asset Serving
// -------------------------------------------------------------
if ($uri === '/' || $uri === '') {
    $targetFile = $publicDir . DIRECTORY_SEPARATOR . 'index.html';
    if (file_exists($targetFile)) {
        serveFile($targetFile, 'text/html');
        exit;
    }
}

// Special alias for favicon and site icon
if ($uri === '/favicon.ico' || $uri === '/gitflow.ico') {
    $iconName = ltrim($uri, '/');
    $targetIcon = $publicDir . DIRECTORY_SEPARATOR . $iconName;
    if (!file_exists($targetIcon)) {
        $targetIcon = $publicDir . DIRECTORY_SEPARATOR . 'gitflow.ico';
    }
    if (!file_exists($targetIcon)) {
        $targetIcon = $baseDir . DIRECTORY_SEPARATOR . 'gitflow.ico';
    }
    if (file_exists($targetIcon)) {
        serveFile($targetIcon, 'image/x-icon');
        exit;
    }
}

// Check if static file exists in public/
$filePath = realpath($publicDir . $uri);
if ($filePath && strpos($filePath, $publicDir) === 0 && is_file($filePath)) {
    $mime = getMimeType($filePath);
    serveFile($filePath, $mime);
    exit;
}

// -------------------------------------------------------------
// 2. Helper Functions
// -------------------------------------------------------------
function jsonResponse($data, $statusCode = 200) {
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function getJsonInput() {
    $raw = file_get_contents('php://input');
    if (empty($raw)) {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function getMimeType($file) {
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    $mimes = [
        'html' => 'text/html',
        'htm'  => 'text/html',
        'css'  => 'text/css',
        'js'   => 'application/javascript',
        'json' => 'application/json',
        'png'  => 'image/png',
        'jpg'  => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'gif'  => 'image/gif',
        'svg'  => 'image/svg+xml',
        'ico'  => 'image/x-icon',
        'woff' => 'font/woff',
        'woff2'=> 'font/woff2',
        'ttf'  => 'font/ttf',
    ];
    return $mimes[$ext] ?? 'application/octet-stream';
}

function serveFile($path, $mime) {
    $isText = (strpos($mime, 'text/') === 0 || $mime === 'application/javascript' || $mime === 'application/json' || $mime === 'image/svg+xml');
    if ($isText) {
        header("Content-Type: {$mime}; charset=utf-8");
    } else {
        header("Content-Type: {$mime}");
    }
    header('Content-Length: ' . filesize($path));
    readfile($path);
}

function runCommand($command, $cwd) {
    if (empty($cwd) || !is_dir($cwd)) {
        $cwd = __DIR__;
    }

    $descriptors = [
        0 => ['pipe', 'r'], // stdin
        1 => ['pipe', 'w'], // stdout
        2 => ['pipe', 'w'], // stderr
    ];

    $process = proc_open($command, $descriptors, $pipes, $cwd, null, ['bypass_shell' => true]);

    if (!is_resource($process)) {
        return ['output' => 'Failed to spawn process.', 'exit_code' => -1];
    }

    fclose($pipes[0]);
    $stdout = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    $stderr = stream_get_contents($pipes[2]);
    fclose($pipes[2]);

    $exitCode = proc_close($process);
    $combinedOutput = rtrim($stdout . ($stderr ? "\n" . $stderr : ''));

    return [
        'output' => $combinedOutput,
        'exit_code' => $exitCode
    ];
}

function getAppConfigPath() {
    $appData = getenv('APPDATA');
    if (!$appData) {
        $appData = sys_get_temp_dir();
    }
    $dir = $appData . DIRECTORY_SEPARATOR . 'GitFlow';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir . DIRECTORY_SEPARATOR . 'config.json';
}

function loadAppConfig() {
    $path = getAppConfigPath();
    if (file_exists($path)) {
        $data = json_decode(file_get_contents($path), true);
        if (is_array($data)) return $data;
    }
    return [];
}

function saveAppConfig($config) {
    $path = getAppConfigPath();
    file_put_contents($path, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
}

function fetchGitHubUser($token) {
    if (empty($token)) return null;

    if (extension_loaded('curl')) {
        $ch = curl_init('https://api.github.com/user');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => [
                'User-Agent: GitFlow-Desktop/1.1',
                'Authorization: Bearer ' . $token,
                'Accept: application/vnd.github+json'
            ],
            CURLOPT_TIMEOUT => 8,
            CURLOPT_SSL_VERIFYPEER => true
        ]);

        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($httpCode === 200 && $response) {
            $data = json_decode($response, true);
            if (is_array($data) && !empty($data['login'])) {
                return $data;
            }
        }
    }

    // Resilient fallback: Native Windows curl.exe (built-in on Windows 10/11)
    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];
    $cmd = 'curl.exe -s -H "User-Agent: GitFlow-Desktop" -H "Authorization: Bearer ' . addslashes($token) . '" -H "Accept: application/vnd.github+json" https://api.github.com/user';
    $process = proc_open($cmd, $descriptors, $pipes, __DIR__, null, ['bypass_shell' => true]);
    if (is_resource($process)) {
        fclose($pipes[0]);
        $stdout = stream_get_contents($pipes[1]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($process);

        if (!empty($stdout)) {
            $data = json_decode(trim($stdout), true);
            if (is_array($data) && !empty($data['login'])) {
                return $data;
            }
        }
    }

    return null;
}

// -------------------------------------------------------------
// 3. API Router
// -------------------------------------------------------------

// POST /api/git (Arbitrary approved CLI command)
if ($uri === '/api/git' && $method === 'POST') {
    $body = getJsonInput();
    $rawCmd = trim($body['command'] ?? '');
    $repoPath = trim($body['repo_path'] ?? '');

    if (empty($rawCmd)) {
        jsonResponse(['error' => 'Command is required.'], 400);
    }

    // Command sanitization: Must start with approved command words
    $allowedPrefixes = ['git', 'dir', 'ls', 'echo', 'touch', 'type', 'cat'];
    $firstWord = strtolower(explode(' ', $rawCmd)[0]);
    if (!in_array($firstWord, $allowedPrefixes, true)) {
        jsonResponse(['error' => "Command '{$firstWord}' is not permitted."], 403);
    }

    $result = runCommand($rawCmd, $repoPath);
    jsonResponse($result);
}

// GET /api/repo-info?path=...
if ($uri === '/api/repo-info' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $rootCheck = runCommand('git rev-parse --show-toplevel', $repoPath);
    if ($rootCheck['exit_code'] !== 0) {
        jsonResponse([
            'is_repo' => false,
            'path' => $repoPath,
            'error' => 'Not a git repository.'
        ]);
    }

    $topLevel = trim($rootCheck['output']);
    $branchCheck = runCommand('git branch --show-current', $topLevel);
    $currentBranch = trim($branchCheck['output']) ?: 'HEAD detached';

    jsonResponse([
        'is_repo' => true,
        'root_path' => str_replace('/', DIRECTORY_SEPARATOR, $topLevel),
        'name' => basename($topLevel),
        'branch' => $currentBranch
    ]);
}

// GET /api/status?path=...
if ($uri === '/api/status' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    // Check porcelain status
    $statusRes = runCommand('git status --porcelain=v1 -u', $repoPath);
    $branchRes = runCommand('git branch --show-current', $repoPath);
    $currentBranch = trim($branchRes['output']) ?: 'HEAD';

    // Check upstream tracking
    $upstreamRes = runCommand('git rev-parse --abbrev-ref @{upstream}', $repoPath);
    $isPublished = ($upstreamRes['exit_code'] === 0 && !empty(trim($upstreamRes['output'])));
    $upstreamBranch = $isPublished ? trim($upstreamRes['output']) : null;

    // Detect remote URL and GitHub web link
    $remoteUrlRes = runCommand('git config --get remote.origin.url', $repoPath);
    $remoteUrl = trim($remoteUrlRes['output'] ?? '');
    $githubUrl = null;
    if (!empty($remoteUrl)) {
        if (preg_match('/github\.com[:\/]([^\/\s]+)\/([^\/\s.]+)(?:\.git)?/i', $remoteUrl, $gm)) {
            $githubUrl = 'https://github.com/' . $gm[1] . '/' . $gm[2];
        }
    }

    // Detect default branch (usually main or master)
    $defaultBranch = 'main';
    $defBranchRes = runCommand('git symbolic-ref refs/remotes/origin/HEAD', $repoPath);
    if ($defBranchRes['exit_code'] === 0 && preg_match('#refs/remotes/origin/([^\s]+)#', $defBranchRes['output'], $dbm)) {
        $defaultBranch = trim($dbm[1]);
    } else {
        $checkMain = runCommand('git show-ref --verify --quiet refs/heads/main', $repoPath);
        if ($checkMain['exit_code'] !== 0) {
            $checkMaster = runCommand('git show-ref --verify --quiet refs/heads/master', $repoPath);
            if ($checkMaster['exit_code'] === 0) {
                $defaultBranch = 'master';
            }
        }
    }

    // Check ahead / behind counts
    $countsRes = runCommand('git rev-list --left-right --count HEAD...@{upstream}', $repoPath);
    $ahead = 0;
    $behind = 0;
    if ($countsRes['exit_code'] === 0 && preg_match('/(\d+)\s+(\d+)/', $countsRes['output'], $m)) {
        $ahead = (int)$m[1];
        $behind = (int)$m[2];
    }

    $lines = preg_split('/\r\n|\r|\n/', $statusRes['output']);
    $files = [];

    foreach ($lines as $line) {
        if (strlen($line) < 2) continue;

        // In porcelain v1, columns 0-1 are status codes, column 2 is space, column 3+ is filePath.
        // Handles cases with or without leading space:
        if (preg_match('/^([MADRCU? ][MADRCU? ])\s+(.*)$/', $line, $m)) {
            $code = $m[1];
            $x = substr($code, 0, 1);
            $y = substr($code, 1, 1);
            $filePath = trim($m[2]);
        } elseif (preg_match('/^([MADRCU?])\s+(.*)$/', $line, $m)) {
            $x = ' ';
            $y = $m[1];
            $code = ' ' . $y;
            $filePath = trim($m[2]);
        } else {
            $x = substr($line, 0, 1);
            $y = substr($line, 1, 1);
            $code = substr($line, 0, 2);
            $filePath = trim(substr($line, 3));
        }

        // If path is wrapped in quotes (e.g. filenames with spaces), unquote
        if (preg_match('/^"(.*)"$/', $filePath, $qm)) {
            $filePath = stripcslashes($qm[1]);
        }

        if (empty($filePath)) continue;

        // Detect if staged
        $isStaged = ($x !== ' ' && $x !== '?');
        $statusType = 'modified';

        if ($x === '?' || $y === '?') {
            $statusType = 'untracked';
        } elseif ($x === 'A' || $y === 'A') {
            $statusType = 'added';
        } elseif ($x === 'D' || $y === 'D') {
            $statusType = 'deleted';
        } elseif ($x === 'R' || $y === 'R') {
            $statusType = 'renamed';
        }

        $files[] = [
            'path' => $filePath,
            'name' => basename(str_replace('\\', '/', $filePath)),
            'status' => $statusType,
            'staged' => $isStaged,
            'code' => $code
        ];
    }

    jsonResponse([
        'branch' => $currentBranch,
        'ahead' => $ahead,
        'behind' => $behind,
        'files' => $files,
        'count' => count($files),
        'remote_url' => $remoteUrl,
        'github_url' => $githubUrl,
        'is_published' => $isPublished,
        'upstream_branch' => $upstreamBranch,
        'default_branch' => $defaultBranch
    ]);
}

// GET /api/diff?path=...&file=...&staged=0|1
if ($uri === '/api/diff' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $file = trim($_GET['file'] ?? '');
    $staged = !empty($_GET['staged']) && $_GET['staged'] !== '0';

    if (empty($repoPath) || empty($file)) {
        jsonResponse(['error' => 'Path and file are required.'], 400);
    }

    $safeFile = escapeshellarg($file);
    $fullPath = $repoPath . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $file);
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));

    // Binary check
    $binaryExts = ['png', 'jpg', 'jpeg', 'gif', 'ico', 'webp', 'bmp', 'pdf', 'zip', 'tar', 'gz', '7z', 'exe', 'dll', 'bin', 'woff', 'woff2', 'ttf', 'eot'];
    $isImage = in_array($ext, ['png', 'jpg', 'jpeg', 'gif', 'ico', 'webp', 'bmp', 'svg'], true);
    $isBinary = in_array($ext, $binaryExts, true);

    if (!$isBinary && file_exists($fullPath) && is_file($fullPath)) {
        $sample = @file_get_contents($fullPath, false, null, 0, 4096);
        if ($sample !== false && strpos($sample, "\0") !== false) {
            $isBinary = true;
        }
    }

    $diffText = '';
    $imageBase64 = null;
    $hideWhitespace = !empty($_GET['hide_whitespace']) && $_GET['hide_whitespace'] !== '0';
    $wsFlag = $hideWhitespace ? " -w --ignore-all-space" : "";

    if ($isImage && file_exists($fullPath) && is_file($fullPath) && filesize($fullPath) < 5 * 1024 * 1024) {
        $mime = ($ext === 'svg') ? 'image/svg+xml' : 'image/' . ($ext === 'jpg' ? 'jpeg' : $ext);
        $raw = @file_get_contents($fullPath);
        if ($raw !== false) {
            $imageBase64 = 'data:' . $mime . ';base64,' . base64_encode($raw);
        }
    }

    if (!$isBinary) {
        if ($staged) {
            $cmd = "git diff --cached{$wsFlag} -- {$safeFile}";
        } else {
            $cmd = "git diff{$wsFlag} -- {$safeFile}";
        }

        $result = runCommand($cmd, $repoPath);
        $diffText = $result['output'];

        // If empty, try the opposite stage mode (in case user changed staging state or both modified)
        if (empty($diffText)) {
            $altCmd = $staged ? "git diff{$wsFlag} -- {$safeFile}" : "git diff --cached{$wsFlag} -- {$safeFile}";
            $altRes = runCommand($altCmd, $repoPath);
            if (!empty($altRes['output'])) {
                $diffText = $altRes['output'];
            }
        }

        // If still empty (e.g. untracked or newly added text file), read file content to generate preview
        if (empty($diffText) && file_exists($fullPath) && is_file($fullPath)) {
            $lines = @file($fullPath, FILE_IGNORE_NEW_LINES);
            if ($lines !== false) {
                $lineCount = count($lines);
                if ($lineCount > 3000) {
                    $diffText = "--- /dev/null\n+++ b/{$file}\n@@ -0,0 +1,{$lineCount} @@\n+ [Large file with {$lineCount} lines - preview truncated to first 500 lines]\n";
                    for ($i = 0; $i < 500; $i++) {
                        $diffText .= "+" . $lines[$i] . "\n";
                    }
                } else {
                    $diffText = "--- /dev/null\n+++ b/{$file}\n@@ -0,0 +1," . count($lines) . " @@\n";
                    foreach ($lines as $l) {
                        $diffText .= "+{$l}\n";
                    }
                }
            }
        }
    }

    $fileContent = null;
    if (!$isBinary) {
        if ($staged) {
            $showCmd = "git show :" . $safeFile;
            $showRes = runCommand($showCmd, $repoPath);
            if ($showRes['exit_code'] === 0 && strlen($showRes['output']) < 10 * 1024 * 1024) {
                $fileContent = $showRes['output'];
            }
        } else {
            if (file_exists($fullPath) && is_file($fullPath) && filesize($fullPath) < 10 * 1024 * 1024) {
                $raw = @file_get_contents($fullPath);
                if ($raw !== false) {
                    $fileContent = $raw;
                }
            }
        }
    }

    jsonResponse([
        'file' => $file,
        'staged' => $staged,
        'diff' => $diffText,
        'file_content' => $fileContent,
        'is_binary' => $isBinary,
        'is_image' => $isImage,
        'image_url' => $imageBase64,
        'ext' => $ext
    ]);
}

// POST /api/discard (discard changes to a single file or all files)
if ($uri === '/api/discard' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $file = trim($body['file'] ?? '');
    $all = !empty($body['all']);

    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    if ($all) {
        $resReset = runCommand("git reset --hard HEAD", $repoPath);
        $resClean = runCommand("git clean -fd", $repoPath);
        jsonResponse([
            'success' => ($resReset['exit_code'] === 0 && $resClean['exit_code'] === 0),
            'output' => trim($resReset['output'] . "\n" . $resClean['output'])
        ]);
        exit;
    }

    if (empty($file)) {
        jsonResponse(['error' => 'File path is required.'], 400);
    }

    $safeFile = escapeshellarg($file);
    $fullPath = $repoPath . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $file);

    // Check if the file is untracked
    $checkUntracked = runCommand("git status --porcelain=v1 -- {$safeFile}", $repoPath);
    $isUntracked = (strpos(trim($checkUntracked['output']), '??') === 0);

    if ($isUntracked) {
        if (is_file($fullPath)) {
            @unlink($fullPath);
        } elseif (is_dir($fullPath)) {
            runCommand("git clean -fd -- {$safeFile}", $repoPath);
        }
        jsonResponse(['success' => true, 'file' => $file, 'untracked' => true]);
        exit;
    }

    // For tracked files: unstage from index, restore working copy, and clean
    runCommand("git reset HEAD -- {$safeFile}", $repoPath);
    $resCheckout = runCommand("git checkout -- {$safeFile}", $repoPath);
    if ($resCheckout['exit_code'] !== 0) {
        runCommand("git restore --staged --worktree -- {$safeFile}", $repoPath);
    }
    runCommand("git clean -f -- {$safeFile}", $repoPath);

    jsonResponse(['success' => true, 'file' => $file]);
    exit;
}

// POST /api/ignore (add file or pattern to .gitignore)
if ($uri === '/api/ignore' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $pattern = trim($body['pattern'] ?? '');

    if (empty($repoPath) || empty($pattern)) {
        jsonResponse(['error' => 'Repository path and pattern are required.'], 400);
    }

    $gitignorePath = $repoPath . DIRECTORY_SEPARATOR . '.gitignore';
    $currentContent = file_exists($gitignorePath) ? file_get_contents($gitignorePath) : '';
    
    $lines = explode("\n", $currentContent);
    $alreadyExists = false;
    foreach ($lines as $line) {
        if (trim($line) === $pattern) {
            $alreadyExists = true;
            break;
        }
    }

    if (!$alreadyExists) {
        $newContent = rtrim($currentContent, "\r\n");
        $newContent .= ($newContent ? "\n" : "") . $pattern . "\n";
        file_put_contents($gitignorePath, $newContent);
    }

    jsonResponse(['success' => true, 'pattern' => $pattern]);
    exit;
}

// POST /api/stage
if ($uri === '/api/stage' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $files = $body['files'] ?? []; // Array of relative file paths
    $stage = $body['stage'] ?? true; // true = add, false = unstage
    $all = !empty($body['all']);

    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    if ($all) {
        if ($stage) {
            $cmd = 'git add -A';
        } else {
            $cmd = 'git restore --staged .';
        }
    } else {
        if (empty($files) || !is_array($files)) {
            jsonResponse(['error' => 'Files array is required.'], 400);
        }
        $escapedFiles = implode(' ', array_map('escapeshellarg', $files));
        if ($stage) {
            $cmd = "git add -- {$escapedFiles}";
        } else {
            $cmd = "git restore --staged -- {$escapedFiles}";
        }
    }

    $result = runCommand($cmd, $repoPath);
    jsonResponse($result);
}

// POST /api/commit
if ($uri === '/api/commit' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $summary = trim($body['summary'] ?? '');
    $description = trim($body['description'] ?? '');

    if (empty($repoPath) || empty($summary)) {
        jsonResponse(['error' => 'Repository path and commit summary are required.'], 400);
    }

    $fullMessage = $summary;
    if (!empty($description)) {
        $fullMessage .= "\n\n" . $description;
    }

    // Write message to a temporary file to avoid shell escaping issues with quotes & newlines
    $tempMsgFile = tempnam(sys_get_temp_dir(), 'gf_msg_');
    file_put_contents($tempMsgFile, $fullMessage);

    $cmd = 'git commit -F ' . escapeshellarg($tempMsgFile);
    $result = runCommand($cmd, $repoPath);

    if (file_exists($tempMsgFile)) {
        @unlink($tempMsgFile);
    }

    jsonResponse($result);
}

// GET /api/commit/last?path=...
if ($uri === '/api/commit/last' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    $res = runCommand('git log -n 1 --pretty=format:"%h%x1f%cr%x1f%s%x1f%b"', $repoPath);
    if ($res['exit_code'] === 0 && !empty($res['output'])) {
        $parts = explode("\x1f", trim($res['output']));
        jsonResponse([
            'has_commit' => true,
            'hash' => $parts[0] ?? '',
            'time_ago' => $parts[1] ?? '',
            'summary' => $parts[2] ?? '',
            'description' => $parts[3] ?? ''
        ]);
    } else {
        jsonResponse(['has_commit' => false]);
    }
    exit;
}

// POST /api/commit/undo
if ($uri === '/api/commit/undo' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    // Get last commit info first to return message
    $lastRes = runCommand('git log -n 1 --pretty=format:"%s%x1f%b"', $repoPath);
    $summary = '';
    $description = '';
    if ($lastRes['exit_code'] === 0 && !empty($lastRes['output'])) {
        $parts = explode("\x1f", trim($lastRes['output']));
        $summary = $parts[0] ?? '';
        $description = trim($parts[1] ?? '');
    }

    // Soft reset moves HEAD back 1 commit while leaving changes in the index / working tree
    $resetRes = runCommand('git reset --soft HEAD~1', $repoPath);
    if ($resetRes['exit_code'] !== 0) {
        jsonResponse(['error' => 'Unable to undo commit: ' . $resetRes['output']], 400);
    }

    jsonResponse([
        'success' => true,
        'summary' => $summary,
        'description' => $description
    ]);
    exit;
}

// GET /api/branches?path=...
if ($uri === '/api/branches' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $currentRes = runCommand('git branch --show-current', $repoPath);
    $current = trim($currentRes['output']) ?: 'HEAD';

    // Detect default branch (main or master)
    $defaultBranch = 'main';
    $defBranchRes = runCommand('git symbolic-ref refs/remotes/origin/HEAD', $repoPath);
    if ($defBranchRes['exit_code'] === 0 && preg_match('#refs/remotes/origin/([^\s]+)#', $defBranchRes['output'], $dbm)) {
        $defaultBranch = trim($dbm[1]);
    } else {
        $checkMain = runCommand('git show-ref --verify --quiet refs/heads/main', $repoPath);
        if ($checkMain['exit_code'] !== 0) {
            $checkMaster = runCommand('git show-ref --verify --quiet refs/heads/master', $repoPath);
            if ($checkMaster['exit_code'] === 0) {
                $defaultBranch = 'master';
            }
        }
    }

    // Query all branches with last committer date relative & unix timestamp
    $refRes = runCommand('git for-each-ref --sort=-committerdate --format="%(refname:short)|%(committerdate:relative)|%(committerdate:raw)" refs/heads/ refs/remotes/origin/', $repoPath);
    $lines = array_filter(preg_split('/\r\n|\r|\n/', $refRes['output']));

    $allBranches = [];
    $seen = [];
    $defaultObj = null;
    $recentBranches = [];
    $otherBranches = [];

    foreach ($lines as $line) {
        $parts = explode('|', $line);
        if (count($parts) < 2) continue;
        $name = trim($parts[0]);
        $relativeDate = trim($parts[1]);
        $rawDate = trim($parts[2] ?? '');
        $timestamp = (int)explode(' ', $rawDate)[0];

        // Filter out HEAD symref and raw remote name
        if ($name === 'origin' || strpos($name, 'origin/HEAD') !== false) {
            continue;
        }

        if (isset($seen[$name])) continue;
        $seen[$name] = true;

        $isRemote = (strpos($name, 'origin/') === 0 || strpos($name, 'remotes/') === 0);
        $isCurrent = ($name === $current);
        $isDefault = ($name === $defaultBranch);

        $branchObj = [
            'name' => $name,
            'relative_date' => $relativeDate,
            'timestamp' => $timestamp,
            'is_remote' => $isRemote,
            'is_current' => $isCurrent,
            'is_default' => $isDefault
        ];

        $allBranches[] = $branchObj;

        if ($isDefault && !$isRemote && !$defaultObj) {
            $defaultObj = $branchObj;
        }
    }

    // Partition local branches into Default, Recent (top 5), and Other
    $localBranches = array_filter($allBranches, function($b) { return !$b['is_remote']; });
    $remoteBranches = array_filter($allBranches, function($b) { return $b['is_remote']; });

    foreach ($localBranches as $b) {
        if ($b['is_default']) continue;
        if (count($recentBranches) < 5) {
            $recentBranches[] = $b;
        } else {
            $otherBranches[] = $b;
        }
    }

    // Append remote branches to Other
    foreach ($remoteBranches as $b) {
        $otherBranches[] = $b;
    }

    jsonResponse([
        'current' => $current,
        'default_branch_name' => $defaultBranch,
        'default_branch' => $defaultObj,
        'recent' => array_values($recentBranches),
        'other' => array_values($otherBranches),
        'all' => array_values($allBranches)
    ]);
}

// POST /api/branch (create or switch branch)
if ($uri === '/api/branch' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $branchName = trim($body['branch'] ?? '');
    $create = !empty($body['create']);
    $strategy = strtolower(trim($body['strategy'] ?? 'direct')); // direct, leave, bring
    $currentBranch = trim($body['current_branch'] ?? '');

    if (empty($repoPath) || empty($branchName)) {
        jsonResponse(['error' => 'Path and branch name are required.'], 400);
    }

    $safeBranch = escapeshellarg($branchName);

    // Strategy 1: Leave changes on current branch (Stash on current branch)
    if ($strategy === 'leave') {
        $branchTag = $currentBranch ? $currentBranch : 'branch';
        $safeMsg = escapeshellarg("On {$branchTag}: GitFlow stash");
        $stashRes = runCommand("git stash push -u -m {$safeMsg}", $repoPath);
        if ($stashRes['exit_code'] !== 0) {
            jsonResponse([
                'exit_code' => $stashRes['exit_code'],
                'output' => $stashRes['output'],
                'error' => 'Failed to stash changes: ' . $stashRes['output']
            ], 400);
        }

        $cmd = $create ? "git checkout -b {$safeBranch}" : "git checkout {$safeBranch}";
        $checkoutRes = runCommand($cmd, $repoPath);
        if ($checkoutRes['exit_code'] !== 0) {
            // Rollback: restore stash on current branch so work is not lost
            runCommand("git stash pop", $repoPath);
            jsonResponse([
                'exit_code' => $checkoutRes['exit_code'],
                'output' => $checkoutRes['output'],
                'error' => 'Could not checkout branch: ' . $checkoutRes['output']
            ], 400);
        }

        jsonResponse([
            'exit_code' => 0,
            'output' => "Switched to branch {$branchName}.\nYour in-progress changes were stashed on {$branchTag}.",
            'stashed' => true
        ]);
    }

    // Strategy 2: Bring changes to target branch (Carry changes over)
    if ($strategy === 'bring') {
        $safeMsg = escapeshellarg("GitFlow temporary bring stash: " . time());
        $stashRes = runCommand("git stash push -u -m {$safeMsg}", $repoPath);
        if ($stashRes['exit_code'] !== 0) {
            jsonResponse([
                'exit_code' => $stashRes['exit_code'],
                'output' => $stashRes['output'],
                'error' => 'Failed to prepare changes before branch switch: ' . $stashRes['output']
            ], 400);
        }

        $cmd = $create ? "git checkout -b {$safeBranch}" : "git checkout {$safeBranch}";
        $checkoutRes = runCommand($cmd, $repoPath);
        if ($checkoutRes['exit_code'] !== 0) {
            // Rollback: restore stash on current branch
            runCommand("git stash pop", $repoPath);
            jsonResponse([
                'exit_code' => $checkoutRes['exit_code'],
                'output' => $checkoutRes['output'],
                'error' => 'Could not checkout target branch: ' . $checkoutRes['output']
            ], 400);
        }

        // Apply stashed changes on the new branch
        $popRes = runCommand("git stash pop", $repoPath);
        $hasConflicts = ($popRes['exit_code'] !== 0);

        jsonResponse([
            'exit_code' => 0,
            'output' => $hasConflicts 
                ? "Switched to {$branchName}, but some changes have merge conflicts:\n" . $popRes['output']
                : "Switched to {$branchName} and carried over in-progress changes.",
            'conflicts' => $hasConflicts
        ]);
    }

    // Default: Direct checkout
    $cmd = $create ? "git checkout -b {$safeBranch}" : "git checkout {$safeBranch}";
    $result = runCommand($cmd, $repoPath);

    // Detect if git aborted because of uncommitted changes
    if ($result['exit_code'] !== 0) {
        $out = $result['output'];
        if (stripos($out, 'overwritten by checkout') !== false || stripos($out, 'commit your changes or stash them') !== false) {
            $result['has_uncommitted_conflict'] = true;
        }
    }

    jsonResponse($result);
}

// GET /api/stash?path=...&branch=...
if ($uri === '/api/stash' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $branch = trim($_GET['branch'] ?? '');
    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    $res = runCommand("git stash list", $repoPath);
    $stashes = [];
    if ($res['exit_code'] === 0 && !empty($res['output'])) {
        $lines = explode("\n", trim($res['output']));
        foreach ($lines as $line) {
            $line = trim($line);
            if (empty($line)) continue;
            // Format: stash@{0}: On main: GitFlow stash
            if (preg_match('/^(stash@\{(\d+)\}):\s*(.*)$/', $line, $m)) {
                $ref = $m[1];
                $idx = (int)$m[2];
                $msg = $m[3];
                $stashBranch = '';
                if (preg_match('/(?:On|WIP on)\s+([^:]+):/i', $msg, $bm)) {
                    $stashBranch = trim($bm[1]);
                }
                $stashes[] = [
                    'ref' => $ref,
                    'index' => $idx,
                    'message' => $msg,
                    'branch' => $stashBranch
                ];
            }
        }
    }

    $branchStash = null;
    if ($branch) {
        foreach ($stashes as $s) {
            if ($s['branch'] === $branch) {
                $branchStash = $s;
                break;
            }
        }
    }

    jsonResponse([
        'stashes' => $stashes,
        'branch_stash' => $branchStash
    ]);
}

// POST /api/stash/restore
if ($uri === '/api/stash/restore' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $ref = trim($body['ref'] ?? 'stash@{0}');
    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    $safeRef = escapeshellarg($ref);
    $res = runCommand("git stash pop {$safeRef}", $repoPath);
    jsonResponse($res);
}

// POST /api/stash/discard
if ($uri === '/api/stash/discard' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $ref = trim($body['ref'] ?? 'stash@{0}');
    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    $safeRef = escapeshellarg($ref);
    $res = runCommand("git stash drop {$safeRef}", $repoPath);
    jsonResponse($res);
}

// POST /api/sync (fetch, pull, push)
if ($uri === '/api/sync' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $action = strtolower(trim($body['action'] ?? 'fetch')); // fetch, pull, push

    if (empty($repoPath)) {
        jsonResponse(['error' => 'Repository path is required.'], 400);
    }

    $validActions = ['fetch', 'pull', 'push'];
    if (!in_array($action, $validActions, true)) {
        jsonResponse(['error' => 'Invalid sync action.'], 400);
    }

    $cmd = "git {$action}";
    $result = runCommand($cmd, $repoPath);
    jsonResponse($result);
}

// GET /api/history?path=...
if ($uri === '/api/history' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $limit = (int)($_GET['limit'] ?? 100);
    if ($limit <= 0 || $limit > 500) $limit = 100;

    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    // Determine unpushed commit hashes if upstream exists
    $unpushedHashes = [];
    $unpushedRes = runCommand('git log @{u}..HEAD --pretty=format:"%H"', $repoPath);
    if ($unpushedRes['exit_code'] === 0 && !empty($unpushedRes['output'])) {
        $unpushedHashes = array_filter(array_map('trim', explode("\n", $unpushedRes['output'])));
    }

    // Format: Hash%x1fShortHash%x1fParents%x1fDecorations%x1fAuthor%x1fEmail%x1fDateIso%x1fDateRelative%x1fSubject%x1fBody%x1e
    $format = '%H%x1f%h%x1f%p%x1f%d%x1f%an%x1f%ae%x1f%ad%x1f%cr%x1f%s%x1f%b%x1e';
    $cmd = "git log -n {$limit} --date=iso --pretty=format:\"{$format}\"";
    $result = runCommand($cmd, $repoPath);

    $commits = [];
    if ($result['exit_code'] === 0 && !empty($result['output'])) {
        $rawRecords = explode("\x1e", $result['output']);
        foreach ($rawRecords as $record) {
            $record = trim($record);
            if (empty($record)) continue;
            $parts = explode("\x1f", $record);
            if (count($parts) >= 10) {
                $hash = trim($parts[0]);
                $shortHash = trim($parts[1]);
                $rawParents = trim($parts[2]);
                $rawRefs = trim($parts[3]);
                $body = trim($parts[9]);

                $parents = array_values(array_filter(explode(' ', $rawParents)));

                // Parse refs / branch tags from %d (e.g. " (HEAD -> main, origin/main)")
                $refs = [];
                $cleanRefs = trim($rawRefs, " ()\r\n\t");
                if (!empty($cleanRefs)) {
                    $refItems = explode(',', $cleanRefs);
                    foreach ($refItems as $r) {
                        $r = trim($r);
                        if (empty($r)) continue;
                        $isHead = false;
                        if (strpos($r, 'HEAD -> ') === 0) {
                            $isHead = true;
                            $r = substr($r, 8);
                        }
                        $type = 'branch';
                        if (strpos($r, 'tag: ') === 0) {
                            $type = 'tag';
                            $r = substr($r, 5);
                        } elseif (strpos($r, 'origin/') === 0 || strpos($r, 'upstream/') === 0) {
                            $type = 'remote';
                        }
                        $refs[] = [
                            'name' => $r,
                            'type' => $type,
                            'is_head' => $isHead
                        ];
                    }
                }

                // Parse co-authors from Co-authored-by: trailers
                $coAuthors = [];
                if (preg_match_all('/Co-authored-by:\s*([^\r\n<]+)/i', $body, $coMatches)) {
                    foreach ($coMatches[1] as $cName) {
                        $cleanCName = trim($cName);
                        if ($cleanCName) {
                            $coAuthors[] = $cleanCName;
                        }
                    }
                }

                $commits[] = [
                    'hash' => $hash,
                    'short_hash' => $shortHash,
                    'parents' => $parents,
                    'refs' => $refs,
                    'author' => trim($parts[4]),
                    'email' => trim($parts[5]),
                    'date_iso' => trim($parts[6]),
                    'date_rel' => trim($parts[7]),
                    'summary' => trim($parts[8]),
                    'body' => $body,
                    'co_authors' => array_values(array_unique($coAuthors)),
                    'is_unpushed' => in_array($hash, $unpushedHashes, true)
                ];
            }
        }
    }

    jsonResponse([
        'commits' => $commits,
        'count' => count($commits)
    ]);
}

// GET /api/commit-details?path=...&hash=...
if ($uri === '/api/commit-details' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $hash = trim($_GET['hash'] ?? 'HEAD');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    // Basic commit header & body info
    $format = '%H%x1f%h%x1f%an%x1f%ae%x1f%ad%x1f%cr%x1f%s%x1f%b%x1f%P';
    $safeHash = escapeshellarg($hash);
    $headerRes = runCommand("git show {$safeHash} --no-patch --date=iso --pretty=format:\"{$format}\"", $repoPath);
    
    $info = [
        'hash' => $hash,
        'short_hash' => substr($hash, 0, 7),
        'author' => '',
        'email' => '',
        'date_iso' => '',
        'date_rel' => '',
        'summary' => '',
        'body' => '',
        'parents' => [],
        'co_authors' => []
    ];

    if ($headerRes['exit_code'] === 0 && !empty($headerRes['output'])) {
        $p = explode("\x1f", $headerRes['output']);
        if (count($p) >= 9) {
            $info['hash'] = trim($p[0]);
            $info['short_hash'] = trim($p[1]);
            $info['author'] = trim($p[2]);
            $info['email'] = trim($p[3]);
            $info['date_iso'] = trim($p[4]);
            $info['date_rel'] = trim($p[5]);
            $info['summary'] = trim($p[6]);
            $info['body'] = trim($p[7]);
            $info['parents'] = array_filter(explode(' ', trim($p[8])));

            // Co-authors
            if (preg_match_all('/Co-authored-by:\s*([^\r\n<]+)/i', $info['body'], $coMatches)) {
                foreach ($coMatches[1] as $cName) {
                    $clean = trim($cName);
                    if ($clean) $info['co_authors'][] = $clean;
                }
            }
        }
    }

    // Numstat: additions deletions filename
    $numstatRes = runCommand("git show {$safeHash} --numstat --format=\"\"", $repoPath);
    // Name-status: Status\tFilename
    $nameStatusRes = runCommand("git show {$safeHash} --name-status --format=\"\"", $repoPath);

    $statusMap = [];
    if ($nameStatusRes['exit_code'] === 0) {
        $lines = explode("\n", trim($nameStatusRes['output']));
        foreach ($lines as $line) {
            $parts = preg_split('/\t+/', trim($line));
            if (count($parts) >= 2) {
                $st = trim($parts[0]);
                // In renames, target file is parts[2]
                $f = count($parts) >= 3 ? trim($parts[2]) : trim($parts[1]);
                $statusMap[$f] = $st;
            }
        }
    }

    $files = [];
    $totalAdd = 0;
    $totalDel = 0;

    if ($numstatRes['exit_code'] === 0) {
        $lines = explode("\n", trim($numstatRes['output']));
        foreach ($lines as $line) {
            $line = trim($line);
            if (empty($line)) continue;
            $parts = preg_split('/\t+/', $line, 3);
            if (count($parts) >= 3) {
                $add = is_numeric($parts[0]) ? (int)$parts[0] : 0;
                $del = is_numeric($parts[1]) ? (int)$parts[1] : 0;
                $filePath = trim($parts[2]);

                $totalAdd += $add;
                $totalDel += $del;

                $stCode = $statusMap[$filePath] ?? 'M';
                $statusLabel = 'modified';
                if (str_starts_with($stCode, 'A')) $statusLabel = 'added';
                elseif (str_starts_with($stCode, 'D')) $statusLabel = 'deleted';
                elseif (str_starts_with($stCode, 'R')) $statusLabel = 'renamed';

                $files[] = [
                    'path' => $filePath,
                    'status' => $statusLabel,
                    'status_code' => $stCode,
                    'added' => $add,
                    'deleted' => $del
                ];
            }
        }
    }

    jsonResponse([
        'commit' => $info,
        'total_added' => $totalAdd,
        'total_deleted' => $totalDel,
        'files' => $files
    ]);
}

// GET /api/commit-diff?path=...&hash=...&file=...
if ($uri === '/api/commit-diff' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $hash = trim($_GET['hash'] ?? 'HEAD');
    $file = trim($_GET['file'] ?? '');
    $hideWhitespace = !empty($_GET['hide_whitespace']) && $_GET['hide_whitespace'] !== 'false';

    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $safeHash = escapeshellarg($hash);
    $wsFlag = $hideWhitespace ? ' -w' : '';

    if (!empty($file)) {
        $safeFile = escapeshellarg($file);
        $cmd = "git show {$safeHash}{$wsFlag} -- {$safeFile}";
    } else {
        $cmd = "git show {$safeHash}{$wsFlag}";
    }

    $diffRes = runCommand($cmd, $repoPath);
    $fileContent = null;

    if (!empty($file) && $diffRes['exit_code'] === 0) {
        $safeFile = escapeshellarg($file);
        $showCmd = "git show {$safeHash}:{$safeFile}";
        $showRes = runCommand($showCmd, $repoPath);
        if ($showRes['exit_code'] === 0 && strlen($showRes['output']) < 10 * 1024 * 1024) {
            $fileContent = $showRes['output'];
        }
    }

    jsonResponse([
        'diff' => $diffRes['output'],
        'file_content' => $fileContent,
        'exit_code' => $diffRes['exit_code']
    ]);
}

// GET /api/user?path=...
if ($uri === '/api/user' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $globalName = trim(runCommand('git config --global user.name', $repoPath)['output']);
    $globalEmail = trim(runCommand('git config --global user.email', $repoPath)['output']);
    $localName = trim(runCommand('git config --local user.name', $repoPath)['output']);
    $localEmail = trim(runCommand('git config --local user.email', $repoPath)['output']);

    $config = loadAppConfig();
    $githubUser = $config['github_user'] ?? null;

    jsonResponse([
        'git' => [
            'name' => $localName ?: $globalName,
            'email' => $localEmail ?: $globalEmail,
            'global_name' => $globalName,
            'global_email' => $globalEmail,
            'local_name' => $localName,
            'local_email' => $localEmail,
            'has_local' => !empty($localName) || !empty($localEmail)
        ],
        'github' => $githubUser,
        'is_signed_in' => !empty($githubUser)
    ]);
}

// POST /api/auth/github
if ($uri === '/api/auth/github' && $method === 'POST') {
    $body = getJsonInput();
    $token = trim($body['token'] ?? '');

    if (empty($token)) {
        jsonResponse(['error' => 'Personal Access Token is required.'], 400);
    }

    $userData = fetchGitHubUser($token);
    if (!$userData || empty($userData['login'])) {
        jsonResponse([
            'error' => 'Authentication failed. Please verify your Personal Access Token has repo and user scopes.'
        ], 401);
    }

    $config = loadAppConfig();
    $config['github_token'] = $token;
    $config['github_user'] = [
        'login' => $userData['login'] ?? '',
        'name' => $userData['name'] ?? $userData['login'] ?? '',
        'email' => $userData['email'] ?? '',
        'avatar_url' => $userData['avatar_url'] ?? '',
        'html_url' => $userData['html_url'] ?? '',
        'bio' => $userData['bio'] ?? '',
        'public_repos' => $userData['public_repos'] ?? 0,
        'signed_in_at' => date('Y-m-d H:i:s')
    ];
    saveAppConfig($config);

    jsonResponse([
        'success' => true,
        'user' => $config['github_user']
    ]);
}

// POST /api/auth/signout
if ($uri === '/api/auth/signout' && $method === 'POST') {
    $config = loadAppConfig();
    unset($config['github_token'], $config['github_user']);
    saveAppConfig($config);

    jsonResponse(['success' => true]);
}

// GET /api/config?path=...
if ($uri === '/api/config' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $globalName = trim(runCommand('git config --global user.name', $repoPath)['output']);
    $globalEmail = trim(runCommand('git config --global user.email', $repoPath)['output']);
    $localName = trim(runCommand('git config --local user.name', $repoPath)['output']);
    $localEmail = trim(runCommand('git config --local user.email', $repoPath)['output']);
    $defaultBranch = trim(runCommand('git config --global init.defaultBranch', $repoPath)['output']) ?: 'main';
    $coreEditor = trim(runCommand('git config --global core.editor', $repoPath)['output']);

    $config = loadAppConfig();
    $uiSettings = $config['settings'] ?? [
        'theme' => 'dark',
        'external_editor' => 'vscode',
        'auto_fetch' => true,
        'confirm_discard' => true
    ];

    jsonResponse([
        'global_name' => $globalName,
        'global_email' => $globalEmail,
        'local_name' => $localName,
        'local_email' => $localEmail,
        'default_branch' => $defaultBranch,
        'core_editor' => $coreEditor,
        'settings' => $uiSettings
    ]);
}

// POST /api/config
if ($uri === '/api/config' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    // Update global git config
    if (isset($body['global_name'])) {
        $val = trim($body['global_name']);
        runCommand('git config --global user.name ' . escapeshellarg($val), $repoPath);
    }
    if (isset($body['global_email'])) {
        $val = trim($body['global_email']);
        runCommand('git config --global user.email ' . escapeshellarg($val), $repoPath);
    }
    if (isset($body['default_branch'])) {
        $val = trim($body['default_branch']);
        if (!empty($val)) {
            runCommand('git config --global init.defaultBranch ' . escapeshellarg($val), $repoPath);
        }
    }
    if (isset($body['core_editor'])) {
        $val = trim($body['core_editor']);
        if (!empty($val)) {
            runCommand('git config --global core.editor ' . escapeshellarg($val), $repoPath);
        }
    }

    // Update local repo git config if requested
    if (!empty($repoPath)) {
        if (isset($body['local_name'])) {
            $val = trim($body['local_name']);
            if ($val !== '') {
                runCommand('git config --local user.name ' . escapeshellarg($val), $repoPath);
            } else {
                runCommand('git config --local --unset user.name', $repoPath);
            }
        }
        if (isset($body['local_email'])) {
            $val = trim($body['local_email']);
            if ($val !== '') {
                runCommand('git config --local user.email ' . escapeshellarg($val), $repoPath);
            } else {
                runCommand('git config --local --unset user.email', $repoPath);
            }
        }
    }

    // Update UI settings
    if (isset($body['settings']) && is_array($body['settings'])) {
        $config = loadAppConfig();
        $config['settings'] = array_merge($config['settings'] ?? [], $body['settings']);
        saveAppConfig($config);
    }

    jsonResponse(['success' => true]);
}

// GET /api/remotes?path=...
if ($uri === '/api/remotes' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    $res = runCommand('git remote -v', $repoPath);
    $remotes = [];

    if ($res['exit_code'] === 0 && !empty($res['output'])) {
        $lines = explode("\n", $res['output']);
        foreach ($lines as $line) {
            if (preg_match('/^([^\s]+)\s+([^\s]+)\s+\((fetch|push)\)$/', trim($line), $m)) {
                $remotes[] = [
                    'name' => $m[1],
                    'url' => $m[2],
                    'type' => $m[3]
                ];
            }
        }
    }

    jsonResponse(['remotes' => $remotes]);
}

// POST /api/remotes
if ($uri === '/api/remotes' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $action = $body['action'] ?? 'set-url'; // set-url, add, remove
    $name = trim($body['name'] ?? 'origin');
    $url = trim($body['url'] ?? '');

    if (empty($repoPath)) {
        jsonResponse(['error' => 'Path is required.'], 400);
    }

    if ($action === 'set-url') {
        if (empty($url)) jsonResponse(['error' => 'Remote URL is required.'], 400);
        $cmd = "git remote set-url " . escapeshellarg($name) . " " . escapeshellarg($url);
    } elseif ($action === 'add') {
        if (empty($url)) jsonResponse(['error' => 'Remote URL is required.'], 400);
        $cmd = "git remote add " . escapeshellarg($name) . " " . escapeshellarg($url);
    } elseif ($action === 'remove') {
        $cmd = "git remote remove " . escapeshellarg($name);
    } else {
        jsonResponse(['error' => 'Invalid action.'], 400);
    }

    $res = runCommand($cmd, $repoPath);
    jsonResponse($res);
}

// GET /api/pull-request/preview?path=...&base=...&head=...
if ($uri === '/api/pull-request/preview' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $base = trim($_GET['base'] ?? 'main');
    $head = trim($_GET['head'] ?? '');

    if (empty($repoPath)) {
        $repoPath = __DIR__;
    }

    if (empty($head)) {
        $branchCheck = runCommand('git branch --show-current', $repoPath);
        $head = trim($branchCheck['output']) ?: 'HEAD';
    }

    // Number of commits between base and head
    $revCountRes = runCommand("git rev-list --count {$base}...{$head}", $repoPath);
    $commitCount = ($revCountRes['exit_code'] === 0) ? (int)trim($revCountRes['output']) : 0;

    // Check mergeability (merge-tree simulates 3-way merge without touching worktree)
    $mergeable = true;
    $mergeTreeRes = runCommand("git merge-tree {$base} {$head}", $repoPath);
    if ($mergeTreeRes['exit_code'] === 0 && strpos($mergeTreeRes['output'], 'changed in both') !== false) {
        $mergeable = false;
    }

    // Get list of changed files with additions/deletions and status
    $numstatRes = runCommand("git diff --numstat {$base}...{$head}", $repoPath);
    $nameStatusRes = runCommand("git diff --name-status {$base}...{$head}", $repoPath);

    $statusMap = [];
    foreach (preg_split('/\r\n|\r|\n/', $nameStatusRes['output']) as $line) {
        $line = trim($line);
        if (empty($line)) continue;
        $parts = preg_split('/\s+/', $line, 2);
        if (count($parts) >= 2) {
            $code = $parts[0][0];
            $filePath = $parts[1];
            $type = 'modified';
            if ($code === 'A') $type = 'added';
            elseif ($code === 'D') $type = 'deleted';
            elseif ($code === 'R') $type = 'renamed';
            $statusMap[$filePath] = $type;
        }
    }

    $files = [];
    $totalAdded = 0;
    $totalDeleted = 0;

    foreach (preg_split('/\r\n|\r|\n/', $numstatRes['output']) as $line) {
        $line = trim($line);
        if (empty($line)) continue;
        $parts = preg_split('/\s+/', $line, 3);
        if (count($parts) >= 3) {
            $added = ($parts[0] === '-') ? 0 : (int)$parts[0];
            $deleted = ($parts[1] === '-') ? 0 : (int)$parts[1];
            $filePath = $parts[2];
            $totalAdded += $added;
            $totalDeleted += $deleted;

            $files[] = [
                'path' => $filePath,
                'name' => basename(str_replace('\\', '/', $filePath)),
                'status' => $statusMap[$filePath] ?? 'modified',
                'added' => $added,
                'deleted' => $deleted
            ];
        }
    }

    // All available branches to pick base from
    $branchesRes = runCommand('git for-each-ref --format="%(refname:short)" refs/heads/', $repoPath);
    $localBranches = array_filter(array_map('trim', preg_split('/\r\n|\r|\n/', $branchesRes['output'])));

    jsonResponse([
        'base' => $base,
        'head' => $head,
        'commit_count' => $commitCount,
        'files' => $files,
        'file_count' => count($files),
        'added_lines' => $totalAdded,
        'deleted_lines' => $totalDeleted,
        'mergeable' => $mergeable,
        'branches' => array_values($localBranches)
    ]);
}

// GET /api/pull-request/file-diff?path=...&base=...&head=...&file=...
if ($uri === '/api/pull-request/file-diff' && $method === 'GET') {
    $repoPath = trim($_GET['path'] ?? '');
    $base = trim($_GET['base'] ?? 'main');
    $head = trim($_GET['head'] ?? 'HEAD');
    $file = trim($_GET['file'] ?? '');

    if (empty($repoPath)) $repoPath = __DIR__;
    if (empty($file)) jsonResponse(['error' => 'File required.'], 400);

    $safeFile = escapeshellarg($file);
    $diffRes = runCommand("git diff {$base}...{$head} -- {$safeFile}", $repoPath);
    $diffText = $diffRes['output'];

    $hunks = [];
    $lines = preg_split('/\r\n|\r|\n/', $diffText);
    $currentHunk = null;
    $oldLine = 0;
    $newLine = 0;

    foreach ($lines as $line) {
        if (preg_match('/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/', $line, $matches)) {
            if ($currentHunk) {
                $hunks[] = $currentHunk;
            }
            $oldLine = (int)$matches[1];
            $newLine = (int)$matches[2];
            $currentHunk = [
                'header' => $line,
                'lines' => []
            ];
        } elseif ($currentHunk) {
            $type = 'normal';
            $oldNum = null;
            $newNum = null;

            if (strpos($line, '+') === 0 && strpos($line, '+++') !== 0) {
                $type = 'add';
                $newNum = $newLine++;
            } elseif (strpos($line, '-') === 0 && strpos($line, '---') !== 0) {
                $type = 'del';
                $oldNum = $oldLine++;
            } elseif (strpos($line, '\\') === 0) {
                $type = 'comment';
            } else {
                $oldNum = $oldLine++;
                $newNum = $newLine++;
            }

            $currentHunk['lines'][] = [
                'type' => $type,
                'old_line' => $oldNum,
                'new_line' => $newNum,
                'content' => $line
            ];
        }
    }
    if ($currentHunk) {
        $hunks[] = $currentHunk;
    }

    jsonResponse([
        'file' => $file,
        'hunks' => $hunks,
        'raw' => $diffText
    ]);
}

// POST /api/open-external
if ($uri === '/api/open-external' && $method === 'POST') {
    $body = getJsonInput();
    $repoPath = trim($body['path'] ?? '');
    $target = $body['target'] ?? 'explorer'; // explorer, vscode

    if (empty($repoPath) || !is_dir($repoPath)) {
        $repoPath = __DIR__;
    }

    if ($target === 'explorer') {
        pclose(popen('start "" explorer.exe ' . escapeshellarg($repoPath), 'r'));
    } elseif ($target === 'vscode') {
        pclose(popen('code ' . escapeshellarg($repoPath), 'r'));
    } elseif ($target === 'github' || $target === 'browser') {
        $url = trim($body['url'] ?? '');
        if (!empty($url)) {
            pclose(popen('start "" ' . escapeshellarg($url), 'r'));
        }
    }

    jsonResponse(['success' => true]);
}

// GET /api/heartbeat (keeps launcher alive while UI is open)
if ($uri === '/api/heartbeat') {
    $hbFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'gitflow_hb.tmp';
    @touch($hbFile);
    jsonResponse(['ok' => true]);
}

// Fallback 404
jsonResponse(['error' => 'Endpoint not found.'], 404);

