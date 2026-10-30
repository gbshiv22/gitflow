# AGENTS.md — GitFlow Hub (Project 4 of 12)

## Project Overview
GitFlow Hub is a local desktop dashboard designed to monitor and execute batch Git operations across dozens of local developer repositories.

## Target Architecture & Guidelines for AI Agents
1. **Packaging**: Single standalone .exe built via uild.bat using csc.exe and Launcher.cs.
2. **Git Interaction**:
   - Use non-interactive git commands (git --no-pager status -s, git branch -vv, git fetch --dry-run).
   - Never execute destructive commands (git reset --hard, git push --force) during batch runs.
   - Isolate repository scans concurrently for fast multi-repo polling.
3. **Caching**:
   - Cache repository metadata in SQLite to enable instant startup, refreshing repository states in the background.
4. **UI Design Philosophy**:
   - Filterable table with status chips: Dirty (Yellow), Clean (Green), Behind Origin (Blue), Ahead (Purple).
