# GitFlow Desktop & Git Learning Lab (Project 4 of 12)

> **Ultra-Lightweight GitHub Desktop Alternative & Interactive Learning Lab for Windows**  
> A blazing-fast, zero-bloat standalone desktop client designed as a high-performance alternative to GitHub Desktop. Uses ~40�60 MB RAM (never freezes your PC), handles daily Git workflows (stage, diff, commit, branch, sync) with sub-second responsiveness, and includes an on-demand, toggleable interactive Git Playground (both simulated dummy mode and real CLI terminal).

---

## 1. Why This Exists (The Problem with GitHub Desktop)

> 📖 **Quick Start & User Guide:** For simple, beginner-friendly instructions on running in browser, using the `.exe`, customizing, and creating new builds, see **[HOW_TO_USE.md](HOW_TO_USE.md)**.

Official GitHub Desktop is built on Electron and Chromium:
- **Resource Heavy**: Consumes 500 MB to 1.2 GB of RAM and runs 4 to 6 background processes.
- **Laptop Freezes & File Locking**: Aggressive disk indexing locks folders (like 
ode_modules or endor), causing system spikes and disk stalls.
- **Large Diffs Freeze UI**: Rendering large diffs or lockfiles locks up the interface.
- **Slow Multi-Repo Navigation**: Switching between repositories takes seconds of loading.

**GitFlow Desktop solves this completely**:
- Uses **zero Electron / zero Node.js runtime** � packaged as a single portable .exe running in native Windows Edge --app mode reusing the built-in browser engine.
- Consumes **under 60 MB RAM**, opens in < 0.5s, and runs on-demand native git CLI commands without continuous disk locking.
- Fast, virtualized diff renderer that never chokes on large changes.
- **Modular & Resource-Isolated Playground**: The interactive Learning Lab is lazy-loaded on demand (consumes 0 MB RAM when idle or hidden).

---

## 2. Directory Structure

```text
gitflow/
+-- build.bat                  # Compiles launcher.cs into dist\GitFlow.exe (< 2 sec)
+-- start.bat                  # Instant local development launcher (starts PHP + Edge app)
+-- launcher.cs                # C# launcher with dual Dev/Standalone modes and embedded runtime
+-- server.php                 # Local router & JSON API to execute native Windows git CLI commands
+-- gitflow.ico                # Application window & executable icon
+-- bin/
�   +-- php/                   # Portable, zero-dependency PHP runtime (cli, ext dlls)
+-- build/
�   +-- php_runtime.zip        # Cached portable PHP runtime bundle (embedded in .exe)
�   +-- app_bundle.zip         # Packaged frontend & backend code bundle (embedded in .exe)
+-- dist/
�   +-- GitFlow.exe            # 100% self-contained standalone executable for distribution
+-- README.md                  # Complete project documentation and specifications
+-- HOW_TO_USE.md              # Simple, beginner-friendly guide to run, customize & build
+-- AGENTS.md                  # Comprehensive AI agent instructions and architectural rules
+-- public/
    +-- index.html             # Main 3-pane GitHub Desktop layout + drawer container
    +-- playground.html        # Lazy-loaded template for the interactive Git playground
    +-- css/
    �   +-- bootstrap.min.css  # Local vendored Bootstrap 5 (zero CDN)
    �   +-- xterm.min.css      # Local vendored Xterm CSS
    �   +-- app.css            # Dark mode UI, diff colors, and layout styling
    +-- js/
        +-- xterm.min.js       # Local vendored Xterm JS
        +-- addon-fit.js       # Fit addon for Xterm responsive resizing
        +-- git-gui.js         # Core GUI logic: diffs, staging, commits, branches, sync
        +-- terminal-real.js   # Real Git CLI terminal runner communicating with server.php
        +-- playground-dummy.js# In-browser simulated Git state machine & tutorial steps
```

---

## 3. Core Component Requirements

### A. Launcher & Build (launcher.cs & uild.bat)
- **uild.bat**:
  - Locates csc.exe in the .NET Framework directory (C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe).
  - Compiles launcher.cs using /target:winexe into GitFlow.exe in under 1 second.
- **launcher.cs**:
  - Spawns background process: php -S 127.0.0.1:8089 -t public server.php without showing a command prompt window (CreateNoWindow = true).
  - Launches msedge.exe --app=http://127.0.0.1:8089 --window-size=1280,820.
  - Listens for window close and safely terminates the PHP backend process.

### B. Local Backend API (server.php)
- Serves static files from /public and provides a secure JSON endpoint POST /api/git:
  - Accepts: { "command": "git ...", "repo_path": "C:\\path\\to\\repo" }
  - Sanitization: Validates that commands begin with approved binaries (git, ls, dir, 	ouch, echo).
  - Execution: Uses proc_open to execute native git.exe in the specified directory, returning { "output": "...", "exit_code": 0 }.
- Specific API routes for fast status parsing:
  - GET /api/status?path=...: Returns JSON array of changed files and staging status parsed from git status --porcelain=v1 -u.
  - GET /api/diff?path=...&file=...&staged=0|1: Returns raw diff output for the selected file.
  - POST /api/commit: Accepts summary and description, executes git commit -m "...".
  - POST /api/sync: Handles git fetch, git pull, and git push.
  - GET /api/branches?path=...: Returns local/remote branch list and current HEAD.

### C. Primary GUI: GitHub Desktop Replacement (index.html & git-gui.js)
- **Top Bar**:
  - Active Repository selector (recent repos dropdown + "Open local repository" browse button).
  - Current Branch selector (dropdown with quick switch and "+ New Branch" modal).
  - Sync actions: Fetch, Pull (count), and Push (count).
  - Toggle buttons: Terminal (Ctrl + \) and ?? Learning Lab.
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
- **Tab 1: Real CLI Terminal (	erminal-real.js)**:
  - Embedded Xterm.js instance bound to the currently selected local repository.
  - Forwards input commands to POST /api/git and streams stdout/stderr back into the terminal.
  - Full keyboard navigation, history recall (Up/Down arrows), and ANSI color support.
- **Tab 2: Dummy Playground (playground-dummy.js)**:
  - Completely safe in-memory simulator (zero disk modification, no Git required).
  - Step-by-step guided levels (e.g., Level 1: git init, Level 2: git status, Level 3: git add ., Level 4: git commit -m "...", Level 5: git branch feature).
  - State engine tracking virtual commits, staged files, and branches.
  - Clear feedback display showing whether the user succeeded or made an error.
