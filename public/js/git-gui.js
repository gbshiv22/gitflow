/**
 * GitFlow Desktop - Core GUI Logic
 * 
 * Manages repository status, branch switching, staging, diff rendering,
 * commits, and sync operations.
 */

class GitGui {
  constructor() {
    this.currentRepo = localStorage.getItem('gitflow_active_repo') || '';
    this.currentBranch = 'main';
    this.selectedFile = null;
    this.files = [];
    this.branches = { local: [], remote: [] };
    this.isDrawerOpen = false;
    this.activeDrawerTab = 'terminal';
    this.dockPosition = localStorage.getItem('gitflow_drawer_dock') || 'bottom'; // 'bottom', 'right', 'fullscreen'
    this.drawerHeight = parseInt(localStorage.getItem('gitflow_drawer_height') || '320', 10);
    this.drawerWidth = parseInt(localStorage.getItem('gitflow_drawer_width') || '520', 10);
    this.previousDockBeforeFullscreen = this.dockPosition === 'fullscreen' ? 'bottom' : this.dockPosition;

    this.initElements();
    this.bindEvents();
    this.setupResizer();
    this.applyDockLayout();
    this.loadInitialRepo();
  }

  initElements() {
    this.dom = {
      workspace: document.getElementById('appWorkspace'),
      repoDropdownBtn: document.getElementById('repoDropdownBtn'),
      currentRepoName: document.getElementById('currentRepoName'),
      currentRepoPathDisplay: document.getElementById('currentRepoPathDisplay'),
      btnOpenLocalRepo: document.getElementById('btnOpenLocalRepo'),
      branchDropdownBtn: document.getElementById('branchDropdownBtn'),
      currentBranchName: document.getElementById('currentBranchName'),
      branchListItems: document.getElementById('branchListItems'),
      btnNewBranchModal: document.getElementById('btnNewBranchModal'),
      newBranchModal: document.getElementById('newBranchModal'),
      newBranchNameInput: document.getElementById('newBranchNameInput'),
      btnSubmitNewBranch: document.getElementById('btnSubmitNewBranch'),
      btnRefreshStatus: document.getElementById('btnRefreshStatus'),
      btnSyncFetch: document.getElementById('btnSyncFetch'),
      btnSyncPull: document.getElementById('btnSyncPull'),
      btnSyncPush: document.getElementById('btnSyncPush'),
      behindCountBadge: document.getElementById('behindCountBadge'),
      aheadCountBadge: document.getElementById('aheadCountBadge'),
      btnToggleTerminal: document.getElementById('btnToggleTerminal'),
      btnTogglePlayground: document.getElementById('btnTogglePlayground'),
      masterStageCheckbox: document.getElementById('masterStageCheckbox'),
      changesCount: document.getElementById('changesCount'),
      statusSummaryText: document.getElementById('statusSummaryText'),
      fileListContainer: document.getElementById('fileListContainer'),
      commitSummaryInput: document.getElementById('commitSummaryInput'),
      commitDescInput: document.getElementById('commitDescInput'),
      btnCommit: document.getElementById('btnCommit'),
      commitBranchBadge: document.getElementById('commitBranchBadge'),
      tabBtnDiff: document.getElementById('tabBtnDiff'),
      tabBtnHistory: document.getElementById('tabBtnHistory'),
      diffViewport: document.getElementById('diffViewport'),
      diffEmptyState: document.getElementById('diffEmptyState'),
      diffContent: document.getElementById('diffContent'),
      historyViewport: document.getElementById('historyViewport'),
      historyListContainer: document.getElementById('historyListContainer'),
      slideupDrawer: document.getElementById('slideupDrawer'),
      drawerTabTerminal: document.getElementById('drawerTabTerminal'),
      drawerTabPlayground: document.getElementById('drawerTabPlayground'),
      terminalContainer: document.getElementById('terminalContainer'),
      playgroundContainer: document.getElementById('playgroundContainer'),
      btnDockPosition: document.getElementById('btnDockPosition'),
      dockIcon: document.getElementById('dockIcon'),
      btnToggleFullscreen: document.getElementById('btnToggleFullscreen'),
      fullscreenIcon: document.getElementById('fullscreenIcon'),
      btnCloseDrawer: document.getElementById('btnCloseDrawer'),
      resizerTop: document.getElementById('resizerTop'),
      resizerLeft: document.getElementById('resizerLeft')
    };
  }

  bindEvents() {
    // Refresh & sync
    this.dom.btnRefreshStatus.addEventListener('click', () => this.refreshStatus());
    this.dom.btnSyncFetch.addEventListener('click', () => this.handleSync('fetch'));
    this.dom.btnSyncPull.addEventListener('click', () => this.handleSync('pull'));
    this.dom.btnSyncPush.addEventListener('click', () => this.handleSync('push'));

    // Open local repo
    this.dom.btnOpenLocalRepo.addEventListener('click', (e) => {
      e.preventDefault();
      const enteredPath = prompt('Enter absolute path to Git repository:', this.currentRepo);
      if (enteredPath && enteredPath.trim()) {
        this.switchRepository(enteredPath.trim());
      }
    });

    // Master staging checkbox
    this.dom.masterStageCheckbox.addEventListener('change', (e) => {
      this.stageAllFiles(e.target.checked);
    });

    // Commit form
    this.dom.commitSummaryInput.addEventListener('input', () => this.validateCommitButton());
    this.dom.btnCommit.addEventListener('click', () => this.handleCommit());

    // Keyboard shortcuts: Ctrl+Enter to commit, Ctrl+\ to toggle terminal
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (!this.dom.btnCommit.disabled) {
          this.handleCommit();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        this.toggleDrawer('terminal');
      }
      if (e.key === 'F5') {
        e.preventDefault();
        this.refreshStatus();
      }
    });

    // Right Tabs (Diff vs History)
    this.dom.tabBtnDiff.addEventListener('click', () => this.switchRightTab('diff'));
    this.dom.tabBtnHistory.addEventListener('click', () => this.switchRightTab('history'));

    // Branch creation
    this.dom.btnNewBranchModal.addEventListener('click', (e) => {
      e.preventDefault();
      const branchName = prompt('Enter new branch name:');
      if (branchName && branchName.trim()) {
        this.createNewBranch(branchName.trim());
      }
    });

    // Slide-up drawer toggles
    this.dom.btnToggleTerminal.addEventListener('click', () => this.toggleDrawer('terminal'));
    this.dom.btnTogglePlayground.addEventListener('click', () => this.toggleDrawer('playground'));
    this.dom.btnCloseDrawer.addEventListener('click', () => this.closeDrawer());
    this.dom.btnDockPosition.addEventListener('click', () => this.toggleDockPosition());
    this.dom.btnToggleFullscreen.addEventListener('click', () => this.toggleFullscreen());
    this.dom.drawerTabTerminal.addEventListener('click', () => this.switchDrawerTab('terminal'));
    this.dom.drawerTabPlayground.addEventListener('click', () => this.switchDrawerTab('playground'));
  }

  setupResizer() {
    let isDraggingHeight = false;
    let isDraggingWidth = false;

    // Height Resizer (Bottom dock)
    this.dom.resizerTop.addEventListener('mousedown', (e) => {
      if (this.dockPosition !== 'bottom') return;
      isDraggingHeight = true;
      this.dom.resizerTop.classList.add('dragging');
      document.body.style.cursor = 'ns-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    // Width Resizer (Right dock)
    this.dom.resizerLeft.addEventListener('mousedown', (e) => {
      if (this.dockPosition !== 'right') return;
      isDraggingWidth = true;
      this.dom.resizerLeft.classList.add('dragging');
      document.body.style.cursor = 'ew-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (isDraggingHeight) {
        const newH = Math.max(150, Math.min(window.innerHeight - 80, window.innerHeight - e.clientY));
        this.drawerHeight = newH;
        document.documentElement.style.setProperty('--drawer-height', `${newH}px`);
        if (window.realTerminal) {
          window.realTerminal.fit();
        }
      } else if (isDraggingWidth) {
        const newW = Math.max(300, Math.min(window.innerWidth - 120, window.innerWidth - e.clientX));
        this.drawerWidth = newW;
        document.documentElement.style.setProperty('--drawer-width', `${newW}px`);
        if (window.realTerminal) {
          window.realTerminal.fit();
        }
      }
    });

    window.addEventListener('mouseup', () => {
      if (isDraggingHeight) {
        isDraggingHeight = false;
        this.dom.resizerTop.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        localStorage.setItem('gitflow_drawer_height', this.drawerHeight);
        if (window.realTerminal) window.realTerminal.fit();
      }
      if (isDraggingWidth) {
        isDraggingWidth = false;
        this.dom.resizerLeft.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        localStorage.setItem('gitflow_drawer_width', this.drawerWidth);
        if (window.realTerminal) window.realTerminal.fit();
      }
    });
  }

  applyDockLayout() {
    document.documentElement.style.setProperty('--drawer-height', `${this.drawerHeight}px`);
    document.documentElement.style.setProperty('--drawer-width', `${this.drawerWidth}px`);

    this.dom.slideupDrawer.classList.remove('dock-bottom', 'dock-right', 'dock-fullscreen');
    this.dom.slideupDrawer.classList.add(`dock-${this.dockPosition}`);

    if (this.dockPosition === 'fullscreen') {
      this.dom.fullscreenIcon.textContent = '🗗';
      this.dom.btnToggleFullscreen.title = 'Exit Full Screen';
      this.dom.btnDockPosition.style.display = 'none';
    } else {
      this.dom.fullscreenIcon.textContent = '⛶';
      this.dom.btnToggleFullscreen.title = 'Full Screen';
      this.dom.btnDockPosition.style.display = 'inline-flex';

      if (this.dockPosition === 'bottom') {
        this.dom.dockIcon.textContent = '◨';
        this.dom.btnDockPosition.title = 'Dock to Right';
      } else {
        this.dom.dockIcon.textContent = '⬓';
        this.dom.btnDockPosition.title = 'Dock to Bottom';
      }
    }

    this.updateWorkspaceClasses();

    if (window.realTerminal) {
      setTimeout(() => window.realTerminal.fit(), 50);
    }
  }

  updateWorkspaceClasses() {
    this.dom.workspace.classList.remove('drawer-open-bottom', 'drawer-open-right', 'drawer-open-fullscreen');
    if (this.isDrawerOpen) {
      this.dom.workspace.classList.add(`drawer-open-${this.dockPosition}`);
    }
  }

  toggleDockPosition() {
    if (this.dockPosition === 'bottom') {
      this.dockPosition = 'right';
    } else {
      this.dockPosition = 'bottom';
    }
    this.previousDockBeforeFullscreen = this.dockPosition;
    localStorage.setItem('gitflow_drawer_dock', this.dockPosition);
    this.applyDockLayout();
  }

  toggleFullscreen() {
    if (this.dockPosition === 'fullscreen') {
      this.dockPosition = this.previousDockBeforeFullscreen || 'bottom';
    } else {
      this.previousDockBeforeFullscreen = this.dockPosition;
      this.dockPosition = 'fullscreen';
    }
    localStorage.setItem('gitflow_drawer_dock', this.dockPosition);
    this.applyDockLayout();
  }

  async loadInitialRepo() {
    try {
      const res = await fetch(`/api/repo-info?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();
      if (data.is_repo) {
        this.currentRepo = data.root_path;
        localStorage.setItem('gitflow_active_repo', this.currentRepo);
        this.updateRepoDisplay(data.name, data.root_path, data.branch);
        await this.refreshStatus();
        await this.loadBranches();
      } else {
        this.dom.currentRepoName.textContent = 'No repository open';
      }
    } catch (err) {
      console.error('Failed to load initial repository:', err);
    }
  }

  async switchRepository(path) {
    try {
      const res = await fetch(`/api/repo-info?path=${encodeURIComponent(path)}`);
      const data = await res.json();
      if (data.is_repo) {
        this.currentRepo = data.root_path;
        localStorage.setItem('gitflow_active_repo', this.currentRepo);
        this.updateRepoDisplay(data.name, data.root_path, data.branch);
        this.selectedFile = null;
        await this.refreshStatus();
        await this.loadBranches();
      } else {
        alert(data.error || 'The specified folder is not a valid Git repository.');
      }
    } catch (err) {
      alert('Error switching repository: ' + err.message);
    }
  }

  updateRepoDisplay(name, fullPath, branch) {
    this.dom.currentRepoName.textContent = name;
    this.dom.currentRepoPathDisplay.textContent = fullPath;
    this.currentBranch = branch;
    this.dom.currentBranchName.textContent = branch;
    this.dom.commitBranchBadge.textContent = branch;
  }

  async refreshStatus() {
    if (!this.currentRepo) return;

    this.dom.btnRefreshStatus.style.transform = 'rotate(180deg)';
    setTimeout(() => { this.dom.btnRefreshStatus.style.transform = ''; }, 300);

    try {
      const res = await fetch(`/api/status?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();

      this.currentBranch = data.branch;
      this.dom.currentBranchName.textContent = data.branch;
      this.dom.commitBranchBadge.textContent = data.branch;

      // Update sync badges
      if (data.behind > 0) {
        this.dom.behindCountBadge.textContent = data.behind;
        this.dom.behindCountBadge.style.display = 'inline-block';
      } else {
        this.dom.behindCountBadge.style.display = 'none';
      }

      if (data.ahead > 0) {
        this.dom.aheadCountBadge.textContent = data.ahead;
        this.dom.aheadCountBadge.style.display = 'inline-block';
      } else {
        this.dom.aheadCountBadge.style.display = 'none';
      }

      this.files = data.files || [];
      this.renderFileList();
      this.validateCommitButton();

      // If previously selected file still exists, reload diff
      if (this.selectedFile) {
        const stillPresent = this.files.find(f => f.path === this.selectedFile.path);
        if (stillPresent) {
          this.loadFileDiff(stillPresent);
        } else {
          this.selectedFile = null;
          this.clearDiff();
        }
      }
    } catch (err) {
      console.error('Failed to refresh status:', err);
    }
  }

  renderFileList() {
    this.dom.changesCount.textContent = this.files.length;
    this.dom.fileListContainer.innerHTML = '';

    if (this.files.length === 0) {
      this.dom.statusSummaryText.textContent = 'Clean';
      this.dom.fileListContainer.innerHTML = `
        <div class="p-3 text-muted text-center">
          <svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor" class="mb-2 text-success">
            <path fill-rule="evenodd" d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"></path>
          </svg>
          <div>No local changes</div>
        </div>
      `;
      this.dom.masterStageCheckbox.checked = false;
      this.dom.masterStageCheckbox.indeterminate = false;
      return;
    }

    const stagedCount = this.files.filter(f => f.staged).length;
    this.dom.statusSummaryText.textContent = `${stagedCount} staged`;
    this.dom.masterStageCheckbox.checked = stagedCount === this.files.length;
    this.dom.masterStageCheckbox.indeterminate = stagedCount > 0 && stagedCount < this.files.length;

    this.files.forEach(file => {
      const item = document.createElement('div');
      item.className = 'file-item';
      if (this.selectedFile && this.selectedFile.path === file.path) {
        item.classList.add('selected');
      }

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'form-check-input mt-0';
      cb.checked = file.staged;
      cb.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleFileStaging(file, cb.checked);
      });

      const label = document.createElement('div');
      label.className = 'flex-grow-1 text-truncate';
      label.title = file.path;
      label.textContent = file.name;

      const badge = document.createElement('span');
      badge.className = `file-status-badge status-${file.status}`;
      badge.textContent = file.status;

      item.appendChild(cb);
      item.appendChild(label);
      item.appendChild(badge);

      item.addEventListener('click', () => {
        this.dom.fileListContainer.querySelectorAll('.file-item').forEach(el => el.classList.remove('selected'));
        item.classList.add('selected');
        this.selectedFile = file;
        this.loadFileDiff(file);
      });

      this.dom.fileListContainer.appendChild(item);
    });
  }

  async toggleFileStaging(file, stage) {
    try {
      await fetch('/api/stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          files: [file.path],
          stage: stage
        })
      });
      await this.refreshStatus();
    } catch (err) {
      alert('Failed to stage file: ' + err.message);
    }
  }

  async stageAllFiles(stage) {
    try {
      await fetch('/api/stage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          all: true,
          stage: stage
        })
      });
      await this.refreshStatus();
    } catch (err) {
      alert('Failed to stage all files: ' + err.message);
    }
  }

  async loadFileDiff(file) {
    this.dom.diffEmptyState.style.display = 'none';
    this.dom.diffContent.style.display = 'block';
    this.dom.diffContent.innerHTML = '<div class="p-3 text-muted">Loading diff...</div>';

    try {
      const res = await fetch(`/api/diff?path=${encodeURIComponent(this.currentRepo)}&file=${encodeURIComponent(file.path)}&staged=${file.staged ? 1 : 0}`);
      const data = await res.json();
      this.renderDiff(data.diff, file.path);
    } catch (err) {
      this.dom.diffContent.innerHTML = `<div class="p-3 text-danger">Failed to load diff: ${err.message}</div>`;
    }
  }

  renderDiff(rawDiff, filePath) {
    if (!rawDiff || !rawDiff.trim()) {
      this.dom.diffContent.innerHTML = `<div class="p-4 text-center text-muted">No visual changes to display for <b>${filePath}</b>.</div>`;
      return;
    }

    const lines = rawDiff.split('\n');
    let html = '';
    let oldLine = 0;
    let newLine = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let lineClass = '';
      let displayOld = '';
      let displayNew = '';

      if (line.startsWith('@@')) {
        lineClass = 'diff-line-hunk';
        const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (match) {
          oldLine = parseInt(match[1], 10) - 1;
          newLine = parseInt(match[2], 10) - 1;
        }
      } else if (line.startsWith('+') && !line.startsWith('+++')) {
        lineClass = 'diff-line-add';
        newLine++;
        displayNew = newLine;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        lineClass = 'diff-line-del';
        oldLine++;
        displayOld = oldLine;
      } else if (line.startsWith(' ') || (!line.startsWith('\\') && line.length > 0)) {
        oldLine++;
        newLine++;
        displayOld = oldLine;
        displayNew = newLine;
      }

      const escapedContent = this.escapeHtml(line);
      html += `
        <div class="diff-line ${lineClass}">
          <span class="diff-line-num">${displayOld}</span>
          <span class="diff-line-num">${displayNew}</span>
          <span class="diff-line-content">${escapedContent}</span>
        </div>
      `;
    }

    this.dom.diffContent.innerHTML = html;
  }

  clearDiff() {
    this.dom.diffEmptyState.style.display = 'block';
    this.dom.diffContent.style.display = 'none';
    this.dom.diffContent.innerHTML = '';
  }

  validateCommitButton() {
    const hasSummary = this.dom.commitSummaryInput.value.trim().length > 0;
    const hasStaged = this.files.some(f => f.staged);
    this.dom.btnCommit.disabled = !(hasSummary && hasStaged);
  }

  async handleCommit() {
    const summary = this.dom.commitSummaryInput.value.trim();
    const description = this.dom.commitDescInput.value.trim();

    if (!summary) return;

    this.dom.btnCommit.disabled = true;
    this.dom.btnCommit.textContent = 'Committing...';

    try {
      const res = await fetch('/api/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          summary: summary,
          description: description
        })
      });

      const data = await res.json();
      if (data.exit_code === 0) {
        this.dom.commitSummaryInput.value = '';
        this.dom.commitDescInput.value = '';
        await this.refreshStatus();
        if (this.dom.tabBtnHistory.classList.contains('active')) {
          this.loadHistory();
        }
      } else {
        alert('Commit failed:\n' + data.output);
      }
    } catch (err) {
      alert('Commit request error: ' + err.message);
    } finally {
      this.dom.btnCommit.textContent = `Commit to ${this.currentBranch}`;
      this.validateCommitButton();
    }
  }

  async handleSync(action) {
    try {
      const btn = action === 'fetch' ? this.dom.btnSyncFetch : (action === 'pull' ? this.dom.btnSyncPull : this.dom.btnSyncPush);
      const originalText = btn.innerHTML;
      btn.textContent = `${action}...`;

      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          action: action
        })
      });

      const data = await res.json();
      btn.innerHTML = originalText;

      if (data.exit_code !== 0) {
        alert(`${action} output:\n` + (data.output || 'No output'));
      }
      await this.refreshStatus();
    } catch (err) {
      alert(`Sync ${action} failed: ` + err.message);
    }
  }

  async loadBranches() {
    try {
      const res = await fetch(`/api/branches?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();
      this.branches = data;
      this.dom.branchListItems.innerHTML = '';

      data.local.forEach(b => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.className = 'dropdown-item d-flex align-items-center justify-content-between';
        link.href = '#';
        link.textContent = b;
        if (b === data.current) {
          link.classList.add('active');
        }
        link.addEventListener('click', (e) => {
          e.preventDefault();
          this.switchBranch(b);
        });
        item.appendChild(link);
        this.dom.branchListItems.appendChild(item);
      });
    } catch (err) {
      console.error('Failed to load branches:', err);
    }
  }

  async switchBranch(branchName) {
    try {
      const res = await fetch('/api/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          branch: branchName,
          create: false
        })
      });
      const data = await res.json();
      if (data.exit_code === 0) {
        await this.refreshStatus();
        await this.loadBranches();
      } else {
        alert('Could not switch branch:\n' + data.output);
      }
    } catch (err) {
      alert('Error switching branch: ' + err.message);
    }
  }

  async createNewBranch(branchName) {
    try {
      const res = await fetch('/api/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          branch: branchName,
          create: true
        })
      });
      const data = await res.json();
      if (data.exit_code === 0) {
        await this.refreshStatus();
        await this.loadBranches();
      } else {
        alert('Branch creation failed:\n' + data.output);
      }
    } catch (err) {
      alert('Error creating branch: ' + err.message);
    }
  }

  switchRightTab(tab) {
    if (tab === 'diff') {
      this.dom.tabBtnDiff.classList.add('active');
      this.dom.tabBtnHistory.classList.remove('active');
      this.dom.diffViewport.style.display = 'block';
      this.dom.historyViewport.style.display = 'none';
    } else {
      this.dom.tabBtnDiff.classList.remove('active');
      this.dom.tabBtnHistory.classList.add('active');
      this.dom.diffViewport.style.display = 'none';
      this.dom.historyViewport.style.display = 'block';
      this.loadHistory();
    }
  }

  async loadHistory() {
    this.dom.historyListContainer.innerHTML = '<div class="p-3 text-muted">Loading commit log...</div>';
    try {
      const res = await fetch(`/api/history?path=${encodeURIComponent(this.currentRepo)}&limit=50`);
      const data = await res.json();

      if (!data.commits || data.commits.length === 0) {
        this.dom.historyListContainer.innerHTML = '<div class="p-3 text-muted">No commit history found.</div>';
        return;
      }

      this.dom.historyListContainer.innerHTML = '';
      data.commits.forEach(c => {
        const item = document.createElement('div');
        item.className = 'history-item';
        item.innerHTML = `
          <div>
            <span class="history-hash">${this.escapeHtml(c.hash)}</span>
            <span style="font-weight: 500; color: #fff;">${this.escapeHtml(c.summary)}</span>
          </div>
          <div class="text-muted" style="font-size: 11px;">
            <span>${this.escapeHtml(c.author)}</span> • <span>${this.escapeHtml(c.date)}</span>
          </div>
        `;
        this.dom.historyListContainer.appendChild(item);
      });
    } catch (err) {
      this.dom.historyListContainer.innerHTML = `<div class="p-3 text-danger">Failed to load history: ${err.message}</div>`;
    }
  }

  toggleDrawer(targetTab) {
    if (this.isDrawerOpen && this.activeDrawerTab === targetTab) {
      this.closeDrawer();
    } else {
      this.openDrawer(targetTab);
    }
  }

  openDrawer(tab) {
    this.isDrawerOpen = true;
    this.activeDrawerTab = tab;
    this.dom.slideupDrawer.classList.add('open');
    this.updateWorkspaceClasses();
    this.switchDrawerTab(tab);

    if (tab === 'terminal') {
      this.dom.btnToggleTerminal.classList.add('active');
      this.dom.btnTogglePlayground.classList.remove('active');
    } else {
      this.dom.btnTogglePlayground.classList.add('active');
      this.dom.btnToggleTerminal.classList.remove('active');
    }
  }

  closeDrawer() {
    this.isDrawerOpen = false;
    this.dom.slideupDrawer.classList.remove('open');
    this.updateWorkspaceClasses();
    this.dom.btnToggleTerminal.classList.remove('active');
    this.dom.btnTogglePlayground.classList.remove('active');
  }

  switchDrawerTab(tab) {
    this.activeDrawerTab = tab;
    if (tab === 'terminal') {
      this.dom.drawerTabTerminal.classList.add('active');
      this.dom.drawerTabPlayground.classList.remove('active');
      this.dom.terminalContainer.style.display = 'block';
      this.dom.playgroundContainer.style.display = 'none';
      if (window.realTerminal) {
        window.realTerminal.focus();
        setTimeout(() => window.realTerminal.fit(), 30);
      }
    } else {
      this.dom.drawerTabPlayground.classList.add('active');
      this.dom.drawerTabTerminal.classList.remove('active');
      this.dom.terminalContainer.style.display = 'none';
      this.dom.playgroundContainer.style.display = 'block';
      if (window.playgroundLab) {
        window.playgroundLab.lazyInit();
      }
    }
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

// Instantiate on DOM load
window.addEventListener('DOMContentLoaded', () => {
  window.gitGui = new GitGui();
});
