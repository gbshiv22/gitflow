# GitFlow Hub (Project 4 of 12)

> **Multi-Repository Batch Manager for Windows**  
> A central command deck to monitor git statuses, sync changes, and run batch operations across dozens of repositories without manually changing directories in the terminal.

## Problem It Solves
Working across multiple repositories (services, libraries, frontends, backends) requires tedious manual checking of branch states, unpushed commits, and stale branches across separate terminal windows.

## Key Features
- **Multi-Repo Scanner**: Point to any parent directory (e.g. C:\Users\A\Herd) to discover all Git repositories automatically.
- **Status Overview Grid**: High-level table displaying Active Branch, Uncommitted Changes count (staged/unstaged), Commits Ahead/Behind Origin, and Last Commit Date.
- **Batch Sync Operations**: "Fetch All", "Pull All Clean Repositories", and "Stash & Rebase" with real-time progress indicators.
- **Branch Switcher & Cleaner**: Quickly switch branches across repositories and identify/prune local branches already merged into main.
- **1-Click Launchers**: Open any repository in VS Code, Terminal, or on GitHub with one click.

## Architecture
- Standalone portable .exe opening in Edge --app mode.
- Local backend executing git CLI commands with SQLite caching for lightning-fast status retrieval.
- uild.bat workflow compiling in seconds.
