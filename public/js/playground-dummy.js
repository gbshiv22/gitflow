/**
 * GitFlow Desktop - In-Memory Dummy Git Playground & Learning Lab
 * 
 * Safe, zero-disk simulated Git state machine with 5 guided levels.
 * Consumes 0 MB RAM until lazy-loaded on demand.
 */

class PlaygroundLab {
  constructor() {
    this.isLoaded = false;
    this.currentLevel = 0;
    this.levels = [
      {
        id: 1,
        title: "Level 1: Initializing a Repository",
        description: "Every Git journey begins with initializing a new workspace. Turn this empty directory into a tracked Git repository.",
        goal: "git init",
        check: (cmd, state) => cmd === 'git init' && state.initialized
      },
      {
        id: 2,
        title: "Level 2: Inspecting Repository Status",
        description: "You've added some starter files (`index.html`, `style.css`). Inspect which files are untracked and see your working tree state.",
        goal: "git status",
        check: (cmd) => cmd === 'git status'
      },
      {
        id: 3,
        title: "Level 3: Staging Changes",
        description: "Git uses an intermediate staging area before creating a commit. Stage all pending files so they are ready to be snapshotted.",
        goal: "git add .",
        check: (cmd, state) => (cmd === 'git add .' || cmd.startsWith('git add ')) && state.staged.length > 0
      },
      {
        id: 4,
        title: "Level 4: Creating Your First Commit",
        description: "Store your staged snapshot permanently into history with a descriptive message.",
        goal: 'git commit -m "Initial commit"',
        check: (cmd, state) => cmd.startsWith('git commit') && state.commits.length > 0
      },
      {
        id: 5,
        title: "Level 5: Creating an Isolated Feature Branch",
        description: "Branches let you develop new features safely without disrupting `main`. Create and switch to a branch called `feature`.",
        goal: "git branch feature (or git checkout -b feature)",
        check: (cmd, state) => state.branches.includes('feature')
      }
    ];

    this.resetState();
  }

  resetState() {
    this.state = {
      initialized: false,
      workingTree: ['index.html', 'style.css'],
      staged: [],
      commits: [],
      branches: ['main'],
      currentBranch: 'main'
    };
    this.currentLevel = 0;
  }

  async lazyInit() {
    if (this.isLoaded) return;

    const container = document.getElementById('playgroundContainer');
    if (!container) return;

    try {
      const res = await fetch('/playground.html');
      const html = await res.text();
      container.innerHTML = html;
      this.isLoaded = true;

      this.bindElements();
      this.renderLevelGuide();
    } catch (err) {
      container.innerHTML = `<div class="p-3 text-danger">Failed to load playground template: ${err.message}</div>`;
    }
  }

  bindElements() {
    this.outputEl = document.getElementById('playgroundTerminalOutput');
    this.inputEl = document.getElementById('playgroundInput');
    this.badgeEl = document.getElementById('labLevelBadge');
    this.titleEl = document.getElementById('labLevelTitle');
    this.descEl = document.getElementById('labLevelDescription');
    this.goalEl = document.getElementById('labTaskTarget');
    this.feedbackEl = document.getElementById('labFeedbackAlert');
    this.btnReset = document.getElementById('btnResetLab');

    if (this.btnReset) {
      this.btnReset.addEventListener('click', () => {
        this.resetState();
        this.outputEl.innerHTML = `
          <div class="text-success">Sandbox reset to initial state.</div>
          <div class="text-muted">Type "help" for a list of simulated commands.</div>
        `;
        this.renderLevelGuide();
      });
    }

    if (this.inputEl) {
      this.inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const cmd = this.inputEl.value.trim();
          this.inputEl.value = '';
          if (cmd) {
            this.handleCommand(cmd);
          }
        }
      });
    }
  }

  renderLevelGuide() {
    if (!this.isLoaded) return;
    const current = this.levels[this.currentLevel];
    if (!current) {
      this.titleEl.innerHTML = `<svg class="octicon text-success me-1" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"></path></svg> All Levels Completed!`;
      this.descEl.textContent = 'Congratulations! You mastered basic Git operations (init, status, staging, commits, branches) in the safe learning lab.';
      this.goalEl.textContent = 'Status: Complete';
      this.badgeEl.textContent = 'Mastered';
      this.badgeEl.className = 'badge bg-success';
      return;
    }

    this.badgeEl.textContent = `Level ${current.id} of ${this.levels.length}`;
    this.titleEl.textContent = current.title;
    this.descEl.textContent = current.description;
    this.goalEl.innerHTML = `Goal: <code>${current.goal}</code>`;
    this.feedbackEl.style.display = 'none';
  }

  handleCommand(cmd) {
    this.appendOutput(`<div class="text-muted"><span class="text-success">sandbox$</span> ${this.escapeHtml(cmd)}</div>`);

    let response = '';
    const parts = cmd.split(' ');
    const mainCmd = parts[0];
    const subCmd = parts[1];

    if (cmd === 'clear') {
      this.outputEl.innerHTML = '';
      return;
    }

    if (cmd === 'help') {
      response = `
        <div class="text-info">Supported Sandbox Commands:</div>
        <div>• git init</div>
        <div>• git status</div>
        <div>• git add &lt;file&gt; / git add .</div>
        <div>• git commit -m "&lt;message&gt;"</div>
        <div>• git branch &lt;name&gt;</div>
        <div>• git checkout &lt;branch&gt; / git checkout -b &lt;branch&gt;</div>
        <div>• git log</div>
        <div>• clear</div>
      `;
      this.appendOutput(response);
      return;
    }

    if (mainCmd !== 'git') {
      this.appendOutput(`<div class="text-danger">'${this.escapeHtml(cmd)}' is not recognized. In this sandbox, type git commands or 'help'.</div>`);
      return;
    }

    // Process Git Simulated Subcommands
    switch (subCmd) {
      case 'init':
        this.state.initialized = true;
        response = '<div class="text-light">Initialized empty Git repository in /sandbox/.git/</div>';
        break;

      case 'status':
        if (!this.state.initialized) {
          response = '<div class="text-danger">fatal: not a git repository (or any of the parent directories): .git</div>';
          break;
        }
        let statusHtml = `<div>On branch ${this.state.currentBranch}</div>`;
        if (this.state.commits.length === 0) {
          statusHtml += '<div class="text-muted">No commits yet</div>';
        }
        if (this.state.staged.length > 0) {
          statusHtml += '<div class="text-success">Changes to be committed:</div>';
          this.state.staged.forEach(f => {
            statusHtml += `<div class="text-success ps-3">new file:   ${f}</div>`;
          });
        }
        const untracked = this.state.workingTree.filter(f => !this.state.staged.includes(f));
        if (untracked.length > 0) {
          statusHtml += '<div class="text-danger">Untracked files:</div>';
          untracked.forEach(f => {
            statusHtml += `<div class="text-danger ps-3">${f}</div>`;
          });
        }
        if (this.state.staged.length === 0 && untracked.length === 0) {
          statusHtml += '<div>nothing to commit, working tree clean</div>';
        }
        response = statusHtml;
        break;

      case 'add':
        if (!this.state.initialized) {
          response = '<div class="text-danger">fatal: not a git repository</div>';
          break;
        }
        const target = parts[2];
        if (target === '.' || target === '-A') {
          this.state.staged = [...this.state.workingTree];
          response = '<div class="text-muted">Staged all working tree files.</div>';
        } else if (this.state.workingTree.includes(target)) {
          if (!this.state.staged.includes(target)) {
            this.state.staged.push(target);
          }
          response = `<div class="text-muted">Staged '${target}'.</div>`;
        } else {
          response = `<div class="text-danger">fatal: pathspec '${target}' did not match any files</div>`;
        }
        break;

      case 'commit':
        if (!this.state.initialized) {
          response = '<div class="text-danger">fatal: not a git repository</div>';
          break;
        }
        if (this.state.staged.length === 0) {
          response = '<div>nothing to commit, working tree clean</div>';
          break;
        }
        const msgMatch = cmd.match(/-m\s+["'](.*?)["']/);
        const commitMsg = msgMatch ? msgMatch[1] : 'Snapshot update';
        const fakeHash = Math.random().toString(16).substring(2, 9);
        this.state.commits.push({
          hash: fakeHash,
          msg: commitMsg,
          files: [...this.state.staged]
        });
        const fileCount = this.state.staged.length;
        this.state.staged = [];
        response = `<div>[${this.state.currentBranch} ${fakeHash}] ${this.escapeHtml(commitMsg)}<br>&nbsp;${fileCount} file(s) changed</div>`;
        break;

      case 'branch':
        if (!this.state.initialized) {
          response = '<div class="text-danger">fatal: not a git repository</div>';
          break;
        }
        const newBranch = parts[2];
        if (!newBranch) {
          let bHtml = '';
          this.state.branches.forEach(b => {
            const isCur = b === this.state.currentBranch;
            bHtml += `<div class="${isCur ? 'text-success' : 'text-light'}">${isCur ? '* ' : '  '}${b}</div>`;
          });
          response = bHtml;
        } else {
          if (!this.state.branches.includes(newBranch)) {
            this.state.branches.push(newBranch);
            response = `<div class="text-muted">Created branch '${newBranch}'.</div>`;
          } else {
            response = `<div class="text-danger">fatal: a branch named '${newBranch}' already exists</div>`;
          }
        }
        break;

      case 'checkout':
        if (!this.state.initialized) {
          response = '<div class="text-danger">fatal: not a git repository</div>';
          break;
        }
        if (parts[2] === '-b' && parts[3]) {
          const bName = parts[3];
          if (!this.state.branches.includes(bName)) {
            this.state.branches.push(bName);
          }
          this.state.currentBranch = bName;
          response = `<div class="text-light">Switched to a new branch '${bName}'</div>`;
        } else if (parts[2]) {
          const bName = parts[2];
          if (this.state.branches.includes(bName)) {
            this.state.currentBranch = bName;
            response = `<div class="text-light">Switched to branch '${bName}'</div>`;
          } else {
            response = `<div class="text-danger">error: pathspec '${bName}' did not match any file(s) known to git</div>`;
          }
        }
        break;

      case 'log':
        if (!this.state.initialized || this.state.commits.length === 0) {
          response = '<div class="text-danger">fatal: your current branch does not have any commits yet</div>';
          break;
        }
        let logHtml = '';
        [...this.state.commits].reverse().forEach(c => {
          logHtml += `
            <div class="mb-1">
              <span class="text-warning">commit ${c.hash}</span><br>
              <span class="text-muted">Author: Student &lt;student@gitflow.lab&gt;</span><br>
              <span class="ps-3 text-light">${this.escapeHtml(c.msg)}</span>
            </div>
          `;
        });
        response = logHtml;
        break;

      default:
        response = `<div class="text-danger">git: '${subCmd}' is not a recognized git command in this sandbox.</div>`;
    }

    this.appendOutput(response);
    this.checkLevelProgress(cmd);
  }

  checkLevelProgress(cmd) {
    const current = this.levels[this.currentLevel];
    if (!current) return;

    if (current.check(cmd, this.state)) {
      this.feedbackEl.className = 'alert alert-success py-1 px-2 small mb-0 d-flex align-items-center gap-1';
      this.feedbackEl.innerHTML = `<svg class="octicon text-success flex-shrink-0" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"></path></svg> Correct! Completed ${current.title}`;
      this.feedbackEl.style.display = 'flex';

      setTimeout(() => {
        this.currentLevel++;
        this.renderLevelGuide();
      }, 1200);
    }
  }

  appendOutput(html) {
    if (!this.outputEl) return;
    this.outputEl.innerHTML += html;
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

window.playgroundLab = new PlaygroundLab();
