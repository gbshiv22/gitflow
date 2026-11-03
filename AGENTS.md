# AGENTS.md — GitFlow Desktop & Git Learning Lab (Project 4 of 12)

## Project Overview
GitFlow Desktop is an ultra-lightweight, zero-bloat standalone Windows desktop alternative to GitHub Desktop that includes an on-demand, toggleable interactive Git Playground (both simulated dummy sandbox mode and real CLI terminal).

---

## 1. Core Architecture & Strict Constraints

1. **Zero Electron / Zero Node.js Build Runtime:**
   - The desktop runtime MUST use a compiled C# launcher (~100 KB) built with Windows built-in csc.exe (C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe).
   - The launcher launches Microsoft Edge in application mode (msedge.exe --app=http://127.0.0.1:8089) to reuse the operating system's built-in browser engine (RAM footprint must stay around 40–60 MB, NOT 600MB+ like Electron).
   - The launcher starts a local backend server (php -S 127.0.0.1:8089) silently with no visible console window, and cleanly terminates the process when the Edge app window closes.

2. **Zero-Build Vanilla Frontend:**
   - Technology Stack: Pure Vanilla HTML5, CSS3, JavaScript (ES6+), and Bootstrap 5 (vendored locally, zero npm/Vite/Webpack build tools, zero CDN dependency for offline execution).
   - Use vendored xterm.js and xterm.css for terminal emulation.
   - High performance, no aggressive polling or continuous disk indexing (no file-watcher locks on folders like 
ode_modules or endor). Git checks should only run on window focus or explicit manual refresh.

3. **Modular & Toggleable Features (Resource Isolation):**
   - Primary Focus: Fast, reliable GitHub Desktop alternative GUI.
   - Secondary Feature (Optional): Git Playground (Dummy Sandbox + Real CLI Terminal).
   - The Playground must be lazy-loaded on demand (as a slide-up drawer or modal view) so it consumes 0 MB RAM when idle or unused.
   - A setting toggle ("Enable Learning Lab / Playground") should control its visibility in the UI.

---

## 2. Directory Layout & File Responsibilities

`	ext
gitflow-hub_4/
├── build.bat                  # Compiles launcher.cs into GitFlow.exe using built-in csc.exe (< 1 sec)
├── launcher.cs                # C# launcher that starts server.php and opens msedge.exe --app
├── server.php                 # Local router & JSON API to execute native Windows git CLI commands
├── README.md                  # Project overview, problem statement, and features
├── AGENTS.md                  # Strict architecture and implementation rules for AI agents
└── public/
    ├── index.html             # Main 3-pane GitHub Desktop layout + drawer container
    ├── playground.html        # Lazy-loaded template for the interactive Git playground
    ├── css/
    │   ├── bootstrap.min.css  # Local vendored Bootstrap 5
    │   ├── xterm.min.css      # Local vendored Xterm CSS
    │   └── app.css            # Dark mode UI, diff colors, and layout styling
    ├── js/
    │   ├── xterm.min.js       # Local vendored Xterm JS
    │   ├── git-gui.js         # Core GUI logic: diffs, staging, commits, branches, sync
    │   ├── terminal-real.js   # Real Git CLI terminal runner communicating with server.php
    │   └── playground-dummy.js# In-browser simulated Git state machine & tutorial steps
`

---

## 3. Detailed Component Implementation Guidelines

### A. Launcher & Build (launcher.cs & uild.bat)
- uild.bat:
  - Locate csc.exe in %SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe.
  - Compile launcher.cs using /target:winexe /optimize+ /platform:x64 into GitFlow.exe in under 1 second.
- launcher.cs:
  - Spawns background process: php -S 127.0.0.1:8089 -t public server.php without showing a command prompt window (CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden).
  - Resolves PHP executable from local bundle, Herd (%USERPROFILE%\.config\herd\bin\php84\php.exe), or system PATH.
  - Launches msedge.exe --app=http://127.0.0.1:8089 --window-size=1280,820.
  - Ensures cleanup on process exit: cleanly terminates the PHP backend child process so no orphan sockets remain on port 8089.

### B. Local Backend API (server.php)
- Must serve static files from /public directly if the requested file exists.
- Provides a secure JSON endpoint POST /api/git:
  - Accepts: { "command": "git ...", "repo_path": "C:\\path\\to\\repo" }
  - Sanitization: Validates that commands begin with approved binaries (git, ls, dir, 	ouch, echo).
  - Execution: Uses proc_open to execute native git.exe in the specified directory, returning { "output": "...", "exit_code": 0 }.
- Specific API routes for fast status parsing:
  - GET /api/status?path=...: Returns JSON array of changed files and staging status parsed from git status --porcelain=v1 -u.
  - GET /api/diff?path=...&file=...&staged=0|1: Returns raw diff output for the selected file.
  - POST /api/commit: Accepts summary and description, executes git commit -m "...".
  - POST /api/sync: Handles git fetch, git pull, and git push.
  - GET /api/branches?path=...: Returns local/remote branch list and current HEAD.

### C. Primary GUI: GitHub Desktop Replacement (public/index.html & public/js/git-gui.js)
- 3-pane dark-themed interface:
  - **Top Bar**:
    - Active Repository selector (recent repos dropdown + "Open local repository" browse button).
    - Current Branch selector (dropdown with quick switch and "+ New Branch" modal).
    - Sync actions: Fetch, Pull (count), and Push (count).
    - Toggle buttons: Terminal (Ctrl + \) and 🎓 Learning Lab.
  - **Left Panel (Changes & Staging)**:
    - List of modified, added, untracked, and deleted files with checkboxes.
    - Master checkbox to "Stage All" / "Unstage All".
    - Commit box at the bottom: Title input (required), Description textarea (optional), and "Commit to [branch]" button (Ctrl + Enter shortcut).
  - **Right Panel (Fast Diff Viewer & History)**:
    - Tabs for "Changes (Diff)" and "History (Commit Log)".
    - Unified diff viewer displaying line numbers and colored syntax highlighting (+ green, - red).
    - Virtual scrolling or chunked diff rendering so large files/lockfiles do not lock up the interface.

### D. Embedded Terminal & Playground Module
Slide-up drawer at the bottom with two toggle tabs:
- **Tab 1: Real CLI Terminal (public/js/terminal-real.js)**:
  - Embedded Xterm.js instance bound to the currently selected local repository.
  - Forwards input commands to POST /api/git and streams stdout/stderr back into the terminal.
  - Full keyboard navigation, history recall (Up/Down arrows), and ANSI color support.
- **Tab 2: Dummy Playground (public/js/playground-dummy.js)**:
  - Completely safe in-memory simulator (zero disk modification, no Git required).
  - Step-by-step guided levels (e.g., Level 1: git init, Level 2: git status, Level 3: git add ., Level 4: git commit -m "...", Level 5: git branch feature).
  - State engine tracking virtual commits, staged files, and branches.
  - Clear feedback display showing whether the user succeeded or made an error.

---

## 4. Implementation Steps Order
1. Generate uild.bat and launcher.cs ensuring clean process management.
2. Build server.php to handle static asset routing and Git command execution via proc_open.
3. Create the responsive 3-pane layout in public/index.html with modern dark styling in public/css/app.css and local vendored assets.
4. Implement public/js/git-gui.js to manage file staging, diff rendering, commits, branches, and repo switching.
5. Implement public/js/terminal-real.js and public/js/playground-dummy.js inside the slide-up drawer with lazy-loading logic.
6. Provide clear instructions on how to test the app using uild.bat or by running php -S 127.0.0.1:8089 -t public server.php directly.
