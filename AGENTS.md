# AGENTS.md — GitFlow Hub (Project 4 of 12)

## Project Overview
GitFlow Hub is an ultra-lightweight, zero-bloat standalone Windows desktop alternative to GitHub Desktop. It provides the core GUI features of GitHub Desktop (file staging, diff viewer, commit box, branch management, sync) without Electron or heavy resource consumption.

## Target Architecture & Guidelines for AI Agents

### 1. Packaging & Runtime Philosophy
- **Zero Electron / Zero Node.js runtime**: The application must run as a single standalone Windows executable (GitFlowHub.exe) compiled via Windows built-in csc.exe using Launcher.cs.
- **UI Shell**: Launches Microsoft Edge in standalone desktop application mode (msedge.exe --app=http://127.0.0.1:<PORT>).
- **Fast Build Script (uild.bat)**: Must compile the entire executable in under 2 seconds.
- **Resource Footprint Target**: Total memory usage should remain below 60 MB RAM. Zero background file locking on working tree directories.

### 2. User Interface Design & Layout (GitHub Desktop Style)
- **Three-Pane / Two-Pane Split Layout**:
  - **Top Navigation Bar**: Active Repository selector, Current Branch selector, Pull/Push sync indicators with commit counts, Fetch button, Settings.
  - **Left Sidebar**: 
    - Changes tab (list of staged/unstaged files with checkboxes, status badges: [M] modified, [A] added, [D] deleted, [?] untracked).
    - Bottom commit box: Summary input, Description textarea, and prominent "Commit to <branch>" button (shortcut: Ctrl+Enter).
    - History tab: Searchable list of recent commits with author and relative time.
  - **Main Area**: 
    - High-performance unified or split diff viewer with line numbers and syntax coloring (+ green, - red).
    - Large diff safety: Truncate diffs exceeding 2,000 lines with a "Load more lines" button to ensure the UI never freezes.
- **Dark Theme**: Modern developer-oriented dark theme with zero external CDN dependencies (bundle all CSS/SVGs directly).

### 3. Git Command Execution & Engine
- **Command Invocation**:
  - Execute native Windows git.exe with non-interactive flags (e.g. git --no-pager ...).
  - Common commands:
    - Status: git status --porcelain=v1 -b
    - Staging: git add <file>, git reset HEAD <file>, git add -A
    - Diffs: git diff --cached (for staged files), git diff (for unstaged files), git diff <sha>^! (for history)
    - Commit: git commit -m "summary" -m "description"
    - Sync: git fetch, git push origin <branch>, git pull --ff-only
    - Branches: git branch -a, git checkout <branch>, git checkout -b <new-branch>
    - History: git log -n 50 --pretty=format:"%H|%h|%an|%ar|%s"
- **Safety Constraints**:
  - Never execute destructive commands like git reset --hard or git clean -fd without explicit user confirmation dialogs.
  - Wrap network operations (fetch, pull, push) with reasonable timeouts and clear error reporting for authentication/network failures.
  - Support SSH and HTTPS Git credentials via the system Git Credential Manager (wincred).

### 4. Multi-Repo Capabilities
- Detect repositories in parent directories (e.g. C:\Users\A\Herd) automatically.
- Provide instant repository switching with cached metadata in local SQLite or in-memory state.
