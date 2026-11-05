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
    this.sidebarWidth = parseInt(localStorage.getItem('gitflow_sidebar_width') || '320', 10);
    this.inspectorFilesWidth = parseInt(localStorage.getItem('gitflow_inspector_width') || '250', 10);
    this.previousDockBeforeFullscreen = this.dockPosition === 'fullscreen' ? 'bottom' : this.dockPosition;
    this.pendingSwitchTarget = null;
    this.currentBranchStashRef = null;
    this.contextTargetFile = null;
    this.discardTarget = null;
    this.diffOptions = {
      hideWhitespace: localStorage.getItem('gitflow_diff_whitespace') === 'true',
      display: localStorage.getItem('gitflow_diff_display') || 'unified'
    };
    this.currentRawDiffData = null;
    this.filterText = '';
    this.filterCategories = {
      included: false,
      excluded: false,
      newFiles: false,
      modified: false,
      deleted: false
    };
    this.theme = localStorage.getItem('gitflow_theme') || 'dark';

    // Real-Time & Auto-Refresh state
    this.autoRefreshSettings = {
      enabled: localStorage.getItem('gitflow_auto_refresh_enabled') !== 'false',
      mode: localStorage.getItem('gitflow_auto_refresh_mode') || 'focus_and_interval',
      interval: parseInt(localStorage.getItem('gitflow_auto_refresh_interval') || '3500', 10)
    };
    this.autoRefreshTimer = null;
    this.lastFocusRefreshTime = 0;
    this.isStatusRefreshing = false;
    this.lastStatusSignature = '';

    // History & Commit Inspector state
    this.activeSidebarTab = localStorage.getItem('gitflow_active_sidebar_tab') || 'changes';
    this.historyViewMode = localStorage.getItem('gitflow_history_view_mode') || 'graph';
    this.historyCommits = [];
    this.selectedCommit = null;
    this.selectedCommitDetails = null;
    this.selectedCommitFile = null;
    this.historySearchQuery = '';

    // No local changes suggestions state
    this.statusMetadata = {
      remoteUrl: '',
      githubUrl: '',
      isPublished: false,
      upstreamBranch: '',
      defaultBranch: 'main'
    };
    this.preferredPrAction = localStorage.getItem('gitflow_preferred_pr_action') || 'preview';

    this.initElements();
    if (this.dom.leftPane) {
      this.dom.leftPane.style.width = `${this.sidebarWidth}px`;
    }
    document.documentElement.style.setProperty('--sidebar-width', `${this.sidebarWidth}px`);
    if (this.dom.commitFilesSidebar) {
      this.dom.commitFilesSidebar.style.width = `${this.inspectorFilesWidth}px`;
    }
    document.documentElement.style.setProperty('--inspector-files-width', `${this.inspectorFilesWidth}px`);
    this.bindEvents();
    this.initTheme();
    this.setupResizer();
    this.applyDockLayout();
    this.switchSidebarMode(this.activeSidebarTab);
    this.loadInitialRepo();
    this.setupAutoRefresh();
    this.startHeartbeat();
  }

  startHeartbeat() {
    const ping = () => {
      fetch('/api/heartbeat').catch(() => {});
    };
    ping();
    setInterval(ping, 2000);
  }

  setupAutoRefresh() {
    // Window focus and tab visibility listeners (The GitHub Desktop experience)
    window.addEventListener('focus', () => {
      if (this.autoRefreshSettings.enabled && this.autoRefreshSettings.mode !== 'interval_only') {
        this.triggerFocusRefresh();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.autoRefreshSettings.enabled && this.autoRefreshSettings.mode !== 'interval_only') {
        this.triggerFocusRefresh();
      }
    });

    this.syncAutoRefreshSettingsUI();
    this.startAutoRefreshLoop();
  }

  triggerFocusRefresh() {
    const now = Date.now();
    // Debounce rapid window switching
    if (now - this.lastFocusRefreshTime < 1200) return;
    this.lastFocusRefreshTime = now;
    this.refreshStatus(true);
  }

  startAutoRefreshLoop() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }

    if (!this.autoRefreshSettings.enabled || this.autoRefreshSettings.mode === 'focus_only') {
      this.updateAutoRefreshBadge();
      return;
    }

    const interval = Math.max(1500, parseInt(this.autoRefreshSettings.interval, 10) || 3500);
    this.autoRefreshTimer = setInterval(() => {
      // Smart Polling: only poll when page has focus & visibility and no modal/sync/repo switch is active
      if (document.hasFocus() && !document.hidden && !this.isStatusRefreshing && !this.isSwitchingRepo && !this.isSwitchingBranch && !this.isSyncing) {
        this.refreshStatus(true);
      }
    }, interval);

    this.updateAutoRefreshBadge();
  }

  restartAutoRefreshLoop() {
    this.startAutoRefreshLoop();
  }

  updateAutoRefreshBadge() {
    if (!this.dom.autoRefreshLiveBadge) return;
    if (!this.autoRefreshSettings.enabled) {
      this.dom.autoRefreshLiveBadge.className = 'badge bg-secondary';
      this.dom.autoRefreshLiveBadge.textContent = 'Disabled';
    } else if (this.autoRefreshSettings.mode === 'focus_only') {
      this.dom.autoRefreshLiveBadge.className = 'badge bg-info text-dark';
      this.dom.autoRefreshLiveBadge.textContent = 'On Focus';
    } else {
      this.dom.autoRefreshLiveBadge.className = 'badge bg-success';
      this.dom.autoRefreshLiveBadge.textContent = 'Real-Time Active';
    }
  }

  syncAutoRefreshSettingsUI() {
    if (this.dom.chkAutoRefreshEnabled) {
      this.dom.chkAutoRefreshEnabled.checked = this.autoRefreshSettings.enabled;
    }
    if (this.dom.autoRefreshOptionsGroup) {
      this.dom.autoRefreshOptionsGroup.style.display = this.autoRefreshSettings.enabled ? 'block' : 'none';
    }
    if (this.dom.selectAutoRefreshMode) {
      this.dom.selectAutoRefreshMode.value = this.autoRefreshSettings.mode;
    }
    if (this.dom.autoRefreshIntervalRow) {
      this.dom.autoRefreshIntervalRow.style.display = (this.autoRefreshSettings.mode === 'focus_only') ? 'none' : 'block';
    }
    if (this.dom.selectAutoRefreshInterval) {
      this.dom.selectAutoRefreshInterval.value = String(this.autoRefreshSettings.interval);
    }
    this.updateAutoRefreshBadge();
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

      // Branch Dropdown Enhanced Elements
      branchSearchInput: document.getElementById('branchSearchInput'),
      tabBranchListBranches: document.getElementById('tabBranchListBranches'),
      tabBranchListPrs: document.getElementById('tabBranchListPrs'),
      branchViewBranches: document.getElementById('branchViewBranches'),
      branchViewPrs: document.getElementById('branchViewPrs'),
      btnBranchDropdownOpenPr: document.getElementById('btnBranchDropdownOpenPr'),
      groupDefaultBranch: document.getElementById('groupDefaultBranch'),
      itemsDefaultBranch: document.getElementById('itemsDefaultBranch'),
      groupRecentBranches: document.getElementById('groupRecentBranches'),
      itemsRecentBranches: document.getElementById('itemsRecentBranches'),
      groupOtherBranches: document.getElementById('groupOtherBranches'),
      itemsOtherBranches: document.getElementById('itemsOtherBranches'),
      btnChooseBranchToMerge: document.getElementById('btnChooseBranchToMerge'),
      lblMergeTargetBranch: document.getElementById('lblMergeTargetBranch'),

      // Repository Dropdown Enhanced Elements
      repoSearchInput: document.getElementById('repoSearchInput'),
      itemsRecentRepos: document.getElementById('itemsRecentRepos'),
      groupUserRepos: document.getElementById('groupUserRepos'),
      headerUserRepos: document.getElementById('headerUserRepos'),
      itemsUserRepos: document.getElementById('itemsUserRepos'),
      itemsOtherRepos: document.getElementById('itemsOtherRepos'),
      menuAddOpenLocal: document.getElementById('menuAddOpenLocal'),
      menuAddClone: document.getElementById('menuAddClone'),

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
      changesDiffContainer: document.getElementById('changesDiffContainer'),
      diffViewport: document.getElementById('diffViewport'),
      diffEmptyState: document.getElementById('diffEmptyState'),
      diffContent: document.getElementById('diffContent'),
      noChangesState: document.getElementById('noChangesState'),
      primarySuggestionCard: document.getElementById('primarySuggestionCard'),
      primarySuggestionTitle: document.getElementById('primarySuggestionTitle'),
      primarySuggestionDesc: document.getElementById('primarySuggestionDesc'),
      primarySuggestionHint: document.getElementById('primarySuggestionHint'),
      splitPrBtnGroup: document.getElementById('splitPrBtnGroup'),
      btnPrimaryPrAction: document.getElementById('btnPrimaryPrAction'),
      btnPrimaryPrDropdown: document.getElementById('btnPrimaryPrDropdown'),
      menuItemPreviewPr: document.getElementById('menuItemPreviewPr'),
      menuItemCreatePr: document.getElementById('menuItemCreatePr'),
      checkPreviewPr: document.getElementById('checkPreviewPr'),
      checkCreatePr: document.getElementById('checkCreatePr'),
      btnPrimaryNewBranch: document.getElementById('btnPrimaryNewBranch'),
      btnPrimaryPublishBranch: document.getElementById('btnPrimaryPublishBranch'),
      btnSuggestionsVSCode: document.getElementById('btnSuggestionsVSCode'),
      btnSuggestionsExplorer: document.getElementById('btnSuggestionsExplorer'),
      btnSuggestionsGitHub: document.getElementById('btnSuggestionsGitHub'),
      linkEditorOptions: document.getElementById('linkEditorOptions'),
      historyViewport: document.getElementById('historyViewport'),
      historyListContainer: document.getElementById('historyListContainer'),

      // Left Mode Tabs & Containers (GitHub Desktop Experience)
      tabModeChanges: document.getElementById('tabModeChanges'),
      tabModeHistory: document.getElementById('tabModeHistory'),
      changesViewContainer: document.getElementById('changesViewContainer'),
      historyViewContainer: document.getElementById('historyViewContainer'),
      historySearchInput: document.getElementById('historySearchInput'),
      btnHistoryViewGraph: document.getElementById('btnHistoryViewGraph'),
      btnHistoryViewList: document.getElementById('btnHistoryViewList'),
      graphTooltip: document.getElementById('graphTooltip'),
      diffTooltip: document.getElementById('diffTooltip'),

      // Detailed Commit Inspector (Right Pane)
      commitInspector: document.getElementById('commitInspector'),
      inspectorEmptyState: document.getElementById('inspectorEmptyState'),
      inspectorContent: document.getElementById('inspectorContent'),
      inspectorSummary: document.getElementById('inspectorSummary'),
      inspectorBody: document.getElementById('inspectorBody'),
      btnCopyCommitHash: document.getElementById('btnCopyCommitHash'),
      inspectorShortHash: document.getElementById('inspectorShortHash'),
      inspectorAvatar: document.getElementById('inspectorAvatar'),
      inspectorAuthors: document.getElementById('inspectorAuthors'),
      inspectorDate: document.getElementById('inspectorDate'),
      inspectorStatAdd: document.getElementById('inspectorStatAdd'),
      inspectorStatDel: document.getElementById('inspectorStatDel'),
      inspectorFilesCount: document.getElementById('inspectorFilesCount'),
      inspectorFilesList: document.getElementById('inspectorFilesList'),
      inspectorDiffFileHeader: document.getElementById('inspectorDiffFileHeader'),
      inspectorDiffFileName: document.getElementById('inspectorDiffFileName'),
      inspectorDiffStatusBadge: document.getElementById('inspectorDiffStatusBadge'),
      btnInspectorOpenVSCode: document.getElementById('btnInspectorOpenVSCode'),
      inspectorDiffViewport: document.getElementById('inspectorDiffViewport'),
      inspectorDiffContent: document.getElementById('inspectorDiffContent'),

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
      resizerLeft: document.getElementById('resizerLeft'),
      leftPane: document.getElementById('leftPane'),
      sidebarResizer: document.getElementById('sidebarResizer'),
      commitFilesSidebar: document.getElementById('commitFilesSidebar'),
      inspectorResizer: document.getElementById('inspectorResizer'),

      // Topbar Quick Actions, Settings & Profile
      btnOpenVSCode: document.getElementById('btnOpenVSCode'),
      btnOpenExplorer: document.getElementById('btnOpenExplorer'),
      btnOpenSettings: document.getElementById('btnOpenSettings'),
      userProfileBtn: document.getElementById('userProfileBtn'),
      userProfileMenu: document.getElementById('userProfileMenu'),
      topbarAvatarInitial: document.getElementById('topbarAvatarInitial'),
      topbarUserName: document.getElementById('topbarUserName'),
      userAvatarContainer: document.getElementById('userAvatarContainer'),
      profileMenuAvatarContainer: document.getElementById('profileMenuAvatarContainer'),
      profileMenuInitial: document.getElementById('profileMenuInitial'),
      profileMenuName: document.getElementById('profileMenuName'),
      profileMenuEmail: document.getElementById('profileMenuEmail'),
      githubStatusBadge: document.getElementById('githubStatusBadge'),
      menuItemAccountTab: document.getElementById('menuItemAccountTab'),
      menuItemGitConfigTab: document.getElementById('menuItemGitConfigTab'),
      menuItemRepoSettingsTab: document.getElementById('menuItemRepoSettingsTab'),
      menuItemSignIn: document.getElementById('menuItemSignIn'),
      menuItemSignOut: document.getElementById('menuItemSignOut'),
      menuItemAllSettings: document.getElementById('menuItemAllSettings'),

      // Settings Modal
      settingsModalBackdrop: document.getElementById('settingsModalBackdrop'),
      btnCloseSettingsModal: document.getElementById('btnCloseSettingsModal'),
      settingsTabBtns: document.querySelectorAll('.settings-tab-btn'),
      githubSignedInCard: document.getElementById('githubSignedInCard'),
      githubSignedOutCard: document.getElementById('githubSignedOutCard'),
      modalGithubAvatar: document.getElementById('modalGithubAvatar'),
      modalGithubName: document.getElementById('modalGithubName'),
      modalGithubLogin: document.getElementById('modalGithubLogin'),
      modalGithubBio: document.getElementById('modalGithubBio'),
      btnModalSignOut: document.getElementById('btnModalSignOut'),
      btnModalViewGitHubProfile: document.getElementById('btnModalViewGitHubProfile'),
      githubTokenInput: document.getElementById('githubTokenInput'),
      btnModalSignIn: document.getElementById('btnModalSignIn'),
      authAlertBox: document.getElementById('authAlertBox'),
      globalGitNameInput: document.getElementById('globalGitNameInput'),
      globalGitEmailInput: document.getElementById('globalGitEmailInput'),
      globalDefaultBranchInput: document.getElementById('globalDefaultBranchInput'),
      localGitNameInput: document.getElementById('localGitNameInput'),
      localGitEmailInput: document.getElementById('localGitEmailInput'),
      btnSaveGitIdentity: document.getElementById('btnSaveGitIdentity'),
      gitIdentityFeedback: document.getElementById('gitIdentityFeedback'),
      settingsActiveRepoPath: document.getElementById('settingsActiveRepoPath'),
      btnModalOpenExplorer: document.getElementById('btnModalOpenExplorer'),
      btnModalOpenVSCode: document.getElementById('btnModalOpenVSCode'),
      settingsRemoteUrlInput: document.getElementById('settingsRemoteUrlInput'),
      btnSaveRemoteUrl: document.getElementById('btnSaveRemoteUrl'),
      remoteFeedback: document.getElementById('remoteFeedback'),
      dockPosBottom: document.getElementById('dockPosBottom'),
      dockPosRight: document.getElementById('dockPosRight'),
      btnToggleTheme: document.getElementById('btnToggleTheme'),
      themeToggleIcon: document.getElementById('themeToggleIcon'),
      themeRadios: document.querySelectorAll('input[name="appThemeRadio"]'),
      themeCardDark: document.getElementById('themeCardDark'),
      themeCardLight: document.getElementById('themeCardLight'),
      themeCardSystem: document.getElementById('themeCardSystem'),

      // Switch Branch Modal (GitHub Desktop experience)
      switchBranchModalBackdrop: document.getElementById('switchBranchModalBackdrop'),
      btnCloseSwitchBranchModal: document.getElementById('btnCloseSwitchBranchModal'),
      switchModalCurrentBranch: document.getElementById('switchModalCurrentBranch'),
      switchModalTargetBranch: document.getElementById('switchModalTargetBranch'),
      cardLeaveChanges: document.getElementById('cardLeaveChanges'),
      cardBringChanges: document.getElementById('cardBringChanges'),
      optLeaveChanges: document.getElementById('optLeaveChanges'),
      optBringChanges: document.getElementById('optBringChanges'),
      btnConfirmSwitchBranch: document.getElementById('btnConfirmSwitchBranch'),
      btnCancelSwitchBranch: document.getElementById('btnCancelSwitchBranch'),

      // Reusable Custom Alert / Confirm Dialog
      customAlertModalBackdrop: document.getElementById('customAlertModalBackdrop'),
      customAlertTitle: document.getElementById('customAlertTitle'),
      customAlertMessage: document.getElementById('customAlertMessage'),
      btnCloseCustomAlert: document.getElementById('btnCloseCustomAlert'),
      btnCustomAlertOk: document.getElementById('btnCustomAlertOk'),
      btnCustomAlertCancel: document.getElementById('btnCustomAlertCancel'),

      // Stash Notice
      stashNoticeContainer: document.getElementById('stashNoticeContainer'),
      stashNoticeText: document.getElementById('stashNoticeText'),
      btnRestoreStash: document.getElementById('btnRestoreStash'),
      btnDiscardStash: document.getElementById('btnDiscardStash'),

      // Context Menus & Discard Elements (GitHub Desktop features)
      changesHeader: document.getElementById('changesHeader'),
      btnChangesHeaderMenu: document.getElementById('btnChangesHeaderMenu'),
      fileContextMenu: document.getElementById('fileContextMenu'),
      changesHeaderContextMenu: document.getElementById('changesHeaderContextMenu'),
      ctxDiscardFile: document.getElementById('ctxDiscardFile'),
      ctxIgnoreFile: document.getElementById('ctxIgnoreFile'),
      ctxIgnoreExt: document.getElementById('ctxIgnoreExt'),
      ctxCopyPath: document.getElementById('ctxCopyPath'),
      ctxCopyRelativePath: document.getElementById('ctxCopyRelativePath'),
      ctxShowInExplorer: document.getElementById('ctxShowInExplorer'),
      ctxOpenInVSCode: document.getElementById('ctxOpenInVSCode'),
      ctxDiscardAll: document.getElementById('ctxDiscardAll'),
      ctxStashAll: document.getElementById('ctxStashAll'),

      // Discard Confirmation Modal
      discardConfirmModalBackdrop: document.getElementById('discardConfirmModalBackdrop'),
      discardModalTitle: document.getElementById('discardModalTitle'),
      discardModalMessage: document.getElementById('discardModalMessage'),
      btnConfirmDiscard: document.getElementById('btnConfirmDiscard'),
      btnCancelDiscard: document.getElementById('btnCancelDiscard'),
      btnCloseDiscardModal: document.getElementById('btnCloseDiscardModal'),

      // Diff File Header
      diffFileHeader: document.getElementById('diffFileHeader'),
      diffHeaderFileName: document.getElementById('diffHeaderFileName'),
      diffHeaderStatusBadge: document.getElementById('diffHeaderStatusBadge'),
      btnDiffDiscard: document.getElementById('btnDiffDiscard'),
      btnDiffOpenVSCode: document.getElementById('btnDiffOpenVSCode'),

      // Diff Options Gear Menu
      btnDiffOptions: document.getElementById('btnDiffOptions'),
      btnDiffExpandAll: document.getElementById('btnDiffExpandAll'),
      btnInspectorDiffExpandAll: document.getElementById('btnInspectorDiffExpandAll'),
      diffOptionsPopover: document.getElementById('diffOptionsPopover'),
      chkHideWhitespace: document.getElementById('chkHideWhitespace'),
      radioDiffUnified: document.getElementById('radioDiffUnified'),
      radioDiffSplit: document.getElementById('radioDiffSplit'),

      // Last Commit Bar (GitHub Desktop Experience)
      lastCommitBar: document.getElementById('lastCommitBar'),
      lastCommitTime: document.getElementById('lastCommitTime'),
      lastCommitSummary: document.getElementById('lastCommitSummary'),
      btnUndoCommit: document.getElementById('btnUndoCommit'),

      // Changes Filter Elements (GitHub Desktop Experience)
      btnFilterOptions: document.getElementById('btnFilterOptions'),
      filterOptionsPopover: document.getElementById('filterOptionsPopover'),
      btnCloseFilterOptions: document.getElementById('btnCloseFilterOptions'),
      fileFilterInput: document.getElementById('fileFilterInput'),
      chkFilterIncluded: document.getElementById('chkFilterIncluded'),
      chkFilterExcluded: document.getElementById('chkFilterExcluded'),
      chkFilterNew: document.getElementById('chkFilterNew'),
      chkFilterModified: document.getElementById('chkFilterModified'),
      chkFilterDeleted: document.getElementById('chkFilterDeleted'),
      countFilterIncluded: document.getElementById('countFilterIncluded'),
      countFilterExcluded: document.getElementById('countFilterExcluded'),
      countFilterNew: document.getElementById('countFilterNew'),
      countFilterModified: document.getElementById('countFilterModified'),
      countFilterDeleted: document.getElementById('countFilterDeleted'),

      // Real-Time Auto-Refresh Preferences
      chkAutoRefreshEnabled: document.getElementById('chkAutoRefreshEnabled'),
      selectAutoRefreshMode: document.getElementById('selectAutoRefreshMode'),
      selectAutoRefreshInterval: document.getElementById('selectAutoRefreshInterval'),
      autoRefreshOptionsGroup: document.getElementById('autoRefreshOptionsGroup'),
      autoRefreshIntervalRow: document.getElementById('autoRefreshIntervalRow'),
      autoRefreshLiveBadge: document.getElementById('autoRefreshLiveBadge'),

      // Pull Request Preview Modal (Full GitHub Desktop Match)
      prPreviewModalBackdrop: document.getElementById('prPreviewModalBackdrop'),
      btnClosePrPreviewModal: document.getElementById('btnClosePrPreviewModal'),
      prCommitCountBadge: document.getElementById('prCommitCountBadge'),
      prBaseBranchDropdownBtn: document.getElementById('prBaseBranchDropdownBtn'),
      prBaseBranchText: document.getElementById('prBaseBranchText'),
      prBaseBranchMenu: document.getElementById('prBaseBranchMenu'),
      prHeadBranchText: document.getElementById('prHeadBranchText'),
      prLinesAdded: document.getElementById('prLinesAdded'),
      prLinesDeleted: document.getElementById('prLinesDeleted'),
      prPreviewFilesList: document.getElementById('prPreviewFilesList'),
      prDiffContent: document.getElementById('prDiffContent'),
      prMergeableNotice: document.getElementById('prMergeableNotice'),
      prMergeableSubtext: document.getElementById('prMergeableSubtext'),
      btnPrModalCreatePr: document.getElementById('btnPrModalCreatePr'),
      btnPrModalCancel: document.getElementById('btnPrModalCancel'),
      btnPrDiffExpandAll: document.getElementById('btnPrDiffExpandAll'),
      btnPrDiffExpandAllText: document.getElementById('btnPrDiffExpandAllText')
    };
  }

  showAlert(message, title = 'GitFlow Desktop') {
    return new Promise((resolve) => {
      if (!this.dom.customAlertModalBackdrop) {
        alert(`${title}:\n${message}`);
        resolve(true);
        return;
      }
      this.dom.customAlertTitle.textContent = title;
      this.dom.customAlertMessage.textContent = message;
      this.dom.btnCustomAlertCancel.style.display = 'none';
      this.dom.btnCustomAlertOk.textContent = 'OK';
      this.dom.customAlertModalBackdrop.classList.add('show');

      const onOk = () => {
        cleanup();
        resolve(true);
      };
      const cleanup = () => {
        this.dom.customAlertModalBackdrop.classList.remove('show');
        this.dom.btnCustomAlertOk.removeEventListener('click', onOk);
        this.dom.btnCloseCustomAlert.removeEventListener('click', onOk);
      };

      this.dom.btnCustomAlertOk.addEventListener('click', onOk, { once: true });
      this.dom.btnCloseCustomAlert.addEventListener('click', onOk, { once: true });
    });
  }

  showConfirm(message, title = 'Confirm Action') {
    return new Promise((resolve) => {
      if (!this.dom.customAlertModalBackdrop) {
        resolve(confirm(`${title}:\n${message}`));
        return;
      }
      this.dom.customAlertTitle.textContent = title;
      this.dom.customAlertMessage.textContent = message;
      this.dom.btnCustomAlertCancel.style.display = 'inline-block';
      this.dom.btnCustomAlertOk.textContent = 'Confirm';
      this.dom.customAlertModalBackdrop.classList.add('show');

      const cleanup = () => {
        this.dom.customAlertModalBackdrop.classList.remove('show');
      };

      const onOk = () => {
        cleanup();
        resolve(true);
      };
      const onCancel = () => {
        cleanup();
        resolve(false);
      };

      this.dom.btnCustomAlertOk.addEventListener('click', onOk, { once: true });
      this.dom.btnCustomAlertCancel.addEventListener('click', onCancel, { once: true });
      this.dom.btnCloseCustomAlert.addEventListener('click', onCancel, { once: true });
    });
  }

  bindEvents() {
    // Refresh & sync
    this.dom.btnRefreshStatus.addEventListener('click', () => this.refreshStatus());
    this.dom.btnSyncFetch.addEventListener('click', () => this.handleSync('fetch'));
    this.dom.btnSyncPull.addEventListener('click', () => this.handleSync('pull'));
    this.dom.btnSyncPush.addEventListener('click', () => this.handleSync('push'));

    // Open local repo
    if (this.dom.btnOpenLocalRepo) {
      this.dom.btnOpenLocalRepo.addEventListener('click', (e) => {
        e.preventDefault();
        const enteredPath = prompt('Enter absolute path to Git repository:', this.currentRepo);
        if (enteredPath && enteredPath.trim()) {
          this.switchRepository(enteredPath.trim());
        }
      });
    }

    // Master staging checkbox
    this.dom.masterStageCheckbox.addEventListener('change', (e) => {
      this.stageAllFiles(e.target.checked);
    });

    // Commit form
    this.dom.commitSummaryInput.addEventListener('input', () => this.validateCommitButton());
    this.dom.btnCommit.addEventListener('click', () => this.handleCommit());

    // Keyboard shortcuts: Ctrl+Enter to commit, Ctrl+\ to toggle terminal, Ctrl+, for Settings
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
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        this.openSettingsModal('accounts');
      }
      // Ctrl + Alt + P: Preview/Create Pull Request
      if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        this.handlePullRequestAction();
      }
      // Ctrl + Shift + A: Open in external editor (VS Code)
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        this.openExternal('vscode');
      }
      // Ctrl + Shift + F: View in Explorer
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        this.openExternal('explorer');
      }
      // Ctrl + Shift + G: Open repo on GitHub
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        if (this.statusMetadata.githubUrl) {
          this.openExternal('github', this.statusMetadata.githubUrl);
        }
      }
      // Ctrl + Shift + N: New Branch modal
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        if (this.dom.btnNewBranchModal) this.dom.btnNewBranchModal.click();
      }
      if (e.key === 'Escape') {
        if (this.dom.settingsModalBackdrop.classList.contains('show')) {
          this.closeSettingsModal();
        }
        if (this.dom.switchBranchModalBackdrop && this.dom.switchBranchModalBackdrop.classList.contains('show')) {
          this.closeSwitchBranchModal();
        }
        if (this.dom.customAlertModalBackdrop && this.dom.customAlertModalBackdrop.classList.contains('show')) {
          this.dom.customAlertModalBackdrop.classList.remove('show');
        }
        if (this.dom.discardConfirmModalBackdrop && this.dom.discardConfirmModalBackdrop.classList.contains('show')) {
          this.closeDiscardModal();
        }
        if (this.dom.prPreviewModalBackdrop && this.dom.prPreviewModalBackdrop.classList.contains('show')) {
          this.closePullRequestModal();
        }
        if (this.dom.diffOptionsPopover) {
          this.dom.diffOptionsPopover.style.display = 'none';
        }
        if (this.dom.filterOptionsPopover) {
          this.dom.filterOptionsPopover.style.display = 'none';
        }
        this.closeContextMenus();
        document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
      }
      if (e.key === 'F5') {
        e.preventDefault();
        this.refreshStatus();
      }
    });

    // Universal Dropdown Toggle (Zero Bootstrap JS dependency)
    document.querySelectorAll('.dropdown-toggle').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const parentDropdown = btn.closest('.dropdown, .btn-group');
        const menu = parentDropdown ? parentDropdown.querySelector('.dropdown-menu') : null;
        const isAlreadyOpen = menu && menu.classList.contains('show');

        document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
        if (menu && !isAlreadyOpen) {
          menu.classList.add('show');
        }
      });
    });

    document.addEventListener('click', () => {
      document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
    });

    // Quick Actions
    if (this.dom.btnOpenVSCode) {
      this.dom.btnOpenVSCode.addEventListener('click', () => this.openExternal('vscode'));
    }
    if (this.dom.btnOpenExplorer) {
      this.dom.btnOpenExplorer.addEventListener('click', () => this.openExternal('explorer'));
    }

    // Settings Modal
    if (this.dom.btnOpenSettings) {
      this.dom.btnOpenSettings.addEventListener('click', () => this.openSettingsModal('accounts'));
    }
    if (this.dom.linkEditorOptions) {
      this.dom.linkEditorOptions.addEventListener('click', (e) => {
        e.preventDefault();
        this.openSettingsModal('repository');
      });
    }

    // Suggestions Screen Actions (GitHub Desktop Replica)
    if (this.dom.btnSuggestionsVSCode) {
      this.dom.btnSuggestionsVSCode.addEventListener('click', () => this.openExternal('vscode'));
    }
    if (this.dom.btnSuggestionsExplorer) {
      this.dom.btnSuggestionsExplorer.addEventListener('click', () => this.openExternal('explorer'));
    }
    if (this.dom.btnSuggestionsGitHub) {
      this.dom.btnSuggestionsGitHub.addEventListener('click', () => {
        if (this.statusMetadata.githubUrl) {
          this.openExternal('github', this.statusMetadata.githubUrl);
        } else {
          this.showAlert('No GitHub remote repository URL configured for this project.', 'GitHub Remote Missing');
        }
      });
    }

    // Split PR Primary Action and Dropdown Options
    if (this.dom.btnPrimaryPrAction) {
      this.dom.btnPrimaryPrAction.addEventListener('click', () => this.handlePullRequestAction());
    }
    if (this.dom.menuItemPreviewPr) {
      this.dom.menuItemPreviewPr.addEventListener('click', (e) => {
        e.preventDefault();
        this.setPreferredPrAction('preview');
        this.handlePullRequestAction('preview');
      });
    }
    if (this.dom.menuItemCreatePr) {
      this.dom.menuItemCreatePr.addEventListener('click', (e) => {
        e.preventDefault();
        this.setPreferredPrAction('create');
        this.handlePullRequestAction('create');
      });
    }

    // Primary Suggestion Alternate Buttons (New branch / Publish branch)
    if (this.dom.btnPrimaryNewBranch) {
      this.dom.btnPrimaryNewBranch.addEventListener('click', () => {
        if (this.dom.btnNewBranchModal) this.dom.btnNewBranchModal.click();
      });
    }
    if (this.dom.btnPrimaryPublishBranch) {
      this.dom.btnPrimaryPublishBranch.addEventListener('click', () => this.handleSync('push'));
    }

    // Pull Request Preview Modal Controls
    if (this.dom.btnClosePrPreviewModal) {
      this.dom.btnClosePrPreviewModal.addEventListener('click', () => this.closePullRequestModal());
    }
    if (this.dom.btnPrModalCancel) {
      this.dom.btnPrModalCancel.addEventListener('click', () => this.closePullRequestModal());
    }
    if (this.dom.btnPrModalCreatePr) {
      this.dom.btnPrModalCreatePr.addEventListener('click', () => {
        const ghUrl = this.statusMetadata.githubUrl;
        let targetUrl = '';
        if (ghUrl) {
          targetUrl = `${ghUrl}/pull/new/${encodeURIComponent(this.currentBranch)}`;
        } else {
          targetUrl = 'https://github.com';
        }
        this.openExternal('github', targetUrl);
        this.closePullRequestModal();
      });
    }
    if (this.dom.prPreviewModalBackdrop) {
      this.dom.prPreviewModalBackdrop.addEventListener('click', (e) => {
        if (e.target === this.dom.prPreviewModalBackdrop) {
          this.closePullRequestModal();
        }
      });
    }

    if (this.dom.btnPrDiffExpandAll) {
      this.dom.btnPrDiffExpandAll.addEventListener('click', () => {
        this.toggleExpandWholeDiff('pr');
      });
    }

    // Branch Dropdown Search & Tabs (GitHub Desktop Match)
    if (this.dom.branchSearchInput) {
      this.dom.branchSearchInput.addEventListener('input', () => this.renderBranchList());
      this.dom.branchSearchInput.addEventListener('click', (e) => e.stopPropagation());
    }
    if (this.dom.tabBranchListBranches && this.dom.tabBranchListPrs) {
      this.dom.tabBranchListBranches.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.dom.tabBranchListBranches.classList.add('active');
        this.dom.tabBranchListPrs.classList.remove('active');
        if (this.dom.branchViewBranches) this.dom.branchViewBranches.style.display = 'block';
        if (this.dom.branchViewPrs) this.dom.branchViewPrs.style.display = 'none';
      });
      this.dom.tabBranchListPrs.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.dom.tabBranchListPrs.classList.add('active');
        this.dom.tabBranchListBranches.classList.remove('active');
        if (this.dom.branchViewBranches) this.dom.branchViewBranches.style.display = 'none';
        if (this.dom.branchViewPrs) this.dom.branchViewPrs.style.display = 'block';
      });
    }
    if (this.dom.btnBranchDropdownOpenPr) {
      this.dom.btnBranchDropdownOpenPr.addEventListener('click', () => {
        document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
        this.openPullRequestModal();
      });
    }
    if (this.dom.btnChooseBranchToMerge) {
      this.dom.btnChooseBranchToMerge.addEventListener('click', () => {
        document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
        const target = prompt(`Enter branch to merge into ${this.currentBranch}:`, 'main');
        if (target && target.trim()) {
          this.executeMerge(target.trim());
        }
      });
    }

    // Repository Dropdown Search & Actions (GitHub Desktop Match)
    if (this.dom.repoSearchInput) {
      this.dom.repoSearchInput.addEventListener('input', () => this.renderRecentReposList());
      this.dom.repoSearchInput.addEventListener('click', (e) => e.stopPropagation());
    }
    if (this.dom.menuAddOpenLocal) {
      this.dom.menuAddOpenLocal.addEventListener('click', (e) => {
        e.preventDefault();
        if (this.dom.btnOpenLocalRepo) this.dom.btnOpenLocalRepo.click();
      });
    }
    if (this.dom.menuAddClone) {
      this.dom.menuAddClone.addEventListener('click', async (e) => {
        e.preventDefault();
        const cloneUrl = prompt('Enter Git repository URL to clone:');
        if (cloneUrl && cloneUrl.trim()) {
          const destDir = prompt('Enter target directory path:', this.currentRepo);
          if (destDir && destDir.trim()) {
            this.setGlobalBusy(true);
            try {
              const res = await fetch('/api/git', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  command: `git clone ${cloneUrl.trim()} ${destDir.trim()}`,
                  repo_path: destDir.trim()
                })
              });
              const data = await res.json();
              if (data.exit_code === 0) {
                await this.switchRepository(destDir.trim());
              } else {
                await this.showAlert(data.output || 'Failed to clone repository.', 'Clone Error');
              }
            } catch (err) {
              await this.showAlert(err.message, 'Clone Error');
            } finally {
              this.setGlobalBusy(false);
            }
          }
        }
      });
    }
    if (this.dom.btnCloseSettingsModal) {
      this.dom.btnCloseSettingsModal.addEventListener('click', () => this.closeSettingsModal());
    }
    this.dom.settingsModalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.dom.settingsModalBackdrop) {
        this.closeSettingsModal();
      }
    });

    // Settings Sidebar Tabs
    this.dom.settingsTabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        this.switchSettingsTab(tab);
      });
    });

    // Profile Dropdown Menu Items
    if (this.dom.menuItemAccountTab) {
      this.dom.menuItemAccountTab.addEventListener('click', (e) => { e.preventDefault(); this.openSettingsModal('accounts'); });
    }
    if (this.dom.menuItemGitConfigTab) {
      this.dom.menuItemGitConfigTab.addEventListener('click', (e) => { e.preventDefault(); this.openSettingsModal('git-identity'); });
    }
    if (this.dom.menuItemRepoSettingsTab) {
      this.dom.menuItemRepoSettingsTab.addEventListener('click', (e) => { e.preventDefault(); this.openSettingsModal('repository'); });
    }
    if (this.dom.menuItemSignIn) {
      this.dom.menuItemSignIn.addEventListener('click', (e) => { e.preventDefault(); this.openSettingsModal('accounts'); });
    }
    if (this.dom.menuItemSignOut) {
      this.dom.menuItemSignOut.addEventListener('click', (e) => { e.preventDefault(); this.handleSignOut(); });
    }
    if (this.dom.menuItemAllSettings) {
      this.dom.menuItemAllSettings.addEventListener('click', (e) => { e.preventDefault(); this.openSettingsModal('accounts'); });
    }

    // Modal Action Buttons
    if (this.dom.btnModalSignIn) {
      this.dom.btnModalSignIn.addEventListener('click', () => this.handleSignIn());
    }
    if (this.dom.btnModalSignOut) {
      this.dom.btnModalSignOut.addEventListener('click', () => this.handleSignOut());
    }
    if (this.dom.btnSaveGitIdentity) {
      this.dom.btnSaveGitIdentity.addEventListener('click', () => this.saveGitIdentity());
    }
    if (this.dom.btnSaveRemoteUrl) {
      this.dom.btnSaveRemoteUrl.addEventListener('click', () => this.saveRemoteUrl());
    }
    if (this.dom.btnModalOpenExplorer) {
      this.dom.btnModalOpenExplorer.addEventListener('click', () => this.openExternal('explorer'));
    }
    if (this.dom.btnModalOpenVSCode) {
      this.dom.btnModalOpenVSCode.addEventListener('click', () => this.openExternal('vscode'));
    }

    // Dock Radios in Appearance Settings
    if (this.dom.dockPosBottom) {
      this.dom.dockPosBottom.addEventListener('change', () => {
        if (this.dom.dockPosBottom.checked && this.dockPosition !== 'bottom') {
          this.toggleDockPosition();
        }
      });
    }
    if (this.dom.dockPosRight) {
      this.dom.dockPosRight.addEventListener('change', () => {
        if (this.dom.dockPosRight.checked && this.dockPosition !== 'right') {
          this.toggleDockPosition();
        }
      });
    }

    // Topbar Theme Toggle Button
    if (this.dom.btnToggleTheme) {
      this.dom.btnToggleTheme.addEventListener('click', () => {
        this.toggleTheme();
      });
    }

    // Theme Radios & Preview Cards in Settings
    if (this.dom.themeRadios) {
      this.dom.themeRadios.forEach(radio => {
        radio.addEventListener('change', () => {
          if (radio.checked) {
            this.applyTheme(radio.value);
          }
        });
      });
    }
    if (this.dom.themeCardDark) {
      this.dom.themeCardDark.addEventListener('click', (e) => {
        if (e.target.tagName !== 'INPUT') {
          this.applyTheme('dark');
        }
      });
    }
    if (this.dom.themeCardLight) {
      this.dom.themeCardLight.addEventListener('click', (e) => {
        if (e.target.tagName !== 'INPUT') {
          this.applyTheme('light');
        }
      });
    }
    if (this.dom.themeCardSystem) {
      this.dom.themeCardSystem.addEventListener('click', (e) => {
        if (e.target.tagName !== 'INPUT') {
          this.applyTheme('system');
        }
      });
    }

    // Auto-Refresh Preferences Controls
    if (this.dom.chkAutoRefreshEnabled) {
      this.dom.chkAutoRefreshEnabled.addEventListener('change', () => {
        this.autoRefreshSettings.enabled = this.dom.chkAutoRefreshEnabled.checked;
        localStorage.setItem('gitflow_auto_refresh_enabled', this.autoRefreshSettings.enabled ? 'true' : 'false');
        if (this.dom.autoRefreshOptionsGroup) {
          this.dom.autoRefreshOptionsGroup.style.display = this.autoRefreshSettings.enabled ? 'block' : 'none';
        }
        this.restartAutoRefreshLoop();
      });
    }

    if (this.dom.selectAutoRefreshMode) {
      this.dom.selectAutoRefreshMode.addEventListener('change', () => {
        this.autoRefreshSettings.mode = this.dom.selectAutoRefreshMode.value;
        localStorage.setItem('gitflow_auto_refresh_mode', this.autoRefreshSettings.mode);
        if (this.dom.autoRefreshIntervalRow) {
          this.dom.autoRefreshIntervalRow.style.display = (this.autoRefreshSettings.mode === 'focus_only') ? 'none' : 'block';
        }
        this.restartAutoRefreshLoop();
      });
    }

    if (this.dom.selectAutoRefreshInterval) {
      this.dom.selectAutoRefreshInterval.addEventListener('change', () => {
        this.autoRefreshSettings.interval = parseInt(this.dom.selectAutoRefreshInterval.value, 10) || 3500;
        localStorage.setItem('gitflow_auto_refresh_interval', String(this.autoRefreshSettings.interval));
        this.restartAutoRefreshLoop();
      });
    }

    // Mode Switcher Tabs (Changes vs History - GitHub Desktop Experience)
    if (this.dom.tabModeChanges) {
      this.dom.tabModeChanges.addEventListener('click', () => this.switchSidebarMode('changes'));
    }
    if (this.dom.tabModeHistory) {
      this.dom.tabModeHistory.addEventListener('click', () => this.switchSidebarMode('history'));
    }

    // History Search Input
    if (this.dom.historySearchInput) {
      this.dom.historySearchInput.addEventListener('input', (e) => {
        this.historySearchQuery = e.target.value;
        this.renderHistoryList();
      });
    }

    // History View Mode Toggle (Visual Git Graph / Compact List)
    if (this.dom.btnHistoryViewGraph) {
      this.dom.btnHistoryViewGraph.addEventListener('click', () => {
        this.setHistoryViewMode('graph');
      });
    }
    if (this.dom.btnHistoryViewList) {
      this.dom.btnHistoryViewList.addEventListener('click', () => {
        this.setHistoryViewMode('list');
      });
    }
    this.updateHistoryViewToggleUI();

    // Copy Commit Hash Button
    if (this.dom.btnCopyCommitHash) {
      this.dom.btnCopyCommitHash.addEventListener('click', () => {
        if (this.selectedCommit && this.selectedCommit.hash) {
          navigator.clipboard.writeText(this.selectedCommit.hash);
          const orig = this.dom.inspectorShortHash.textContent;
          this.dom.inspectorShortHash.textContent = 'Copied!';
          setTimeout(() => { if (this.dom.inspectorShortHash) this.dom.inspectorShortHash.textContent = orig; }, 1200);
        }
      });
    }

    // Inspector Open in VS Code Button
    if (this.dom.btnInspectorOpenVSCode) {
      this.dom.btnInspectorOpenVSCode.addEventListener('click', () => {
        if (this.selectedCommitFile && this.selectedCommitFile.path) {
          this.openExternal('vscode');
        } else {
          this.openExternal('vscode');
        }
      });
    }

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

    // Switch Branch Modal Card Toggles & Actions
    if (this.dom.cardLeaveChanges) {
      this.dom.cardLeaveChanges.addEventListener('click', () => {
        this.dom.optLeaveChanges.checked = true;
        this.dom.cardLeaveChanges.classList.add('active');
        this.dom.cardBringChanges.classList.remove('active');
      });
    }
    if (this.dom.cardBringChanges) {
      this.dom.cardBringChanges.addEventListener('click', () => {
        this.dom.optBringChanges.checked = true;
        this.dom.cardBringChanges.classList.add('active');
        this.dom.cardLeaveChanges.classList.remove('active');
      });
    }
    if (this.dom.btnCloseSwitchBranchModal) {
      this.dom.btnCloseSwitchBranchModal.addEventListener('click', () => this.closeSwitchBranchModal());
    }
    if (this.dom.btnCancelSwitchBranch) {
      this.dom.btnCancelSwitchBranch.addEventListener('click', () => this.closeSwitchBranchModal());
    }
    if (this.dom.switchBranchModalBackdrop) {
      this.dom.switchBranchModalBackdrop.addEventListener('click', (e) => {
        if (e.target === this.dom.switchBranchModalBackdrop) {
          this.closeSwitchBranchModal();
        }
      });
    }
    if (this.dom.btnConfirmSwitchBranch) {
      this.dom.btnConfirmSwitchBranch.addEventListener('click', async () => {
        const target = this.pendingSwitchTarget;
        const strategy = this.dom.optLeaveChanges && this.dom.optLeaveChanges.checked ? 'leave' : 'bring';
        this.closeSwitchBranchModal();
        if (target) {
          await this.executeSwitchBranch(target, strategy);
        }
      });
    }

    // Stashed Changes Actions
    if (this.dom.btnRestoreStash) {
      this.dom.btnRestoreStash.addEventListener('click', () => this.restoreStash());
    }
    if (this.dom.btnDiscardStash) {
      this.dom.btnDiscardStash.addEventListener('click', () => this.discardStash());
    }

    // Context Menu Global Dismiss
    document.addEventListener('click', () => this.closeContextMenus());

    // Changes Header Context Menu trigger
    if (this.dom.btnChangesHeaderMenu) {
      this.dom.btnChangesHeaderMenu.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = this.dom.btnChangesHeaderMenu.getBoundingClientRect();
        this.showChangesHeaderContextMenu(rect.left - 120, rect.bottom + 4);
      });
    }
    if (this.dom.changesHeader) {
      this.dom.changesHeader.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.showChangesHeaderContextMenu(e.clientX, e.clientY);
      });
    }

    // File Context Menu Item Actions
    if (this.dom.ctxDiscardFile) {
      this.dom.ctxDiscardFile.addEventListener('click', () => {
        if (this.contextTargetFile) this.openDiscardModal(this.contextTargetFile);
      });
    }
    if (this.dom.ctxIgnoreFile) {
      this.dom.ctxIgnoreFile.addEventListener('click', () => {
        if (this.contextTargetFile) this.ignoreFile(this.contextTargetFile.path);
      });
    }
    if (this.dom.ctxIgnoreExt) {
      this.dom.ctxIgnoreExt.addEventListener('click', () => {
        if (this.contextTargetFile) {
          const parts = this.contextTargetFile.path.split('.');
          if (parts.length > 1) {
            this.ignoreFile('*.' + parts.pop());
          }
        }
      });
    }
    if (this.dom.ctxCopyPath) {
      this.dom.ctxCopyPath.addEventListener('click', () => {
        if (this.contextTargetFile && this.currentRepo) {
          navigator.clipboard.writeText(this.currentRepo + '\\' + this.contextTargetFile.path.replace(/\//g, '\\'));
        }
      });
    }
    if (this.dom.ctxCopyRelativePath) {
      this.dom.ctxCopyRelativePath.addEventListener('click', () => {
        if (this.contextTargetFile) {
          navigator.clipboard.writeText(this.contextTargetFile.path);
        }
      });
    }
    if (this.dom.ctxShowInExplorer) {
      this.dom.ctxShowInExplorer.addEventListener('click', () => {
        this.openExternal('explorer');
      });
    }
    if (this.dom.ctxOpenInVSCode) {
      this.dom.ctxOpenInVSCode.addEventListener('click', () => {
        this.openExternal('vscode');
      });
    }

    // Header Context Menu Item Actions
    if (this.dom.ctxDiscardAll) {
      this.dom.ctxDiscardAll.addEventListener('click', () => {
        this.openDiscardModal(null);
      });
    }
    if (this.dom.ctxStashAll) {
      this.dom.ctxStashAll.addEventListener('click', () => {
        this.stashAllChanges();
      });
    }

    // Discard Confirmation Modal Buttons
    if (this.dom.btnCloseDiscardModal) {
      this.dom.btnCloseDiscardModal.addEventListener('click', () => this.closeDiscardModal());
    }
    if (this.dom.btnCancelDiscard) {
      this.dom.btnCancelDiscard.addEventListener('click', () => this.closeDiscardModal());
    }
    if (this.dom.discardConfirmModalBackdrop) {
      this.dom.discardConfirmModalBackdrop.addEventListener('click', (e) => {
        if (e.target === this.dom.discardConfirmModalBackdrop) {
          this.closeDiscardModal();
        }
      });
    }
    if (this.dom.btnConfirmDiscard) {
      this.dom.btnConfirmDiscard.addEventListener('click', () => this.executeDiscard());
    }

    // Diff Header Actions
    if (this.dom.btnDiffDiscard) {
      this.dom.btnDiffDiscard.addEventListener('click', () => {
        if (this.selectedFile) this.openDiscardModal(this.selectedFile);
      });
    }
    if (this.dom.btnDiffOpenVSCode) {
      this.dom.btnDiffOpenVSCode.addEventListener('click', () => {
        this.openExternal('vscode');
      });
    }

    // Diff Options Popover
    if (this.dom.btnDiffOptions) {
      this.dom.btnDiffOptions.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.dom.diffOptionsPopover) {
          const isShown = this.dom.diffOptionsPopover.style.display === 'block';
          this.dom.diffOptionsPopover.style.display = isShown ? 'none' : 'block';
        }
      });
    }
    if (this.dom.diffOptionsPopover) {
      this.dom.diffOptionsPopover.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }
    if (this.dom.chkHideWhitespace) {
      this.dom.chkHideWhitespace.checked = this.diffOptions.hideWhitespace;
      this.dom.chkHideWhitespace.addEventListener('change', () => {
        this.diffOptions.hideWhitespace = this.dom.chkHideWhitespace.checked;
        localStorage.setItem('gitflow_diff_whitespace', this.diffOptions.hideWhitespace);
        if (this.selectedFile) {
          this.loadFileDiff(this.selectedFile);
        }
      });
    }
    if (this.dom.radioDiffUnified && this.dom.radioDiffSplit) {
      if (this.diffOptions.display === 'split') {
        this.dom.radioDiffSplit.checked = true;
      } else {
        this.dom.radioDiffUnified.checked = true;
      }

      this.dom.radioDiffUnified.addEventListener('change', () => {
        if (this.dom.radioDiffUnified.checked) {
          this.diffOptions.display = 'unified';
          localStorage.setItem('gitflow_diff_display', 'unified');
          if (this.selectedFile && this.currentRawDiffData) {
            this.renderDiff(this.currentRawDiffData, this.selectedFile.path);
          }
        }
      });
      this.dom.radioDiffSplit.addEventListener('change', () => {
        if (this.dom.radioDiffSplit.checked) {
          this.diffOptions.display = 'split';
          localStorage.setItem('gitflow_diff_display', 'split');
          if (this.selectedFile && this.currentRawDiffData) {
            this.renderDiff(this.currentRawDiffData, this.selectedFile.path);
          }
        }
      });
    }

    if (this.dom.btnDiffExpandAll) {
      this.dom.btnDiffExpandAll.addEventListener('click', () => {
        this.toggleExpandWholeDiff('changes');
      });
    }
    if (this.dom.btnInspectorDiffExpandAll) {
      this.dom.btnInspectorDiffExpandAll.addEventListener('click', () => {
        this.toggleExpandWholeDiff('inspector');
      });
    }

    // Last Commit Undo Action
    if (this.dom.btnUndoCommit) {
      this.dom.btnUndoCommit.addEventListener('click', () => this.handleUndoCommit());
    }

    // Changes Filter Search Input
    if (this.dom.fileFilterInput) {
      this.dom.fileFilterInput.addEventListener('input', () => {
        this.filterText = this.dom.fileFilterInput.value.trim().toLowerCase();
        this.renderFileList();
      });
    }

    // Filter Options Popover Toggle
    if (this.dom.btnFilterOptions) {
      this.dom.btnFilterOptions.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.dom.filterOptionsPopover) {
          const isShown = this.dom.filterOptionsPopover.style.display === 'block';
          this.dom.filterOptionsPopover.style.display = isShown ? 'none' : 'block';
          this.dom.btnFilterOptions.classList.toggle('active', !isShown);
        }
      });
    }
    if (this.dom.btnCloseFilterOptions) {
      this.dom.btnCloseFilterOptions.addEventListener('click', () => {
        if (this.dom.filterOptionsPopover) this.dom.filterOptionsPopover.style.display = 'none';
        if (this.dom.btnFilterOptions) this.dom.btnFilterOptions.classList.remove('active');
      });
    }
    if (this.dom.filterOptionsPopover) {
      this.dom.filterOptionsPopover.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }

    // Category Filter Checkbox listeners
    const bindCategory = (key, chk) => {
      if (chk) {
        chk.addEventListener('change', () => {
          this.filterCategories[key] = chk.checked;
          this.renderFileList();
        });
      }
    };
    bindCategory('included', this.dom.chkFilterIncluded);
    bindCategory('excluded', this.dom.chkFilterExcluded);
    bindCategory('newFiles', this.dom.chkFilterNew);
    bindCategory('modified', this.dom.chkFilterModified);
    bindCategory('deleted', this.dom.chkFilterDeleted);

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
    let isDraggingSidebar = false;
    let isDraggingInspector = false;

    // 1. Sidebar Resizer (Left Sidebar width dragging)
    if (this.dom.sidebarResizer) {
      this.dom.sidebarResizer.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        isDraggingSidebar = true;
        this.dom.sidebarResizer.classList.add('dragging');
        document.body.classList.add('resizing-col');
        e.preventDefault();
      });

      this.dom.sidebarResizer.addEventListener('dblclick', () => {
        this.sidebarWidth = 320;
        document.documentElement.style.setProperty('--sidebar-width', '320px');
        if (this.dom.leftPane) {
          this.dom.leftPane.style.width = '320px';
        }
        localStorage.setItem('gitflow_sidebar_width', '320');
      });
    }

    // 2. Inspector Files Sidebar Resizer (Commit files list width dragging)
    if (this.dom.inspectorResizer) {
      this.dom.inspectorResizer.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        isDraggingInspector = true;
        this.dom.inspectorResizer.classList.add('dragging');
        document.body.classList.add('resizing-col');
        e.preventDefault();
      });

      this.dom.inspectorResizer.addEventListener('dblclick', () => {
        this.inspectorFilesWidth = 250;
        document.documentElement.style.setProperty('--inspector-files-width', '250px');
        if (this.dom.commitFilesSidebar) {
          this.dom.commitFilesSidebar.style.width = '250px';
        }
        localStorage.setItem('gitflow_inspector_width', '250');
      });
    }

    // 3. Height Resizer (Bottom dock)
    this.dom.resizerTop.addEventListener('mousedown', (e) => {
      if (this.dockPosition !== 'bottom') return;
      isDraggingHeight = true;
      this.dom.resizerTop.classList.add('dragging');
      document.body.classList.add('resizing-row');
      e.preventDefault();
    });

    // 4. Width Resizer (Right dock)
    this.dom.resizerLeft.addEventListener('mousedown', (e) => {
      if (this.dockPosition !== 'right') return;
      isDraggingWidth = true;
      this.dom.resizerLeft.classList.add('dragging');
      document.body.classList.add('resizing-col');
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (isDraggingSidebar) {
        if (e.buttons === 0) {
          stopAllDragging();
          return;
        }
        const workspaceRect = this.dom.workspace.getBoundingClientRect();
        let newW = e.clientX - workspaceRect.left;
        const minW = 200;
        const maxW = Math.max(minW, Math.min(800, this.dom.workspace.clientWidth - 200));
        newW = Math.max(minW, Math.min(maxW, newW));
        this.sidebarWidth = newW;
        document.documentElement.style.setProperty('--sidebar-width', `${newW}px`);
        if (this.dom.leftPane) {
          this.dom.leftPane.style.width = `${newW}px`;
        }
      } else if (isDraggingInspector) {
        if (e.buttons === 0) {
          stopAllDragging();
          return;
        }
        const inspectorWorkspace = document.querySelector('.commit-inspector-workspace');
        if (inspectorWorkspace) {
          const rect = inspectorWorkspace.getBoundingClientRect();
          let newW = e.clientX - rect.left;
          const minW = 150;
          const maxW = Math.max(minW, Math.min(650, inspectorWorkspace.clientWidth - 150));
          newW = Math.max(minW, Math.min(maxW, newW));
          this.inspectorFilesWidth = newW;
          document.documentElement.style.setProperty('--inspector-files-width', `${newW}px`);
          if (this.dom.commitFilesSidebar) {
            this.dom.commitFilesSidebar.style.width = `${newW}px`;
          }
        }
      } else if (isDraggingHeight) {
        if (e.buttons === 0) {
          stopAllDragging();
          return;
        }
        const newH = Math.max(150, Math.min(window.innerHeight - 80, window.innerHeight - e.clientY));
        this.drawerHeight = newH;
        document.documentElement.style.setProperty('--drawer-height', `${newH}px`);
        if (this.dom.slideupDrawer) {
          this.dom.slideupDrawer.style.height = `${newH}px`;
        }
        if (window.realTerminal) {
          window.realTerminal.fit();
        }
      } else if (isDraggingWidth) {
        if (e.buttons === 0) {
          stopAllDragging();
          return;
        }
        const newW = Math.max(300, Math.min(window.innerWidth - 120, window.innerWidth - e.clientX));
        this.drawerWidth = newW;
        document.documentElement.style.setProperty('--drawer-width', `${newW}px`);
        if (this.dom.slideupDrawer) {
          this.dom.slideupDrawer.style.width = `${newW}px`;
        }
        if (window.realTerminal) {
          window.realTerminal.fit();
        }
      }
    });

    const stopAllDragging = () => {
      if (isDraggingSidebar) {
        isDraggingSidebar = false;
        if (this.dom.sidebarResizer) this.dom.sidebarResizer.classList.remove('dragging');
        localStorage.setItem('gitflow_sidebar_width', this.sidebarWidth);
      }
      if (isDraggingInspector) {
        isDraggingInspector = false;
        if (this.dom.inspectorResizer) this.dom.inspectorResizer.classList.remove('dragging');
        localStorage.setItem('gitflow_inspector_width', this.inspectorFilesWidth);
      }
      if (isDraggingHeight) {
        isDraggingHeight = false;
        this.dom.resizerTop.classList.remove('dragging');
        localStorage.setItem('gitflow_drawer_height', this.drawerHeight);
        if (window.realTerminal) window.realTerminal.fit();
      }
      if (isDraggingWidth) {
        isDraggingWidth = false;
        this.dom.resizerLeft.classList.remove('dragging');
        localStorage.setItem('gitflow_drawer_width', this.drawerWidth);
        if (window.realTerminal) window.realTerminal.fit();
      }
      document.body.classList.remove('resizing-col', 'resizing-row');
    };

    window.addEventListener('mouseup', stopAllDragging);
  }

  applyDockLayout() {
    document.documentElement.style.setProperty('--drawer-height', `${this.drawerHeight}px`);
    document.documentElement.style.setProperty('--drawer-width', `${this.drawerWidth}px`);

    this.dom.slideupDrawer.classList.remove('dock-bottom', 'dock-right', 'dock-fullscreen');
    this.dom.slideupDrawer.classList.add(`dock-${this.dockPosition}`);

    if (this.dockPosition === 'fullscreen') {
      this.dom.fullscreenIcon.innerHTML = `<svg class="octicon" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M3.75 3.25h8.5a.75.75 0 0 1 .75.75v8a.75.75 0 0 1-.75.75h-8.5a.75.75 0 0 1-.75-.75V4a.75.75 0 0 1 .75-.75Zm.75 1.5v6.5h7V4.75h-7Z"></path></svg>`;
      this.dom.btnToggleFullscreen.title = 'Exit Full Screen';
      this.dom.btnDockPosition.style.display = 'none';
    } else {
      this.dom.fullscreenIcon.innerHTML = `<svg class="octicon" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M1.75 1a.75.75 0 0 0-.75.75v3.5a.75.75 0 0 0 1.5 0V2.5h2.75a.75.75 0 0 0 0-1.5ZM10.75 1a.75.75 0 0 0 0 1.5h2.75v2.75a.75.75 0 0 0 1.5 0v-3.5a.75.75 0 0 0-.75-.75ZM15 10.75a.75.75 0 0 0-1.5 0v2.75h-2.75a.75.75 0 0 0 0 1.5h3.5a.75.75 0 0 0 .75-.75ZM4.5 13.5H1.75a.75.75 0 0 1-.75-.75v-3.5a.75.75 0 0 1 1.5 0v2.75h2.75a.75.75 0 0 1 0 1.5Z"></path></svg>`;
      this.dom.btnToggleFullscreen.title = 'Full Screen';
      this.dom.btnDockPosition.style.display = 'inline-flex';

      if (this.dockPosition === 'bottom') {
        this.dom.dockIcon.innerHTML = `<svg class="octicon" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25H10V2.5ZM11.5 2.5V13.5h2.75a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25Z"></path></svg>`;
        this.dom.btnDockPosition.title = 'Dock to Right';
      } else {
        this.dom.dockIcon.innerHTML = `<svg class="octicon" width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25Zm1.75-.25a.25.25 0 0 0-.25.25V9.5h13V2.75a.25.25 0 0 0-.25-.25ZM1.5 11v2.25c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25V11Z"></path></svg>`;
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
      await this.loadUserProfile();
    } catch (err) {
      console.error('Failed to load initial repository:', err);
    }
  }

  setGlobalBusy(busy) {
    if (this.dom.repoDropdownBtn) this.dom.repoDropdownBtn.disabled = busy;
    if (this.dom.branchDropdownBtn) this.dom.branchDropdownBtn.disabled = busy;
    if (this.dom.btnRefreshStatus) this.dom.btnRefreshStatus.disabled = busy;
    if (this.dom.btnSyncFetch) this.dom.btnSyncFetch.disabled = busy;
    if (this.dom.btnSyncPull) this.dom.btnSyncPull.disabled = busy;
    if (this.dom.btnSyncPush) this.dom.btnSyncPush.disabled = busy;
  }

  async switchRepository(path) {
    if (this.isSwitchingRepo) return;
    this.isSwitchingRepo = true;
    document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));
    this.setGlobalBusy(true);

    const prevRepoName = this.dom.currentRepoName.textContent;
    this.dom.currentRepoName.innerHTML = `<span class="btn-spinner me-1"></span> Opening...`;

    try {
      const res = await fetch(`/api/repo-info?path=${encodeURIComponent(path)}`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        const clean = text.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(clean || 'Server returned invalid response');
      }

      if (data.is_repo) {
        this.currentRepo = data.root_path;
        localStorage.setItem('gitflow_active_repo', this.currentRepo);
        this.updateRepoDisplay(data.name, data.root_path, data.branch);
        this.selectedFile = null;
        await this.refreshStatus();
        await this.loadBranches();
        await this.loadUserProfile();
      } else {
        await this.showAlert(data.error || 'The specified folder is not a valid Git repository.', 'Repository Error');
        this.dom.currentRepoName.textContent = prevRepoName;
      }
    } catch (err) {
      await this.showAlert(err.message, 'Error Switching Repository');
      this.dom.currentRepoName.textContent = prevRepoName;
    } finally {
      this.isSwitchingRepo = false;
      this.setGlobalBusy(false);
    }
  }

  updateRepoDisplay(name, fullPath, branch) {
    if (this.dom.currentRepoName) this.dom.currentRepoName.textContent = name;
    if (this.dom.currentRepoPathDisplay) this.dom.currentRepoPathDisplay.textContent = fullPath;
    this.currentBranch = branch;
    if (this.dom.currentBranchName) this.dom.currentBranchName.textContent = branch;
    if (this.dom.commitBranchBadge) this.dom.commitBranchBadge.textContent = branch;

    // Save into recent repositories history in localStorage
    this.saveRecentRepo(name, fullPath);
  }

  saveRecentRepo(name, path) {
    try {
      let recents = JSON.parse(localStorage.getItem('gitflow_recent_repos') || '[]');
      recents = recents.filter(r => r.path !== path);
      recents.unshift({ name: name, path: path, last_opened: Date.now() });
      if (recents.length > 15) recents = recents.slice(0, 15);
      localStorage.setItem('gitflow_recent_repos', JSON.stringify(recents));
      this.renderRecentReposList();
    } catch (e) { }
  }

  renderRecentReposList() {
    if (!this.dom.itemsRecentRepos) return;
    const filter = (this.dom.repoSearchInput ? this.dom.repoSearchInput.value : '').trim().toLowerCase();

    let recents = [];
    try {
      recents = JSON.parse(localStorage.getItem('gitflow_recent_repos') || '[]');
    } catch (e) { }

    this.dom.itemsRecentRepos.innerHTML = '';
    const filtered = recents.filter(r => !filter || r.name.toLowerCase().includes(filter) || r.path.toLowerCase().includes(filter));

    if (filtered.length > 0) {
      filtered.forEach(r => {
        const row = document.createElement('a');
        row.href = '#';
        row.className = `repo-item-row ${r.path === this.currentRepo ? 'active' : ''}`;
        row.innerHTML = `
          <div class="repo-item-left">
            <svg class="octicon text-muted flex-shrink-0" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 0 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5v-9Zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 0 1 1-1h8ZM5 12.25v3.25a.25.25 0 0 0 .4.2l1.45-1.087a.25.25 0 0 1 .3 0L8.6 15.7a.25.25 0 0 0 .4-.2v-3.25a.25.25 0 0 0-.25-.25h-3.5a.25.25 0 0 0-.25.25Z"></path>
            </svg>
            <span class="repo-item-name" title="${this.escapeHtml(r.path)}">${this.escapeHtml(r.name)}</span>
          </div>
          ${r.path === this.currentRepo ? '<span class="text-primary fw-bold" style="font-size:12px;">●</span>' : ''}
        `;
        row.addEventListener('click', (e) => {
          e.preventDefault();
          this.switchRepository(r.path);
        });
        this.dom.itemsRecentRepos.appendChild(row);
      });
      if (this.dom.groupRecentRepos) this.dom.groupRecentRepos.style.display = 'block';
    } else {
      if (this.dom.groupRecentRepos) this.dom.groupRecentRepos.style.display = 'none';
    }
  }

  async refreshStatus(isSilent = false) {
    if (!this.currentRepo || this.isStatusRefreshing) return;
    this.isStatusRefreshing = true;

    if (!isSilent) {
      this.dom.btnRefreshStatus.style.transform = 'rotate(180deg)';
      setTimeout(() => { this.dom.btnRefreshStatus.style.transform = ''; }, 300);
    }

    try {
      const res = await fetch(`/api/status?path=${encodeURIComponent(this.currentRepo)}`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        console.warn('Invalid JSON from /api/status:', text);
        return;
      }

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

      // Check if status payload actually changed before re-rendering DOM
      this.statusMetadata = {
        remoteUrl: data.remote_url || '',
        githubUrl: data.github_url || '',
        isPublished: !!data.is_published,
        upstreamBranch: data.upstream_branch || '',
        defaultBranch: data.default_branch || 'main'
      };

      const newSignature = JSON.stringify({
        branch: data.branch,
        ahead: data.ahead,
        behind: data.behind,
        is_published: data.is_published,
        files: (data.files || []).map(f => `${f.path}:${f.status}:${f.staged ? 1 : 0}`)
      });

      const hasChanged = newSignature !== this.lastStatusSignature;
      this.lastStatusSignature = newSignature;

      // Sort files alphabetically by path (GitHub Desktop style)
      this.files = (data.files || []).slice().sort((a, b) => {
        return a.path.localeCompare(b.path, undefined, { sensitivity: 'base', numeric: true });
      });

      if (hasChanged || !isSilent) {
        this.renderFileList();
        this.validateCommitButton();

        // If previously selected file still exists, reload diff
        if (this.selectedFile) {
          const stillPresent = this.files.find(f => f.path === this.selectedFile.path);
          if (stillPresent) {
            // Keep object up-to-date with staging state
            this.selectedFile = stillPresent;
            this.loadFileDiff(stillPresent);
          } else {
            this.selectedFile = null;
            this.clearDiff();
          }
        }

        await this.loadStashes();
        await this.loadLastCommit();
      }
    } catch (err) {
      console.error('Failed to refresh status:', err);
    } finally {
      this.isStatusRefreshing = false;
    }
  }

  renderFileList() {
    this.dom.changesCount.textContent = this.files.length;
    this.dom.fileListContainer.innerHTML = '';

    // Update Category Counts in Filter Popover
    const countIncluded = this.files.filter(f => f.staged).length;
    const countExcluded = this.files.filter(f => !f.staged).length;
    const countNew = this.files.filter(f => f.status === 'untracked' || f.status === 'added').length;
    const countModified = this.files.filter(f => f.status === 'modified' || f.status === 'renamed').length;
    const countDeleted = this.files.filter(f => f.status === 'deleted').length;

    if (this.dom.countFilterIncluded) this.dom.countFilterIncluded.textContent = countIncluded;
    if (this.dom.countFilterExcluded) this.dom.countFilterExcluded.textContent = countExcluded;
    if (this.dom.countFilterNew) this.dom.countFilterNew.textContent = countNew;
    if (this.dom.countFilterModified) this.dom.countFilterModified.textContent = countModified;
    if (this.dom.countFilterDeleted) this.dom.countFilterDeleted.textContent = countDeleted;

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
      this.clearDiff();
      return;
    }

    const stagedCount = countIncluded;
    this.dom.statusSummaryText.textContent = `${stagedCount} staged`;
    this.dom.masterStageCheckbox.checked = stagedCount === this.files.length;
    this.dom.masterStageCheckbox.indeterminate = stagedCount > 0 && stagedCount < this.files.length;

    // Apply Filter Text & Category Filters
    const anyCategoryActive = Object.values(this.filterCategories).some(v => v);
    const visibleFiles = this.files.filter(file => {
      // 1. Text filter
      if (this.filterText) {
        const pathLower = file.path.toLowerCase().replace(/\\/g, '/');
        const winPathLower = file.path.toLowerCase().replace(/\//g, '\\');
        const nameLower = file.name.toLowerCase();
        if (!pathLower.includes(this.filterText) && !winPathLower.includes(this.filterText) && !nameLower.includes(this.filterText)) {
          return false;
        }
      }

      // 2. Category checkboxes
      if (anyCategoryActive) {
        let matchCategory = false;
        if (this.filterCategories.included && file.staged) matchCategory = true;
        if (this.filterCategories.excluded && !file.staged) matchCategory = true;
        if (this.filterCategories.newFiles && (file.status === 'untracked' || file.status === 'added')) matchCategory = true;
        if (this.filterCategories.modified && (file.status === 'modified' || file.status === 'renamed')) matchCategory = true;
        if (this.filterCategories.deleted && file.status === 'deleted') matchCategory = true;
        if (!matchCategory) return false;
      }

      return true;
    });

    if (visibleFiles.length === 0) {
      this.dom.fileListContainer.innerHTML = `
        <div class="p-4 text-center text-muted" style="font-size: 12px;">
          No files match current filter criteria.
        </div>
      `;
      return;
    }

    visibleFiles.forEach(file => {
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

      // Format Windows-style path (public\css\app.css) with directory dimmed and filename highlighted (GitHub Desktop style)
      const normalizedPath = file.path.replace(/\//g, '\\');
      const lastSlashIndex = normalizedPath.lastIndexOf('\\');

      const pathContainer = document.createElement('div');
      pathContainer.className = 'file-path-container flex-grow-1 text-truncate';
      pathContainer.title = normalizedPath;

      if (lastSlashIndex !== -1) {
        const dirPart = normalizedPath.substring(0, lastSlashIndex + 1);
        const namePart = normalizedPath.substring(lastSlashIndex + 1);

        const dirSpan = document.createElement('span');
        dirSpan.className = 'file-path-dir';
        dirSpan.textContent = dirPart;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'file-path-name';
        nameSpan.textContent = namePart;

        pathContainer.appendChild(dirSpan);
        pathContainer.appendChild(nameSpan);
      } else {
        const nameSpan = document.createElement('span');
        nameSpan.className = 'file-path-name';
        nameSpan.textContent = normalizedPath;
        pathContainer.appendChild(nameSpan);
      }

      // GitHub Desktop status icon (Square icon with +, dot, -, or arrow)
      const statusIcon = this.getFileStatusIcon(file.status);

      item.appendChild(cb);
      item.appendChild(pathContainer);
      item.appendChild(statusIcon);

      item.addEventListener('click', () => {
        this.dom.fileListContainer.querySelectorAll('.file-item').forEach(el => el.classList.remove('selected'));
        item.classList.add('selected');
        this.selectedFile = file;
        this.loadFileDiff(file);
      });

      // Context menu on right click
      item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.showFileContextMenu(e.clientX, e.clientY, file);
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
      this.showAlert('Failed to stage file: ' + err.message, 'Staging Error');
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
      this.showAlert('Failed to stage all files: ' + err.message, 'Staging Error');
    }
  }

  getFileStatusIcon(status) {
    const iconSpan = document.createElement('span');
    iconSpan.className = `file-status-icon status-${status}`;

    let title = 'Modified';
    let svgPath = '';

    if (status === 'untracked' || status === 'added') {
      title = status === 'untracked' ? 'Untracked' : 'Added';
      // GitHub Desktop diff-added square icon with +
      svgPath = '<path d="M13.25 1.5H2.75A1.25 1.25 0 0 0 1.5 2.75v10.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V2.75c0-.69-.56-1.25-1.25-1.25ZM2.75 3h10.5v10.5H2.75V3Zm5.75 2.5a.75.75 0 0 0-1.5 0V7.5H4.5a.75.75 0 0 0 0 1.5H7v2.5a.75.75 0 0 0 1.5 0V9h2.5a.75.75 0 0 0 0-1.5H8.5V5.5Z"></path>';
    } else if (status === 'deleted') {
      title = 'Deleted';
      // GitHub Desktop diff-removed square icon with -
      svgPath = '<path d="M13.25 1.5H2.75A1.25 1.25 0 0 0 1.5 2.75v10.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V2.75c0-.69-.56-1.25-1.25-1.25ZM2.75 3h10.5v10.5H2.75V3Zm1.75 4.25a.75.75 0 0 0 0 1.5h7a.75.75 0 0 0 0-1.5h-7Z"></path>';
    } else if (status === 'renamed') {
      title = 'Renamed';
      // GitHub Desktop diff-renamed square icon with arrow
      svgPath = '<path d="M13.25 1.5H2.75A1.25 1.25 0 0 0 1.5 2.75v10.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V2.75c0-.69-.56-1.25-1.25-1.25ZM2.75 3h10.5v10.5H2.75V3Zm3.47 2.22a.75.75 0 0 0-1.06 1.06L6.94 8l-1.78 1.72a.75.75 0 1 0 1.06 1.06l2.31-2.25a.75.75 0 0 0 0-1.06L6.22 5.22Z"></path>';
    } else if (status === 'conflicted') {
      title = 'Conflicted';
      svgPath = '<path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm9 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm-.25-6.25a.75.75 0 0 0-1.5 0v3.5a.75.75 0 0 0 1.5 0v-3.5Z"></path>';
    } else {
      // Modified - GitHub Desktop diff-modified square icon with circle/bullet
      title = 'Modified';
      svgPath = '<path d="M2.75 1.5h10.5c.69 0 1.25.56 1.25 1.25v10.5c0 .69-.56 1.25-1.25 1.25H2.75A1.25 1.25 0 0 1 1.5 13.25V2.75c0-.69.56-1.25 1.25-1.25ZM2.75 3v10.5h10.5V3H2.75ZM8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"></path>';
    }

    iconSpan.title = title;
    iconSpan.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">${svgPath}</svg>`;
    return iconSpan;
  }

  async loadFileDiff(file) {
    if (this.dom.diffEmptyState) this.dom.diffEmptyState.style.display = 'none';
    if (this.dom.noChangesState) this.dom.noChangesState.style.display = 'none';
    this.dom.diffContent.style.display = 'block';
    if (this.dom.diffFileHeader) {
      this.dom.diffFileHeader.style.display = 'flex';
      this.dom.diffHeaderFileName.textContent = file.path.replace(/\//g, '\\');
      this.dom.diffHeaderStatusBadge.className = `file-status-badge status-${file.status}`;
      this.dom.diffHeaderStatusBadge.textContent = file.status;
    }
    this.dom.diffContent.innerHTML = '<div class="p-3 text-muted">Loading preview...</div>';

    try {
      const wsParam = this.diffOptions.hideWhitespace ? '&hide_whitespace=1' : '';
      const res = await fetch(`/api/diff?path=${encodeURIComponent(this.currentRepo)}&file=${encodeURIComponent(file.path)}&staged=${file.staged ? 1 : 0}${wsParam}`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        this.dom.diffContent.innerHTML = `<div class="p-4 text-center text-muted">Unable to parse diff output.</div>`;
        return;
      }
      this.currentRawDiffData = data;
      this.renderDiff(data, file.path);
    } catch (err) {
      this.dom.diffContent.innerHTML = `<div class="p-3 text-danger">Failed to load diff: ${err.message}</div>`;
    }
  }

  renderDiff(data, filePath, targetContainer = null) {
    const container = targetContainer || this.dom.diffContent;
    if (!container) return;

    if (data.is_image && data.image_url) {
      container.innerHTML = `
        <div class="diff-image-preview-container">
          <img src="${data.image_url}" class="diff-image-preview" alt="${this.escapeHtml(filePath)}">
        </div>
      `;
      return;
    }

    if (data.is_binary) {
      container.innerHTML = `
        <div class="diff-binary-card">
          <svg class="octicon text-muted mb-2" width="40" height="40" viewBox="0 0 16 16" fill="currentColor"><path d="M2.75 1.5a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25V5.94a.25.25 0 0 0-.073-.177L9.937 2.023A.25.25 0 0 0 9.76 1.95H2.75Zm-1.75.25A1.75 1.75 0 0 1 2.75 0h7.01c.465 0 .91.185 1.238.513l3.488 3.487c.328.328.514.773.514 1.238v9.012A1.75 1.75 0 0 1 13.25 16H2.75A1.75 1.75 0 0 1 1 14.25V1.75ZM6 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-1.5.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1ZM13 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-1.5.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1ZM8 12.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-1.5.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1Z"></path></svg>
          <div style="font-size: 15px; font-weight: 600; color: #fff; margin-bottom: 6px;">Binary file not shown</div>
          <div style="font-size: 12px; color: var(--text-muted); line-height: 1.5;">
            GitFlow Desktop cannot display visual diffs for binary files (<b>${this.escapeHtml(filePath)}</b>).
          </div>
        </div>
      `;
      return;
    }

    const rawDiff = data.diff || '';
    if (!rawDiff || !rawDiff.trim()) {
      container.innerHTML = `
        <div class="diff-binary-card">
          <svg class="octicon text-muted mb-2" width="40" height="40" viewBox="0 0 16 16" fill="currentColor"><path d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.793V4.25c0 .138.112.25.25.25h2.457ZM4.75 8a.75.75 0 0 1 .75-.75h5a.75.75 0 0 1 0 1.5h-5A.75.75 0 0 1 4.75 8Zm0 3a.75.75 0 0 1 .75-.75h5a.75.75 0 0 1 0 1.5h-5A.75.75 0 0 1 4.75 11Z"></path></svg>
          <div style="font-size: 15px; font-weight: 600; color: #fff; margin-bottom: 6px;">No changes to display</div>
          <div style="font-size: 12px; color: var(--text-muted); line-height: 1.5;">
            The file <b>${this.escapeHtml(filePath)}</b> is clean or empty in working copy.
          </div>
        </div>
      `;
      return;
    }

    let diffState = data._parsedDiffState;
    if (!diffState || diffState.rawDiff !== rawDiff) {
      const parsed = this.parseDiffToHunks(rawDiff, data.file_content);
      diffState = {
        rawDiff: rawDiff,
        hunks: parsed.hunks,
        contentLines: parsed.contentLines,
        filePath: filePath,
        fileContent: data.file_content,
        container: container,
        isWholeExpanded: false
      };
      data._parsedDiffState = diffState;
    }

    this.renderParsedDiff(diffState, container);
  }

  parseDiffToHunks(diffText, fileContent) {
    if (!diffText || typeof diffText !== 'string') return { hunks: [], contentLines: [] };

    let contentLines = [];
    if (fileContent && typeof fileContent === 'string') {
      const normalized = fileContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      contentLines = normalized.split('\n');
    }

    const lines = diffText.split('\n');
    const hunks = [];
    let currentHunk = null;
    let oldLine = 0;
    let newLine = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.startsWith('@@')) {
        const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
        if (match) {
          const oldStart = parseInt(match[1], 10);
          const oldCount = match[2] !== undefined ? parseInt(match[2], 10) : 1;
          const newStart = parseInt(match[3], 10);
          const newCount = match[4] !== undefined ? parseInt(match[4], 10) : 1;
          const heading = match[5] || '';

          oldLine = oldStart;
          newLine = newStart;

          currentHunk = {
            header: {
              oldStartLine: oldStart,
              oldLineCount: oldCount,
              newStartLine: newStart,
              newLineCount: newCount,
              headingText: heading,
              raw: line
            },
            lines: [],
            expansionType: 'none',
            isDummy: false
          };
          hunks.push(currentHunk);
          continue;
        }
      }

      if (!currentHunk) {
        continue;
      }

      if (line.startsWith('+') && !line.startsWith('+++')) {
        currentHunk.lines.push({
          type: 'add',
          oldNum: '',
          newNum: newLine,
          text: line,
          content: line.substring(1)
        });
        newLine++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        currentHunk.lines.push({
          type: 'del',
          oldNum: oldLine,
          newNum: '',
          text: line,
          content: line.substring(1)
        });
        oldLine++;
      } else if (line.startsWith(' ') || (!line.startsWith('\\') && line.length > 0)) {
        currentHunk.lines.push({
          type: 'context',
          oldNum: oldLine,
          newNum: newLine,
          text: line,
          content: line.startsWith(' ') ? line.substring(1) : line
        });
        oldLine++;
        newLine++;
      } else if (line.startsWith('\\')) {
        currentHunk.lines.push({
          type: 'info',
          oldNum: '',
          newNum: '',
          text: line,
          content: line
        });
      }
    }

    this.computeIntralineDiffs(hunks);
    this.recomputeHunkExpansionTypes(hunks, contentLines);

    return { hunks, contentLines };
  }

  computeIntralineDiffs(hunks) {
    if (!hunks) return;
    hunks.forEach(hunk => {
      const lines = hunk.lines || [];
      let i = 0;
      while (i < lines.length) {
        if (lines[i].type === 'del') {
          const dels = [];
          while (i < lines.length && lines[i].type === 'del') {
            dels.push(lines[i]);
            i++;
          }
          const adds = [];
          while (i < lines.length && lines[i].type === 'add') {
            adds.push(lines[i]);
            i++;
          }

          if (dels.length > 0 && adds.length > 0) {
            const pairCount = Math.min(dels.length, adds.length);
            for (let p = 0; p < pairCount; p++) {
              this.applyWordDiffHighlight(dels[p], adds[p]);
            }
          }
        } else {
          i++;
        }
      }
    });
  }

  applyWordDiffHighlight(delItem, addItem) {
    const delText = delItem.content || '';
    const addText = addItem.content || '';

    // Find common prefix
    let prefixLen = 0;
    const minLen = Math.min(delText.length, addText.length);
    while (prefixLen < minLen && delText[prefixLen] === addText[prefixLen]) {
      prefixLen++;
    }

    // Find common suffix
    let suffixLen = 0;
    while (
      suffixLen < (minLen - prefixLen) &&
      delText[delText.length - 1 - suffixLen] === addText[addText.length - 1 - suffixLen]
    ) {
      suffixLen++;
    }

    const delPrefix = delText.substring(0, prefixLen);
    const delMiddle = delText.substring(prefixLen, delText.length - suffixLen);
    const delSuffix = delText.substring(delText.length - suffixLen);

    const addPrefix = addText.substring(0, prefixLen);
    const addMiddle = addText.substring(prefixLen, addText.length - suffixLen);
    const addSuffix = addText.substring(addText.length - suffixLen);

    if (delMiddle.length > 0) {
      delItem.html = `-${this.escapeHtml(delPrefix)}<span class="diff-char-del">${this.escapeHtml(delMiddle)}</span>${this.escapeHtml(delSuffix)}`;
    }
    if (addMiddle.length > 0) {
      addItem.html = `+${this.escapeHtml(addPrefix)}<span class="diff-char-add">${this.escapeHtml(addMiddle)}</span>${this.escapeHtml(addSuffix)}`;
    }
  }

  recomputeHunkExpansionTypes(hunks, contentLines) {
    if (!hunks || !hunks.length) return;

    // Remove any existing dummy hunks at the end
    while (hunks.length && hunks[hunks.length - 1].isDummy) {
      hunks.pop();
    }

    const canExpand = contentLines && contentLines.length > 0;

    for (let i = 0; i < hunks.length; i++) {
      const hunk = hunks[i];
      if (!canExpand) {
        hunk.expansionType = 'none';
        continue;
      }

      if (i === 0) {
        if (hunk.header.oldStartLine > 1 && hunk.header.newStartLine > 1) {
          hunk.expansionType = 'up';
        } else {
          hunk.expansionType = 'none';
        }
      } else {
        const prevHunk = hunks[i - 1];
        const prevEnd = prevHunk.header.newStartLine + prevHunk.header.newLineCount;
        const gap = hunk.header.newStartLine - prevEnd;

        if (gap <= 0) {
          hunk.expansionType = 'none';
        } else if (gap <= 20) {
          hunk.expansionType = 'short';
        } else {
          hunk.expansionType = 'both';
        }
      }
    }

    // Check if bottom dummy hunk is needed
    if (canExpand && hunks.length > 0) {
      const lastHunk = hunks[hunks.length - 1];
      const lastNewEnd = lastHunk.header.newStartLine + lastHunk.header.newLineCount;
      if (lastNewEnd <= contentLines.length) {
        const dummyOldStart = lastHunk.header.oldStartLine + lastHunk.header.oldLineCount;
        const dummyNewStart = lastNewEnd;
        hunks.push({
          header: {
            oldStartLine: dummyOldStart,
            oldLineCount: 0,
            newStartLine: dummyNewStart,
            newLineCount: 0,
            headingText: '',
            raw: ''
          },
          lines: [],
          expansionType: 'down',
          isDummy: true
        });
      }
    }
  }

  expandHunk(diffState, hunkIndex, direction, targetContainer = null, customStep = 20) {
    const { hunks, contentLines } = diffState;
    if (!hunks || !contentLines || !contentLines.length) return;

    const step = customStep || 20;

    if (direction === 'short') {
      this.expandHunk(diffState, hunkIndex, 'up', targetContainer, 999999);
      return;
    }

    if (direction === 'up') {
      const hunk = hunks[hunkIndex];
      if (!hunk || hunk.isDummy) return;

      const prevHunk = hunkIndex > 0 ? hunks[hunkIndex - 1] : null;
      const upLimit = prevHunk ? (prevHunk.header.newStartLine + prevHunk.header.newLineCount) : 1;

      const curNewStart = hunk.header.newStartLine;
      const curOldStart = hunk.header.oldStartLine;

      const from = Math.max(upLimit, curNewStart - step);
      const to = curNewStart;
      const linesToAdd = contentLines.slice(from - 1, to - 1);
      const numAdded = linesToAdd.length;

      if (numAdded === 0) return;

      const newLines = [];
      for (let i = 0; i < numAdded; i++) {
        const newNum = from + i;
        const oldNum = curOldStart - (numAdded - i);
        newLines.push({
          type: 'context',
          oldNum: oldNum,
          newNum: newNum,
          text: ' ' + linesToAdd[i],
          content: linesToAdd[i]
        });
      }

      hunk.lines.unshift(...newLines);
      hunk.header.oldStartLine -= numAdded;
      hunk.header.oldLineCount += numAdded;
      hunk.header.newStartLine -= numAdded;
      hunk.header.newLineCount += numAdded;

      // Check if merged with prevHunk
      if (from === upLimit && prevHunk) {
        prevHunk.lines.push(...hunk.lines);
        prevHunk.header.oldLineCount += hunk.header.oldLineCount;
        prevHunk.header.newLineCount += hunk.header.newLineCount;
        hunks.splice(hunkIndex, 1);
      }
    } else if (direction === 'down') {
      let targetIndex = hunkIndex;
      if (hunks[hunkIndex] && hunks[hunkIndex].isDummy) {
        targetIndex = hunkIndex - 1;
      }
      const hunk = hunks[targetIndex];
      if (!hunk) return;

      const nextHunk = (targetIndex + 1 < hunks.length && !hunks[targetIndex + 1].isDummy) ? hunks[targetIndex + 1] : null;
      const curNewEnd = hunk.header.newStartLine + hunk.header.newLineCount;
      const curOldEnd = hunk.header.oldStartLine + hunk.header.oldLineCount;
      const downLimit = nextHunk ? nextHunk.header.newStartLine : (contentLines.length + 1);

      const from = curNewEnd;
      const to = Math.min(downLimit, curNewEnd + step);
      const linesToAdd = contentLines.slice(from - 1, to - 1);
      const numAdded = linesToAdd.length;

      if (numAdded === 0) return;

      const newLines = [];
      for (let i = 0; i < numAdded; i++) {
        const newNum = curNewEnd + i;
        const oldNum = curOldEnd + i;
        newLines.push({
          type: 'context',
          oldNum: oldNum,
          newNum: newNum,
          text: ' ' + linesToAdd[i],
          content: linesToAdd[i]
        });
      }

      hunk.lines.push(...newLines);
      hunk.header.oldLineCount += numAdded;
      hunk.header.newLineCount += numAdded;

      // Check if merged with nextHunk
      if (to === downLimit && nextHunk) {
        hunk.lines.push(...nextHunk.lines);
        hunk.header.oldLineCount += nextHunk.header.oldLineCount;
        hunk.header.newLineCount += nextHunk.header.newLineCount;
        hunks.splice(targetIndex + 1, 1);
      }
    }

    this.recomputeHunkExpansionTypes(hunks, contentLines);
    this.renderParsedDiff(diffState, targetContainer);
  }

  toggleExpandWholeDiff(mode = 'changes') {
    let data, container, textEl;
    if (mode === 'pr') {
      data = this.currentPrDiffData;
      container = this.dom.prDiffContent;
      textEl = this.dom.btnPrDiffExpandAllText;
    } else if (mode === 'inspector') {
      data = this.currentInspectorDiffData;
      container = this.dom.inspectorDiffContent;
      textEl = this.dom.btnInspectorExpandAllText;
    } else {
      data = this.currentRawDiffData;
      container = this.dom.diffContent;
      textEl = this.dom.btnDiffExpandAllText;
    }

    if (!data || !data._parsedDiffState) return;

    const diffState = data._parsedDiffState;
    const { contentLines } = diffState;
    if (!contentLines || !contentLines.length) return;

    if (diffState.isWholeExpanded) {
      const parsed = this.parseDiffToHunks(diffState.rawDiff, diffState.fileContent);
      diffState.hunks = parsed.hunks;
      diffState.isWholeExpanded = false;
      if (textEl) textEl.textContent = 'Expand whole file';
      this.renderParsedDiff(diffState, container);
    } else {
      diffState.isWholeExpanded = true;
      if (textEl) textEl.textContent = 'Collapse to changes';
      let guard = 0;
      while (guard++ < 200) {
        const hunks = diffState.hunks;
        if (hunks.length === 0) break;

        const first = hunks[0];
        if (first.expansionType === 'up') {
          this.expandHunk(diffState, 0, 'up', container, 999999);
          continue;
        }

        if (hunks.length > 1) {
          if (hunks[1].isDummy) {
            this.expandHunk(diffState, 1, 'down', container, 999999);
          } else {
            this.expandHunk(diffState, 1, 'short', container, 999999);
          }
          continue;
        }

        // Only 1 hunk remaining
        if (hunks.length === 2 && hunks[1].isDummy) {
          this.expandHunk(diffState, 1, 'down', container, 999999);
          continue;
        }

        break;
      }
      this.renderParsedDiff(diffState, container);
    }
  }

  renderParsedDiff(diffState, targetContainer = null) {
    const container = targetContainer || diffState.container || this.dom.diffContent;
    if (!container) return;

    diffState.container = container;

    if (this.diffOptions.display === 'split') {
      this.renderParsedSplitDiff(diffState, container);
      return;
    }

    const { hunks } = diffState;
    let html = '';

    const iconFoldUp = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M7.823 1.677 4.927 4.573A.25.25 0 0 0 5.104 5H7.25v3.236a.75.75 0 1 0 1.5 0V5h2.146a.25.25 0 0 0 .177-.427L8.177 1.677a.25.25 0 0 0-.354 0ZM13.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Zm-3.75.75a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1-.75-.75ZM7.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5ZM4 11.75a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1-.75-.75ZM1.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Z"/></svg>`;
    const iconFoldDown = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="m8.177 14.323 2.896-2.896a.25.25 0 0 0-.177-.427H8.75V7.764a.75.75 0 1 0-1.5 0V11H5.104a.25.25 0 0 0-.177.427l2.896 2.896a.25.25 0 0 0 .354 0ZM2.25 5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 4.25a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5a.75.75 0 0 1 .75.75ZM8.25 5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 4.25a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5a.75.75 0 0 1 .75.75Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"/></svg>`;
    const iconFoldAll = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M10.896 2H8.75V.75a.75.75 0 0 0-1.5 0V2H5.104a.25.25 0 0 0-.177.427l2.896 2.896a.25.25 0 0 0 .354 0l2.896-2.896A.25.25 0 0 0 10.896 2ZM8.75 15.25a.75.75 0 0 1-1.5 0V14H5.104a.25.25 0 0 1-.177-.427l2.896-2.896a.25.25 0 0 1 .354 0l2.896 2.896a.25.25 0 0 1-.177.427H8.75v1.25Zm-6.5-6.5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 6 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 12 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"/></svg>`;

    for (let idx = 0; idx < hunks.length; idx++) {
      const hunk = hunks[idx];

      if (hunk.isDummy) {
        html += `
          <div class="diff-line diff-line-hunk diff-line-expand-bottom">
            <div class="diff-hunk-expansion-gutter">
              <button type="button" class="diff-hunk-expand-btn" data-action="down" data-hunk="${idx}" data-tooltip="Expand Down" aria-label="Expand Down">
                ${iconFoldDown}
              </button>
            </div>
            <span class="diff-line-content"></span>
          </div>
        `;
        continue;
      }

      let gutterHtml = '';
      if (hunk.expansionType === 'up') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn" data-action="up" data-hunk="${idx}" data-tooltip="Expand Up" aria-label="Expand Up">
            ${iconFoldUp}
          </button>
        `;
      } else if (hunk.expansionType === 'short') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn" data-action="short" data-hunk="${idx}" data-tooltip="Expand All" aria-label="Expand All">
            ${iconFoldAll}
          </button>
        `;
      } else if (hunk.expansionType === 'both') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn me-1" data-action="down" data-hunk="${idx - 1}" data-tooltip="Expand Down" aria-label="Expand Down">
            ${iconFoldDown}
          </button>
          <button type="button" class="diff-hunk-expand-btn" data-action="up" data-hunk="${idx}" data-tooltip="Expand Up" aria-label="Expand Up">
            ${iconFoldUp}
          </button>
        `;
      }

      const headerText = `@@ -${hunk.header.oldStartLine},${hunk.header.oldLineCount} +${hunk.header.newStartLine},${hunk.header.newLineCount} @@${hunk.header.headingText}`;

      html += `
        <div class="diff-line diff-line-hunk">
          <div class="diff-hunk-expansion-gutter">
            ${gutterHtml}
          </div>
          <span class="diff-line-content">${this.escapeHtml(headerText)}</span>
        </div>
      `;

      for (let l = 0; l < hunk.lines.length; l++) {
        const item = hunk.lines[l];
        let lineClass = '';
        if (item.type === 'add') lineClass = 'diff-line-add';
        else if (item.type === 'del') lineClass = 'diff-line-del';

        html += `
          <div class="diff-line ${lineClass}">
            <span class="diff-line-num">${item.oldNum || ''}</span>
            <span class="diff-line-num">${item.newNum || ''}</span>
            <span class="diff-line-content">${item.html || this.escapeHtml(item.text)}</span>
          </div>
        `;
      }
    }

    container.innerHTML = html;
    this.bindDiffExpansionEvents(container, diffState);
  }

  renderParsedSplitDiff(diffState, targetContainer = null) {
    const container = targetContainer || diffState.container || this.dom.diffContent;
    if (!container) return;

    diffState.container = container;

    const { hunks } = diffState;
    let rowsHtml = '';

    const iconFoldUp = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M7.823 1.677 4.927 4.573A.25.25 0 0 0 5.104 5H7.25v3.236a.75.75 0 1 0 1.5 0V5h2.146a.25.25 0 0 0 .177-.427L8.177 1.677a.25.25 0 0 0-.354 0ZM13.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Zm-3.75.75a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1-.75-.75ZM7.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5ZM4 11.75a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1-.75-.75ZM1.75 11a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Z"/></svg>`;
    const iconFoldDown = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="m8.177 14.323 2.896-2.896a.25.25 0 0 0-.177-.427H8.75V7.764a.75.75 0 1 0-1.5 0V11H5.104a.25.25 0 0 0-.177.427l2.896 2.896a.25.25 0 0 0 .354 0ZM2.25 5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 4.25a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5a.75.75 0 0 1 .75.75ZM8.25 5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 4.25a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5a.75.75 0 0 1 .75.75Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"/></svg>`;
    const iconFoldAll = `<svg class="octicon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M10.896 2H8.75V.75a.75.75 0 0 0-1.5 0V2H5.104a.25.25 0 0 0-.177.427l2.896 2.896a.25.25 0 0 0 .354 0l2.896-2.896A.25.25 0 0 0 10.896 2ZM8.75 15.25a.75.75 0 0 1-1.5 0V14H5.104a.25.25 0 0 1-.177-.427l2.896-2.896a.25.25 0 0 1 .354 0l2.896 2.896a.25.25 0 0 1-.177.427H8.75v1.25Zm-6.5-6.5a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 6 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 12 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"/></svg>`;

    for (let idx = 0; idx < hunks.length; idx++) {
      const hunk = hunks[idx];

      if (hunk.isDummy) {
        rowsHtml += `
          <div class="split-diff-hunk diff-line-expand-bottom d-flex align-items-center">
            <div class="diff-hunk-expansion-gutter me-2">
              <button type="button" class="diff-hunk-expand-btn" data-action="down" data-hunk="${idx}" data-tooltip="Expand Down" aria-label="Expand Down">
                ${iconFoldDown}
              </button>
            </div>
            <span></span>
          </div>
        `;
        continue;
      }

      let gutterHtml = '';
      if (hunk.expansionType === 'up') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn" data-action="up" data-hunk="${idx}" data-tooltip="Expand Up" aria-label="Expand Up">
            ${iconFoldUp}
          </button>
        `;
      } else if (hunk.expansionType === 'short') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn" data-action="short" data-hunk="${idx}" data-tooltip="Expand All" aria-label="Expand All">
            ${iconFoldAll}
          </button>
        `;
      } else if (hunk.expansionType === 'both') {
        gutterHtml = `
          <button type="button" class="diff-hunk-expand-btn me-1" data-action="down" data-hunk="${idx - 1}" data-tooltip="Expand Down" aria-label="Expand Down">
            ${iconFoldDown}
          </button>
          <button type="button" class="diff-hunk-expand-btn" data-action="up" data-hunk="${idx}" data-tooltip="Expand Up" aria-label="Expand Up">
            ${iconFoldUp}
          </button>
        `;
      }

      const headerText = `@@ -${hunk.header.oldStartLine},${hunk.header.oldLineCount} +${hunk.header.newStartLine},${hunk.header.newLineCount} @@${hunk.header.headingText}`;

      rowsHtml += `
        <div class="split-diff-hunk d-flex align-items-center">
          <div class="diff-hunk-expansion-gutter me-2">
            ${gutterHtml}
          </div>
          <span>${this.escapeHtml(headerText)}</span>
        </div>
      `;

      let pendingDel = [];
      let pendingAdd = [];

      const flushSplitPending = () => {
        const maxLen = Math.max(pendingDel.length, pendingAdd.length);
        for (let k = 0; k < maxLen; k++) {
          const del = pendingDel[k];
          const add = pendingAdd[k];

          const leftHtml = del ? `
            <div class="split-diff-pane left-pane diff-line-del">
              <span class="diff-line-num">${del.oldNum || ''}</span>
              <span class="diff-line-content">${del.html || this.escapeHtml(del.text)}</span>
            </div>
          ` : `
            <div class="split-diff-pane left-pane split-diff-empty">
              <span class="diff-line-num"></span>
              <span class="diff-line-content"></span>
            </div>
          `;

          const rightHtml = add ? `
            <div class="split-diff-pane diff-line-add">
              <span class="diff-line-num">${add.newNum || ''}</span>
              <span class="diff-line-content">${add.html || this.escapeHtml(add.text)}</span>
            </div>
          ` : `
            <div class="split-diff-pane split-diff-empty">
              <span class="diff-line-num"></span>
              <span class="diff-line-content"></span>
            </div>
          `;

          rowsHtml += `<div class="split-diff-row">${leftHtml}${rightHtml}</div>`;
        }
        pendingDel = [];
        pendingAdd = [];
      };

      for (let l = 0; l < hunk.lines.length; l++) {
        const item = hunk.lines[l];
        if (item.type === 'del') {
          pendingDel.push(item);
        } else if (item.type === 'add') {
          pendingAdd.push(item);
        } else if (item.type === 'context') {
          flushSplitPending();
          rowsHtml += `
            <div class="split-diff-row">
              <div class="split-diff-pane left-pane">
                <span class="diff-line-num">${item.oldNum || ''}</span>
                <span class="diff-line-content">${this.escapeHtml(item.text)}</span>
              </div>
              <div class="split-diff-pane">
                <span class="diff-line-num">${item.newNum || ''}</span>
                <span class="diff-line-content">${this.escapeHtml(item.text)}</span>
              </div>
            </div>
          `;
        }
      }
      flushSplitPending();
    }

    container.innerHTML = `<div class="split-diff-wrapper">${rowsHtml}</div>`;
    this.bindDiffExpansionEvents(container, diffState);
  }

  bindDiffExpansionEvents(container, diffState) {
    const tooltip = this.dom.diffTooltip || document.getElementById('diffTooltip');

    container.querySelectorAll('.diff-hunk-expand-btn').forEach(btn => {
      btn.addEventListener('mouseenter', () => {
        if (!tooltip) return;
        const tipText = btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label');
        if (!tipText) return;

        tooltip.textContent = tipText;
        tooltip.style.display = 'block';

        const rect = btn.getBoundingClientRect();
        const tooltipW = tooltip.offsetWidth;
        const tooltipH = tooltip.offsetHeight;

        let left = rect.left + rect.width / 2 - tooltipW / 2;
        left = Math.max(8, Math.min(window.innerWidth - tooltipW - 8, left));

        if (rect.bottom + tooltipH + 10 > window.innerHeight) {
          tooltip.style.top = `${rect.top - tooltipH - 6}px`;
          tooltip.classList.add('tooltip-top');
        } else {
          tooltip.style.top = `${rect.bottom + 6}px`;
          tooltip.classList.remove('tooltip-top');
        }
        tooltip.style.left = `${left}px`;
      });

      btn.addEventListener('mouseleave', () => {
        if (tooltip) tooltip.style.display = 'none';
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (tooltip) tooltip.style.display = 'none';
        const action = btn.getAttribute('data-action');
        const hunkIdx = parseInt(btn.getAttribute('data-hunk'), 10);
        this.expandHunk(diffState, hunkIdx, action, container);
      });
    });
  }

  clearDiff() {
    if (this.dom.diffFileHeader) {
      this.dom.diffFileHeader.style.display = 'none';
    }
    if (this.dom.diffContent) {
      this.dom.diffContent.style.display = 'none';
      this.dom.diffContent.innerHTML = '';
    }

    if (this.files.length === 0) {
      if (this.dom.diffEmptyState) this.dom.diffEmptyState.style.display = 'none';
      this.renderNoChangesSuggestions();
    } else {
      if (this.dom.noChangesState) this.dom.noChangesState.style.display = 'none';
      if (this.dom.diffEmptyState) this.dom.diffEmptyState.style.display = 'block';
    }
  }

  setPreferredPrAction(action) {
    this.preferredPrAction = action;
    localStorage.setItem('gitflow_preferred_pr_action', action);
    this.updatePrActionUI();
  }

  updatePrActionUI() {
    if (!this.dom.btnPrimaryPrAction) return;
    if (this.preferredPrAction === 'create') {
      this.dom.btnPrimaryPrAction.textContent = 'Create Pull Request';
      if (this.dom.checkPreviewPr) this.dom.checkPreviewPr.style.display = 'none';
      if (this.dom.checkCreatePr) this.dom.checkCreatePr.style.display = 'inline';
      if (this.dom.primarySuggestionTitle) {
        this.dom.primarySuggestionTitle.textContent = 'Create a Pull Request from your current branch';
      }
    } else {
      this.dom.btnPrimaryPrAction.textContent = 'Preview Pull Request';
      if (this.dom.checkPreviewPr) this.dom.checkPreviewPr.style.display = 'inline';
      if (this.dom.checkCreatePr) this.dom.checkCreatePr.style.display = 'none';
      if (this.dom.primarySuggestionTitle) {
        this.dom.primarySuggestionTitle.textContent = 'Preview the Pull Request from your current branch';
      }
    }
  }

  renderNoChangesSuggestions() {
    if (!this.dom.noChangesState) return;

    if (this.dom.diffFileHeader) {
      this.dom.diffFileHeader.style.display = 'none';
    }
    if (this.dom.diffContent) {
      this.dom.diffContent.style.display = 'none';
    }
    if (this.dom.diffEmptyState) {
      this.dom.diffEmptyState.style.display = 'none';
    }

    this.dom.noChangesState.style.display = 'block';

    const branch = this.currentBranch || 'main';
    const isDefault = (branch === 'main' || branch === 'master' || branch === this.statusMetadata.defaultBranch);
    const isPublished = this.statusMetadata.isPublished;

    this.updatePrActionUI();

    if (isDefault) {
      // Primary Card: Create New Branch
      this.dom.primarySuggestionTitle.textContent = 'Create a new branch from this branch';
      this.dom.primarySuggestionDesc.innerHTML = `Create a branch based on your current branch ( <code>${this.escapeHtml(branch)}</code> ) to start working on a feature or fix.`;
      this.dom.primarySuggestionHint.innerHTML = `Branch menu or <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd>`;

      if (this.dom.splitPrBtnGroup) this.dom.splitPrBtnGroup.style.display = 'none';
      if (this.dom.btnPrimaryPublishBranch) this.dom.btnPrimaryPublishBranch.style.display = 'none';
      if (this.dom.btnPrimaryNewBranch) this.dom.btnPrimaryNewBranch.style.display = 'inline-block';
    } else if (!isPublished) {
      // Primary Card: Publish Branch
      this.dom.primarySuggestionTitle.textContent = 'Publish your branch to GitHub';
      this.dom.primarySuggestionDesc.innerHTML = `The current branch ( <code>${this.escapeHtml(branch)}</code> ) has not been published to GitHub yet. Publish it to start a pull request.`;
      this.dom.primarySuggestionHint.innerHTML = `Repository menu or <kbd>Ctrl</kbd> + <kbd>P</kbd>`;

      if (this.dom.splitPrBtnGroup) this.dom.splitPrBtnGroup.style.display = 'none';
      if (this.dom.btnPrimaryNewBranch) this.dom.btnPrimaryNewBranch.style.display = 'none';
      if (this.dom.btnPrimaryPublishBranch) this.dom.btnPrimaryPublishBranch.style.display = 'inline-block';
    } else {
      // Primary Card: Preview/Create Pull Request
      this.dom.primarySuggestionTitle.textContent = this.preferredPrAction === 'create'
        ? 'Create a Pull Request from your current branch'
        : 'Preview the Pull Request from your current branch';
      this.dom.primarySuggestionDesc.innerHTML = `The current branch ( <code>${this.escapeHtml(branch)}</code> ) is already published to GitHub. Preview the changes this pull request will have before proposing your changes.`;
      this.dom.primarySuggestionHint.innerHTML = `Branch menu or <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>P</kbd>`;

      if (this.dom.btnPrimaryNewBranch) this.dom.btnPrimaryNewBranch.style.display = 'none';
      if (this.dom.btnPrimaryPublishBranch) this.dom.btnPrimaryPublishBranch.style.display = 'none';
      if (this.dom.splitPrBtnGroup) this.dom.splitPrBtnGroup.style.display = 'inline-flex';
    }
  }

  async handlePullRequestAction(overrideAction = null) {
    const branch = this.currentBranch;
    if (!branch) return;

    const action = overrideAction || this.preferredPrAction || 'preview';
    if (action === 'preview') {
      // Open in-app PR preview modal (matching GitHub Desktop)
      this.openPullRequestModal();
      return;
    }

    // Direct create action -> opens GitHub website
    const ghUrl = this.statusMetadata.githubUrl;
    let targetUrl = '';
    if (ghUrl) {
      targetUrl = `${ghUrl}/pull/new/${encodeURIComponent(branch)}`;
    } else {
      targetUrl = 'https://github.com';
    }
    await this.openExternal('github', targetUrl);
  }

  async openPullRequestModal(baseBranch = null) {
    if (!this.dom.prPreviewModalBackdrop) return;

    this.prBaseBranch = baseBranch || this.statusMetadata.defaultBranch || 'main';
    this.dom.prBaseBranchText.textContent = this.prBaseBranch;
    this.dom.prHeadBranchText.textContent = this.currentBranch;

    this.dom.prPreviewFilesList.innerHTML = '<div class="p-3 text-muted text-center">Loading comparison...</div>';
    this.dom.prDiffContent.innerHTML = '<div class="p-4 text-muted text-center">Select a file on the left to preview changes.</div>';
    this.dom.prPreviewModalBackdrop.classList.add('show');

    try {
      const res = await fetch(`/api/pull-request/preview?path=${encodeURIComponent(this.currentRepo)}&base=${encodeURIComponent(this.prBaseBranch)}&head=${encodeURIComponent(this.currentBranch)}`);
      const data = await res.json();

      this.dom.prCommitCountBadge.textContent = `${data.commit_count} ${data.commit_count === 1 ? 'commit' : 'commits'}`;
      this.dom.prLinesAdded.textContent = `${data.added_lines} added lines`;
      this.dom.prLinesDeleted.textContent = `${data.deleted_lines} removed lines`;

      if (data.mergeable) {
        this.dom.prMergeableNotice.textContent = 'Able to merge.';
        this.dom.prMergeableNotice.className = 'fw-semibold text-success';
        this.dom.prMergeableSubtext.textContent = 'These branches can be automatically merged.';
      } else {
        this.dom.prMergeableNotice.textContent = 'Cannot merge automatically.';
        this.dom.prMergeableNotice.className = 'fw-semibold text-danger';
        this.dom.prMergeableSubtext.textContent = 'Conflicts must be resolved before merging.';
      }

      // Populate base branch dropdown menu
      this.dom.prBaseBranchMenu.innerHTML = '<li><h6 class="dropdown-header">Choose a base branch</h6></li>';
      (data.branches || []).forEach(b => {
        if (b === this.currentBranch) return;
        const li = document.createElement('li');
        li.innerHTML = `<a class="dropdown-item ${b === this.prBaseBranch ? 'active' : ''}" href="#">${this.escapeHtml(b)}</a>`;
        li.querySelector('a').addEventListener('click', (e) => {
          e.preventDefault();
          this.openPullRequestModal(b);
        });
        this.dom.prBaseBranchMenu.appendChild(li);
      });

      // Populate files list
      this.dom.prPreviewFilesList.innerHTML = '';
      if (!data.files || data.files.length === 0) {
        this.dom.prPreviewFilesList.innerHTML = '<div class="p-3 text-muted text-center">No changes between these branches.</div>';
        this.dom.prDiffContent.innerHTML = '<div class="p-4 text-muted text-center">There are no changes to show.</div>';
        return;
      }

      data.files.forEach((file, index) => {
        const item = document.createElement('div');
        item.className = `pr-file-item ${index === 0 ? 'active' : ''}`;

        let iconHtml = '';
        if (file.status === 'added') {
          iconHtml = '<span class="file-status-icon text-success fw-bold me-1">+</span>';
        } else if (file.status === 'deleted') {
          iconHtml = '<span class="file-status-icon text-danger fw-bold me-1">-</span>';
        } else {
          iconHtml = '<span class="file-status-icon text-warning fw-bold me-1">■</span>';
        }

        item.innerHTML = `
          <div class="d-flex align-items-center gap-2 overflow-hidden flex-grow-1">
            ${iconHtml}
            <span class="text-truncate" title="${this.escapeHtml(file.path)}">${this.escapeHtml(file.name)}</span>
          </div>
          <div class="d-flex align-items-center gap-1 text-muted" style="font-size: 11px;">
            ${file.added > 0 ? `<span class="text-success">+${file.added}</span>` : ''}
            ${file.deleted > 0 ? `<span class="text-danger">-${file.deleted}</span>` : ''}
          </div>
        `;

        item.addEventListener('click', () => {
          document.querySelectorAll('.pr-file-item').forEach(el => el.classList.remove('active'));
          item.classList.add('active');
          this.loadPrFileDiff(file.path);
        });

        this.dom.prPreviewFilesList.appendChild(item);
      });

      // Load first file diff automatically
      if (data.files[0]) {
        this.loadPrFileDiff(data.files[0].path);
      }

    } catch (err) {
      console.error('Failed to load PR preview:', err);
      this.dom.prPreviewFilesList.innerHTML = `<div class="p-3 text-danger">Failed to load preview: ${err.message}</div>`;
    }
  }

  async loadPrFileDiff(filePath) {
    if (!this.dom.prDiffContent) return;
    this.dom.prDiffContent.innerHTML = '<div class="p-3 text-muted">Loading diff...</div>';

    try {
      const res = await fetch(`/api/pull-request/file-diff?path=${encodeURIComponent(this.currentRepo)}&base=${encodeURIComponent(this.prBaseBranch)}&head=${encodeURIComponent(this.currentBranch)}&file=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      this.currentPrDiffData = data;

      if (this.dom.btnPrDiffExpandAllText) {
        this.dom.btnPrDiffExpandAllText.textContent = 'Expand whole file';
      }

      this.renderDiff(data, filePath, this.dom.prDiffContent);
    } catch (err) {
      this.dom.prDiffContent.innerHTML = `<div class="p-3 text-danger">Failed to load diff: ${err.message}</div>`;
    }
  }

  closePullRequestModal() {
    if (this.dom.prPreviewModalBackdrop) {
      this.dom.prPreviewModalBackdrop.classList.remove('show');
    }
  }

  closeContextMenus() {
    if (this.dom.fileContextMenu) this.dom.fileContextMenu.style.display = 'none';
    if (this.dom.changesHeaderContextMenu) this.dom.changesHeaderContextMenu.style.display = 'none';
    if (this.dom.filterOptionsPopover) this.dom.filterOptionsPopover.style.display = 'none';
    if (this.dom.diffOptionsPopover) this.dom.diffOptionsPopover.style.display = 'none';
    if (this.dom.btnFilterOptions) this.dom.btnFilterOptions.classList.remove('active');
  }

  showFileContextMenu(x, y, file) {
    this.contextTargetFile = file;
    if (!this.dom.fileContextMenu) return;
    if (this.dom.changesHeaderContextMenu) this.dom.changesHeaderContextMenu.style.display = 'none';

    const ext = file.path.split('.').pop();
    if (this.dom.ctxIgnoreExt) {
      if (ext && ext !== file.path) {
        this.dom.ctxIgnoreExt.style.display = 'flex';
        this.dom.ctxIgnoreExt.innerHTML = `<svg class="octicon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0ZM1.5 8a6.5 6.5 0 0 1 10.535-5.096l-9.13 9.131A6.471 6.471 0 0 1 1.5 8Zm11.465 5.096L3.834 3.965A6.5 6.5 0 0 1 12.965 13.096Z"></path></svg> Ignore all <b>.${this.escapeHtml(ext)}</b> files`;
      } else {
        this.dom.ctxIgnoreExt.style.display = 'none';
      }
    }

    this.dom.fileContextMenu.style.left = `${Math.min(window.innerWidth - 230, x)}px`;
    this.dom.fileContextMenu.style.top = `${Math.min(window.innerHeight - 280, y)}px`;
    this.dom.fileContextMenu.style.display = 'block';
  }

  showChangesHeaderContextMenu(x, y) {
    if (!this.dom.changesHeaderContextMenu) return;
    if (this.dom.fileContextMenu) this.dom.fileContextMenu.style.display = 'none';

    this.dom.changesHeaderContextMenu.style.left = `${Math.min(window.innerWidth - 220, x)}px`;
    this.dom.changesHeaderContextMenu.style.top = `${Math.min(window.innerHeight - 150, y)}px`;
    this.dom.changesHeaderContextMenu.style.display = 'block';
  }

  openDiscardModal(file = null) {
    this.closeContextMenus();
    this.discardTarget = file;

    if (file) {
      this.dom.discardModalTitle.textContent = `Discard changes in ${file.name}?`;
      this.dom.discardModalMessage.innerHTML = `Are you sure you want to discard all changes in <b>${this.escapeHtml(file.path)}</b>?`;
      this.dom.btnConfirmDiscard.textContent = 'Discard changes';
    } else {
      const count = this.files.length;
      this.dom.discardModalTitle.textContent = `Discard all ${count} changes?`;
      this.dom.discardModalMessage.innerHTML = `Are you sure you want to discard all <b>${count} changed files</b>?`;
      this.dom.btnConfirmDiscard.textContent = `Discard all ${count} changes`;
    }

    if (this.dom.discardConfirmModalBackdrop) {
      this.dom.discardConfirmModalBackdrop.classList.add('show');
    }
  }

  closeDiscardModal() {
    this.discardTarget = null;
    if (this.dom.discardConfirmModalBackdrop) {
      this.dom.discardConfirmModalBackdrop.classList.remove('show');
    }
  }

  async executeDiscard() {
    const target = this.discardTarget;
    this.closeDiscardModal();
    this.setGlobalBusy(true);

    try {
      const body = target ? { path: this.currentRepo, file: target.path } : { path: this.currentRepo, all: true };
      const res = await fetch('/api/discard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data.success) {
        if (target && this.selectedFile && this.selectedFile.path === target.path) {
          this.selectedFile = null;
          this.clearDiff();
        } else if (!target) {
          this.selectedFile = null;
          this.clearDiff();
        }
        await this.refreshStatus();
      } else {
        await this.showAlert(data.output || 'Unable to discard changes.', 'Discard Failed');
      }
    } catch (err) {
      await this.showAlert(err.message, 'Discard Error');
    } finally {
      this.setGlobalBusy(false);
    }
  }

  async ignoreFile(pattern) {
    this.closeContextMenus();
    if (!pattern || !this.currentRepo) return;
    try {
      const res = await fetch('/api/ignore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: this.currentRepo, pattern: pattern })
      });
      const data = await res.json();
      if (data.success) {
        await this.refreshStatus();
      }
    } catch (err) {
      await this.showAlert(err.message, 'Ignore Error');
    }
  }

  async stashAllChanges() {
    this.closeContextMenus();
    if (!this.files.length || !this.currentRepo) return;
    this.setGlobalBusy(true);
    try {
      const res = await fetch('/api/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          branch: this.currentBranch,
          strategy: 'leave',
          current_branch: this.currentBranch
        })
      });
      await this.refreshStatus();
    } catch (err) {
      await this.showAlert(err.message, 'Stash Error');
    } finally {
      this.setGlobalBusy(false);
    }
  }

  async loadLastCommit() {
    if (!this.currentRepo || !this.dom.lastCommitBar) return;
    try {
      const res = await fetch(`/api/commit/last?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();
      if (data && data.has_commit) {
        if (this.dom.lastCommitTime) {
          this.dom.lastCommitTime.textContent = `Committed ${data.time_ago}`;
        }
        if (this.dom.lastCommitSummary) {
          this.dom.lastCommitSummary.textContent = data.summary;
          this.dom.lastCommitSummary.title = data.summary;
        }
        this.dom.lastCommitBar.style.display = 'flex';
      } else {
        this.dom.lastCommitBar.style.display = 'none';
      }
    } catch (err) {
      console.warn('Failed to load last commit:', err);
    }
  }

  async handleUndoCommit() {
    if (!this.currentRepo) return;
    const confirmed = await this.showConfirm(
      'Are you sure you want to undo the most recent commit? Your changes will be restored to your working tree.',
      'Undo Recent Commit'
    );
    if (!confirmed) return;

    this.setGlobalBusy(true);
    try {
      const res = await fetch('/api/commit/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: this.currentRepo })
      });
      const data = await res.json();
      if (data.success) {
        if (this.dom.commitSummaryInput && data.summary) {
          this.dom.commitSummaryInput.value = data.summary;
        }
        if (this.dom.commitDescInput && data.description) {
          this.dom.commitDescInput.value = data.description;
        }
        this.validateCommitButton();
        await this.refreshStatus();
        if (this.activeSidebarTab === 'history') {
          this.loadHistory();
        }
      } else {
        await this.showAlert(data.error || 'Failed to undo commit.', 'Undo Commit Error');
      }
    } catch (err) {
      await this.showAlert(err.message, 'Undo Commit Error');
    } finally {
      this.setGlobalBusy(false);
    }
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
        if (this.activeSidebarTab === 'history') {
          this.loadHistory();
        }
      } else {
        await this.showAlert(data.output || 'Unknown error occurred.', 'Commit Failed');
      }
    } catch (err) {
      await this.showAlert(err.message, 'Commit Request Error');
    } finally {
      this.dom.btnCommit.textContent = `Commit to ${this.currentBranch}`;
      this.validateCommitButton();
    }
  }

  async handleSync(action) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    this.setGlobalBusy(true);

    const btn = action === 'fetch' ? this.dom.btnSyncFetch : (action === 'pull' ? this.dom.btnSyncPull : this.dom.btnSyncPush);
    const originalHtml = btn.innerHTML;
    btn.innerHTML = `<span class="btn-spinner me-1"></span> ${action}...`;

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          action: action
        })
      });

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        const clean = text.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(clean || 'Server returned invalid response');
      }

      btn.innerHTML = originalHtml;

      if (data.exit_code !== 0) {
        await this.showAlert(data.output || 'No output received from Git.', `${action.toUpperCase()} Output`);
      }
      await this.refreshStatus();
    } catch (err) {
      btn.innerHTML = originalHtml;
      await this.showAlert(err.message, `Sync ${action} Failed`);
    } finally {
      this.isSyncing = false;
      this.setGlobalBusy(false);
    }
  }

  async loadBranches() {
    try {
      const res = await fetch(`/api/branches?path=${encodeURIComponent(this.currentRepo)}`);
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        return;
      }
      this.branches = data;

      if (this.dom.lblMergeTargetBranch) {
        this.dom.lblMergeTargetBranch.textContent = this.currentBranch || data.current;
      }

      this.renderBranchList(data);
    } catch (err) {
      console.error('Failed to load branches:', err);
    }
  }

  renderBranchList(data = null) {
    if (!data) data = this.branches;
    if (!data) return;

    const filter = (this.dom.branchSearchInput ? this.dom.branchSearchInput.value : '').trim().toLowerCase();

    // 1. Default Branch Section
    if (this.dom.itemsDefaultBranch) {
      this.dom.itemsDefaultBranch.innerHTML = '';
      if (data.default_branch) {
        const matches = !filter || data.default_branch.name.toLowerCase().includes(filter);
        if (matches) {
          const row = this.createBranchItemRow(data.default_branch);
          this.dom.itemsDefaultBranch.appendChild(row);
          if (this.dom.groupDefaultBranch) this.dom.groupDefaultBranch.style.display = 'block';
        } else {
          if (this.dom.groupDefaultBranch) this.dom.groupDefaultBranch.style.display = 'none';
        }
      }
    }

    // 2. Recent Branches Section
    if (this.dom.itemsRecentBranches) {
      this.dom.itemsRecentBranches.innerHTML = '';
      const recentList = (data.recent || []).filter(b => !filter || b.name.toLowerCase().includes(filter));
      if (recentList.length > 0) {
        recentList.forEach(b => {
          this.dom.itemsRecentBranches.appendChild(this.createBranchItemRow(b));
        });
        if (this.dom.groupRecentBranches) this.dom.groupRecentBranches.style.display = 'block';
      } else {
        if (this.dom.groupRecentBranches) this.dom.groupRecentBranches.style.display = 'none';
      }
    }

    // 3. Other Branches Section
    if (this.dom.itemsOtherBranches) {
      this.dom.itemsOtherBranches.innerHTML = '';
      const otherList = (data.other || []).filter(b => !filter || b.name.toLowerCase().includes(filter));
      if (otherList.length > 0) {
        otherList.forEach(b => {
          this.dom.itemsOtherBranches.appendChild(this.createBranchItemRow(b));
        });
        if (this.dom.groupOtherBranches) this.dom.groupOtherBranches.style.display = 'block';
      } else {
        if (this.dom.groupOtherBranches) this.dom.groupOtherBranches.style.display = 'none';
      }
    }
  }

  createBranchItemRow(branchObj) {
    const row = document.createElement('a');
    row.href = '#';
    row.className = `branch-item-row ${branchObj.is_current ? 'active' : ''}`;

    const iconSvg = branchObj.is_remote
      ? `<svg class="octicon text-muted flex-shrink-0" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zm-2.25.75a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.492 2.492 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25zM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zM3.5 3.25a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Z"></path></svg>`
      : `<svg class="octicon text-muted flex-shrink-0" width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zm-2.25.75a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.492 2.492 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25zM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zM3.5 3.25a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Z"></path></svg>`;

    const checkmark = branchObj.is_current
      ? `<span class="text-primary fw-bold me-1" style="font-size: 13px;">✓</span>`
      : '';

    row.innerHTML = `
      <div class="branch-item-left">
        ${checkmark}
        ${iconSvg}
        <span class="branch-item-name" title="${this.escapeHtml(branchObj.name)}">${this.escapeHtml(branchObj.name)}</span>
      </div>
      <span class="branch-item-time">${this.escapeHtml(branchObj.relative_date || '')}</span>
    `;

    row.addEventListener('click', (e) => {
      e.preventDefault();
      let target = branchObj.name;
      if (branchObj.is_remote && target.startsWith('origin/')) {
        target = target.replace('origin/', '');
      }
      this.switchBranch(target);
    });

    return row;
  }

  closeSwitchBranchModal() {
    this.pendingSwitchTarget = null;
    if (this.dom.switchBranchModalBackdrop) {
      this.dom.switchBranchModalBackdrop.classList.remove('show');
    }
  }

  async executeMerge(sourceBranch) {
    if (!this.currentRepo || !sourceBranch) return;
    this.setGlobalBusy(true);
    try {
      const res = await fetch('/api/git', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: `git merge ${sourceBranch}`,
          repo_path: this.currentRepo
        })
      });
      const data = await res.json();
      if (data.exit_code === 0) {
        await this.showAlert(`Successfully merged ${sourceBranch} into ${this.currentBranch}.`, 'Merge Successful');
      } else {
        await this.showAlert(data.output || 'Merge conflicts encountered.', 'Merge Conflict');
      }
      await this.refreshStatus();
    } catch (err) {
      await this.showAlert(err.message, 'Merge Error');
    } finally {
      this.setGlobalBusy(false);
    }
  }

  async switchBranch(branchName) {
    if (this.currentBranch === branchName || this.isSwitchingBranch) return;

    // Immediately close dropdown
    document.querySelectorAll('.dropdown-menu.show').forEach(m => m.classList.remove('show'));

    // Check if working tree has in-progress changes (GitHub Desktop UX)
    if (this.files && this.files.length > 0) {
      this.pendingSwitchTarget = branchName;
      if (this.dom.switchModalCurrentBranch) {
        this.dom.switchModalCurrentBranch.textContent = this.currentBranch;
      }
      if (this.dom.switchModalTargetBranch) {
        this.dom.switchModalTargetBranch.textContent = branchName;
      }
      if (this.dom.optLeaveChanges) this.dom.optLeaveChanges.checked = true;
      if (this.dom.cardLeaveChanges) this.dom.cardLeaveChanges.classList.add('active');
      if (this.dom.cardBringChanges) this.dom.cardBringChanges.classList.remove('active');

      if (this.dom.switchBranchModalBackdrop) {
        this.dom.switchBranchModalBackdrop.classList.add('show');
        return;
      }
    }

    // Otherwise clean working tree, switch directly
    await this.executeSwitchBranch(branchName, 'direct');
  }

  async executeSwitchBranch(branchName, strategy = 'direct') {
    if (this.isSwitchingBranch) return;
    this.isSwitchingBranch = true;
    this.setGlobalBusy(true);

    const prevBranchText = this.dom.currentBranchName.textContent;
    this.dom.currentBranchName.innerHTML = `<span class="btn-spinner me-1"></span> Switching...`;

    try {
      const res = await fetch('/api/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          branch: branchName,
          create: false,
          strategy: strategy,
          current_branch: this.currentBranch
        })
      });

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        const clean = text.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(clean || 'Server returned invalid response');
      }

      // If direct switch failed due to local changes conflict, open GitHub Desktop choice modal
      if (data.has_uncommitted_conflict && strategy === 'direct') {
        this.dom.currentBranchName.textContent = prevBranchText;
        this.pendingSwitchTarget = branchName;
        if (this.dom.switchModalCurrentBranch) {
          this.dom.switchModalCurrentBranch.textContent = this.currentBranch;
        }
        if (this.dom.switchModalTargetBranch) {
          this.dom.switchModalTargetBranch.textContent = branchName;
        }
        if (this.dom.optLeaveChanges) this.dom.optLeaveChanges.checked = true;
        if (this.dom.cardLeaveChanges) this.dom.cardLeaveChanges.classList.add('active');
        if (this.dom.cardBringChanges) this.dom.cardBringChanges.classList.remove('active');
        if (this.dom.switchBranchModalBackdrop) {
          this.dom.switchBranchModalBackdrop.classList.add('show');
        }
        return;
      }

      if (data.exit_code === 0) {
        await this.refreshStatus();
        await this.loadBranches();
        if (data.conflicts) {
          await this.showAlert(data.output, 'Merge Conflicts Encountered');
        }
      } else {
        await this.showAlert(data.output || data.error || 'Unknown error occurred while switching branches.', 'Could Not Switch Branch');
        this.dom.currentBranchName.textContent = prevBranchText;
      }
    } catch (err) {
      await this.showAlert(err.message, 'Error Switching Branch');
      this.dom.currentBranchName.textContent = prevBranchText;
    } finally {
      this.isSwitchingBranch = false;
      this.setGlobalBusy(false);
    }
  }

  async loadStashes() {
    if (!this.currentRepo || !this.dom.stashNoticeContainer) return;
    try {
      const res = await fetch(`/api/stash?path=${encodeURIComponent(this.currentRepo)}&branch=${encodeURIComponent(this.currentBranch)}`);
      const data = await res.json();
      if (data.branch_stash) {
        this.currentBranchStashRef = data.branch_stash.ref;
        if (this.dom.stashNoticeText) {
          this.dom.stashNoticeText.textContent = `${data.branch_stash.message || 'Stashed changes on ' + this.currentBranch}`;
        }
        this.dom.stashNoticeContainer.style.display = 'flex';
      } else {
        this.currentBranchStashRef = null;
        this.dom.stashNoticeContainer.style.display = 'none';
      }
    } catch (err) {
      console.error('Failed to load stashes:', err);
    }
  }

  async restoreStash() {
    if (!this.currentRepo || !this.currentBranchStashRef) return;
    this.setGlobalBusy(true);
    try {
      const res = await fetch('/api/stash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          ref: this.currentBranchStashRef
        })
      });
      const data = await res.json();
      if (data.exit_code === 0) {
        await this.refreshStatus();
      } else {
        await this.showAlert(data.output || 'Unable to cleanly restore stash.', 'Restore Stash Conflict');
        await this.refreshStatus();
      }
    } catch (err) {
      await this.showAlert(err.message, 'Error Restoring Stash');
    } finally {
      this.setGlobalBusy(false);
    }
  }

  async discardStash() {
    if (!this.currentRepo || !this.currentBranchStashRef) return;
    const confirmed = await this.showConfirm(
      `Are you sure you want to permanently discard the stashed changes for "${this.currentBranch}"?`,
      'Discard Stash'
    );
    if (!confirmed) return;

    this.setGlobalBusy(true);
    try {
      const res = await fetch('/api/stash/discard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          ref: this.currentBranchStashRef
        })
      });
      const data = await res.json();
      if (data.exit_code === 0) {
        await this.loadStashes();
      } else {
        await this.showAlert(data.output || 'Failed to discard stash.', 'Error Discarding Stash');
      }
    } catch (err) {
      await this.showAlert(err.message, 'Error Discarding Stash');
    } finally {
      this.setGlobalBusy(false);
    }
  }

  async createNewBranch(branchName) {
    if (this.isSwitchingBranch) return;
    this.isSwitchingBranch = true;
    this.setGlobalBusy(true);

    const prevBranchText = this.dom.currentBranchName.textContent;
    this.dom.currentBranchName.innerHTML = `<span class="btn-spinner me-1"></span> Creating...`;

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

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        const clean = text.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
        throw new Error(clean || 'Server returned invalid response');
      }

      if (data.exit_code === 0) {
        await this.refreshStatus();
        await this.loadBranches();
      } else {
        await this.showAlert(data.output || data.error || 'Unknown error', 'Branch Creation Failed');
        this.dom.currentBranchName.textContent = prevBranchText;
      }
    } catch (err) {
      await this.showAlert(err.message, 'Error Creating Branch');
      this.dom.currentBranchName.textContent = prevBranchText;
    } finally {
      this.isSwitchingBranch = false;
      this.setGlobalBusy(false);
    }
  }

  switchSidebarMode(mode) {
    this.activeSidebarTab = mode;
    localStorage.setItem('gitflow_active_sidebar_tab', mode);
    if (mode === 'changes') {
      if (this.dom.tabModeChanges) this.dom.tabModeChanges.classList.add('active');
      if (this.dom.tabModeHistory) this.dom.tabModeHistory.classList.remove('active');
      if (this.dom.changesViewContainer) {
        this.dom.changesViewContainer.style.setProperty('display', 'flex', 'important');
        this.dom.changesViewContainer.style.setProperty('flex-direction', 'column', 'important');
      }
      if (this.dom.historyViewContainer) {
        this.dom.historyViewContainer.style.setProperty('display', 'none', 'important');
      }

      if (this.dom.changesDiffContainer) {
        this.dom.changesDiffContainer.style.setProperty('display', 'flex', 'important');
        this.dom.changesDiffContainer.style.setProperty('flex-direction', 'column', 'important');
      } else if (this.dom.diffViewport) {
        this.dom.diffViewport.style.setProperty('display', 'block', 'important');
      }
      if (this.dom.commitInspector) this.dom.commitInspector.style.setProperty('display', 'none', 'important');
      if (this.dom.historyViewport) this.dom.historyViewport.style.setProperty('display', 'none', 'important');

      if (this.dom.tabBtnDiff) this.dom.tabBtnDiff.classList.add('active');
      if (this.dom.tabBtnHistory) this.dom.tabBtnHistory.classList.remove('active');

      if (this.files.length === 0) {
        this.renderNoChangesSuggestions();
      } else if (!this.selectedFile) {
        this.clearDiff();
      }
    } else {
      if (this.dom.tabModeChanges) this.dom.tabModeChanges.classList.remove('active');
      if (this.dom.tabModeHistory) this.dom.tabModeHistory.classList.add('active');
      if (this.dom.changesViewContainer) {
        this.dom.changesViewContainer.style.setProperty('display', 'none', 'important');
      }
      if (this.dom.historyViewContainer) {
        this.dom.historyViewContainer.style.setProperty('display', 'flex', 'important');
        this.dom.historyViewContainer.style.setProperty('flex-direction', 'column', 'important');
      }

      if (this.dom.changesDiffContainer) {
        this.dom.changesDiffContainer.style.setProperty('display', 'none', 'important');
      }
      if (this.dom.diffViewport) this.dom.diffViewport.style.setProperty('display', 'none', 'important');
      if (this.dom.commitInspector) {
        this.dom.commitInspector.style.setProperty('display', 'flex', 'important');
        this.dom.commitInspector.style.setProperty('flex-direction', 'column', 'important');
      }
      if (this.dom.historyViewport) this.dom.historyViewport.style.setProperty('display', 'none', 'important');

      if (this.dom.tabBtnDiff) this.dom.tabBtnDiff.classList.remove('active');
      if (this.dom.tabBtnHistory) this.dom.tabBtnHistory.classList.add('active');

      this.loadHistory();
    }
  }

  switchRightTab(tab) {
    this.switchSidebarMode(tab === 'diff' ? 'changes' : 'history');
  }

  async loadHistory() {
    if (!this.currentRepo || !this.dom.historyListContainer) return;
    this.dom.historyListContainer.innerHTML = '<div class="p-3 text-muted">Loading commit log...</div>';
    try {
      const res = await fetch(`/api/history?path=${encodeURIComponent(this.currentRepo)}&limit=100`);
      const data = await res.json();
      this.historyCommits = data.commits || [];

      if (this.historyCommits.length === 0) {
        this.dom.historyListContainer.innerHTML = '<div class="p-3 text-muted text-center">No commit history found.</div>';
        if (this.dom.inspectorEmptyState) this.dom.inspectorEmptyState.style.display = 'block';
        if (this.dom.inspectorContent) this.dom.inspectorContent.style.display = 'none';
        return;
      }

      this.renderHistoryList();

      const toSelect = (this.selectedCommit && this.historyCommits.find(c => c.hash === this.selectedCommit.hash)) || this.historyCommits[0];
      this.selectCommit(toSelect);
    } catch (err) {
      this.dom.historyListContainer.innerHTML = `<div class="p-3 text-danger">Failed to load history: ${this.escapeHtml(err.message)}</div>`;
    }
  }

  setHistoryViewMode(mode) {
    this.historyViewMode = mode;
    localStorage.setItem('gitflow_history_view_mode', mode);
    this.updateHistoryViewToggleUI();
    this.renderHistoryList();
  }

  updateHistoryViewToggleUI() {
    if (this.dom.btnHistoryViewGraph) {
      this.dom.btnHistoryViewGraph.classList.toggle('active', this.historyViewMode === 'graph');
    }
    if (this.dom.btnHistoryViewList) {
      this.dom.btnHistoryViewList.classList.toggle('active', this.historyViewMode === 'list');
    }
  }

  calculateGraphLanes(commits) {
    const lanes = []; // stores current branch parent tracking hash for each lane index
    const rows = [];

    for (let i = 0; i < commits.length; i++) {
      const c = commits[i];
      const hash = c.hash;
      const shortHash = c.short_hash || hash.substring(0, 7);

      // Find if an active lane was expecting this commit
      let laneIdx = lanes.findIndex(h => h && (h === hash || h === shortHash || hash.startsWith(h) || h.startsWith(hash)));
      if (laneIdx === -1) {
        // Find first empty slot or push to end
        laneIdx = lanes.findIndex(h => h === null);
        if (laneIdx === -1) {
          laneIdx = lanes.length;
          lanes.push(hash);
        } else {
          lanes[laneIdx] = hash;
        }
      }

      const prevLanes = [...lanes];
      const parents = c.parents || [];

      if (parents.length > 0) {
        const p0 = parents[0];
        const existingLane = lanes.findIndex((h, idx) => idx !== laneIdx && h && (h === p0 || p0.startsWith(h) || h.startsWith(p0)));
        if (existingLane !== -1) {
          // Lane merges into existingLane - terminate lane so it does not ghost
          lanes[laneIdx] = null;
        } else {
          lanes[laneIdx] = p0;
        }

        // Secondary parents (merges) get allocated to lanes
        for (let pIdx = 1; pIdx < parents.length; pIdx++) {
          const pHash = parents[pIdx];
          let pLane = lanes.findIndex(h => h && (h === pHash || pHash.startsWith(h) || h.startsWith(pHash)));
          if (pLane === -1) {
            let freeSlot = lanes.findIndex(h => h === null);
            if (freeSlot === -1) {
              freeSlot = lanes.length;
              lanes.push(pHash);
            } else {
              lanes[freeSlot] = pHash;
            }
          }
        }
      } else {
        // Root commit terminates this lane
        lanes[laneIdx] = null;
      }

      // Clean trailing nulls
      while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
        lanes.pop();
      }

      const nextLanes = [...lanes];
      rows.push({
        commit: c,
        lane: laneIdx,
        prevLanes: prevLanes,
        nextLanes: nextLanes
      });
    }

    let maxLanes = 1;
    rows.forEach(r => {
      maxLanes = Math.max(maxLanes, r.prevLanes.length, r.nextLanes.length, r.lane + 1);
    });

    return { rows, maxLanes };
  }

  showGraphTooltip(e, action, branch, detail, meta) {
    if (!this.dom.graphTooltip) return;
    const tooltip = this.dom.graphTooltip;
    tooltip.innerHTML = `
      <div class="tooltip-action">${action}</div>
      ${branch ? `<div style="font-weight: 600; color: #fff; margin-bottom: 2px;">${branch}</div>` : ''}
      ${detail ? `<div class="tooltip-detail mb-1">${detail}</div>` : ''}
      ${meta ? `<div style="font-size: 10px; color: #7d8590;">${meta}</div>` : ''}
    `;
    tooltip.style.display = 'block';
    this.updateGraphTooltipPos(e);
  }

  updateGraphTooltipPos(e) {
    if (!this.dom.graphTooltip) return;
    const tooltip = this.dom.graphTooltip;
    const offset = 14;
    let left = e.clientX + offset;
    let top = e.clientY + offset;

    const rect = tooltip.getBoundingClientRect();
    if (left + rect.width > window.innerWidth - 10) {
      left = e.clientX - rect.width - offset;
    }
    if (top + rect.height > window.innerHeight - 10) {
      top = e.clientY - rect.height - offset;
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  hideGraphTooltip() {
    if (this.dom.graphTooltip) {
      this.dom.graphTooltip.style.display = 'none';
    }
  }

  renderContinuousGraph(graphData, cards) {
    if (!this.dom.historyListContainer) return;

    let svg = document.getElementById('historyGraphContinuousCanvas');
    if (this.historyViewMode !== 'graph') {
      if (svg) svg.style.display = 'none';
      return;
    }

    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = 'historyGraphContinuousCanvas';
      svg.setAttribute('class', 'history-graph-canvas-svg');
      this.dom.historyListContainer.insertBefore(svg, this.dom.historyListContainer.firstChild);
    }
    svg.style.display = 'block';

    const commits = this.historyCommits;
    const branchMap = {};
    branchMap[0] = 'main';

    commits.forEach(c => {
      const mergeMatch = c.summary ? c.summary.match(/Merge branch '([^']+)'(?: into ([^']+))?/i) : null;
      if (mergeMatch && c.parents && c.parents.length > 1) {
        branchMap[c.parents[1]] = mergeMatch[1];
      }
      if (c.refs && c.refs.length > 0) {
        c.refs.forEach(r => {
          if (r.type === 'branch' || r.is_head) {
            branchMap[c.hash] = r.name;
            branchMap[c.short_hash] = r.name;
          }
        });
      }
    });

    const nodeY = [];
    cards.forEach(c => {
      nodeY.push(c.offsetTop + c.offsetHeight / 2);
    });

    const lastCard = cards[cards.length - 1];
    const totalH = lastCard ? (lastCard.offsetTop + lastCard.offsetHeight + 30) : 1000;
    const W = 14;
    const X0 = 16;
    const svgW = 46;

    const LANE_COLORS = [
      '#388bfd', // blue (main)
      '#f0883e', // orange (feature 1)
      '#3fb950', // green (feature 2)
      '#a371f7', // purple (feature 3)
      '#56d4dd', // cyan
      '#db61a2', // pink
      '#d29922', // gold
      '#f85149'  // red
    ];
    const color = (idx) => LANE_COLORS[idx % LANE_COLORS.length];

    let elements = '';

    for (let i = 0; i < graphData.rows.length; i++) {
      const row = graphData.rows[i];
      const y1 = nodeY[i];
      const y2 = (i + 1 < nodeY.length) ? nodeY[i + 1] : (y1 + 45);
      const xNode = X0 + row.lane * W;
      const cNode = color(row.lane);

      // 1. Pass-through lines for other active lanes
      const laneCount = Math.min(graphData.maxLanes, Math.max(row.prevLanes.length, row.nextLanes.length));
      for (let j = 0; j < laneCount; j++) {
        if (j !== row.lane) {
          const inPrev = row.prevLanes[j] !== null && row.prevLanes[j] !== undefined;
          const inNext = row.nextLanes[j] !== null && row.nextLanes[j] !== undefined;
          const xj = X0 + j * W;
          const cj = color(j);
          if (inPrev && inNext) {
            const trackBranch = branchMap[row.prevLanes[j]] || branchMap[j] || (j === 0 ? 'main' : 'feature branch');
            const action = '| Branch Track';
            const branchInfo = 'Branch: ' + trackBranch;
            const detail = 'Continuous branch timeline';
            elements += `
              <g class="graph-track-segment" data-action="${this.escapeHtml(action)}" data-branch="${this.escapeHtml(branchInfo)}" data-detail="${this.escapeHtml(detail)}">
                <line class="visual-line" x1="${xj}" y1="${y1}" x2="${xj}" y2="${y2}" stroke="${cj}" stroke-width="2" />
              </g>
            `;
          }
        }
      }

      // 2. Line to next commit (primary parent)
      const hasBottomLine = row.nextLanes[row.lane] !== null && row.nextLanes[row.lane] !== undefined;
      if (hasBottomLine) {
        const lineBranch = branchMap[row.commit.hash] || branchMap[row.lane] || (row.lane === 0 ? 'main' : 'feature branch');
        const action = '| Branch Line';
        const branchInfo = 'Branch: ' + lineBranch;
        const detail = 'Proceeds to parent commit';
        elements += `
          <g class="graph-track-segment" data-action="${this.escapeHtml(action)}" data-branch="${this.escapeHtml(branchInfo)}" data-detail="${this.escapeHtml(detail)}">
            <line class="visual-line" x1="${xNode}" y1="${y1}" x2="${xNode}" y2="${y2}" stroke="${cNode}" stroke-width="2" />
          </g>
        `;
      } else if ((row.commit.parents || []).length > 0) {
        // Primary parent rejoins another lane
        const p0 = row.commit.parents[0];
        const pLane = row.nextLanes.findIndex(h => h && (h === p0 || p0.startsWith(h) || h.startsWith(p0)));
        if (pLane !== -1 && pLane !== row.lane) {
          const targetX = X0 + pLane * W;
          const cy = (y1 + y2) / 2;
          const mergeBranch = branchMap[row.commit.hash] || branchMap[row.lane] || 'feature branch';
          const targetBranch = branchMap[p0] || branchMap[pLane] || (pLane === 0 ? 'main' : 'parent branch');
          const action = '⎇ Branch Merge';
          const branchInfo = `'${mergeBranch}' merged into '${targetBranch}'`;
          const detail = 'Branch work merged';
          elements += `
            <g class="graph-track-segment" data-action="${this.escapeHtml(action)}" data-branch="${this.escapeHtml(branchInfo)}" data-detail="${this.escapeHtml(detail)}">
              <path class="visual-line" d="M ${xNode} ${y1} C ${xNode} ${cy}, ${targetX} ${cy}, ${targetX} ${y2}" fill="none" stroke="${cNode}" stroke-width="2" />
            </g>
          `;
        }
      }

      // 3. Merges branching down (secondary parents)
      const parents = row.commit.parents || [];
      if (parents.length > 1) {
        for (let pIdx = 1; pIdx < parents.length; pIdx++) {
          const pHash = parents[pIdx];
          const pLane = row.nextLanes.findIndex(h => h && (h === pHash || pHash.startsWith(h) || h.startsWith(pHash)));
          if (pLane !== -1) {
            const targetX = X0 + pLane * W;
            const cy = (y1 + y2) / 2;
            const forkBranch = branchMap[pHash] || branchMap[pLane] || 'feature branch';
            const baseBranch = branchMap[row.commit.hash] || (row.lane === 0 ? 'main' : 'parent branch');
            const action = '⎇ Branch Fork / Split';
            const branchInfo = `'${forkBranch}' split from '${baseBranch}'`;
            const detail = 'Branch created for feature development';
            elements += `
              <g class="graph-track-segment" data-action="${this.escapeHtml(action)}" data-branch="${this.escapeHtml(branchInfo)}" data-detail="${this.escapeHtml(detail)}">
                <path class="visual-line" d="M ${xNode} ${y1} C ${xNode} ${cy}, ${targetX} ${cy}, ${targetX} ${y2}" fill="none" stroke="${color(pLane)}" stroke-width="2" />
              </g>
            `;
          }
        }
      }

      // 4. Node circle with rich tooltips
      const c = row.commit;
      const isMerge = parents.length > 1;
      const mergeMatch = c.summary ? c.summary.match(/Merge branch '([^']+)'(?: into ([^']+))?/i) : null;
      let nodeAction = '';
      let nodeBranchInfo = '';
      if (isMerge) {
        nodeAction = '⎇ Merge Commit';
        nodeBranchInfo = mergeMatch ? `Merged '${mergeMatch[1]}' into '${mergeMatch[2] || 'main'}'` : `Merged branches into ${branchMap[c.hash] || 'main'}`;
      } else {
        nodeAction = '● Commit';
        const bName = branchMap[c.hash] || branchMap[c.short_hash] || branchMap[row.lane] || (row.lane === 0 ? 'main' : 'feature branch');
        nodeBranchInfo = 'Branch: ' + bName;
      }
      const nodeDetail = `<span class="tooltip-hash">${c.short_hash}</span> ${this.escapeHtml(c.summary || '')}`;
      const nodeMeta = `${this.escapeHtml(c.author)} • ${this.escapeHtml(c.date_rel || '')}${c.is_unpushed ? ' (Unpushed)' : ''}`;

      elements += `
        <g class="graph-node-group" data-action="${this.escapeHtml(nodeAction)}" data-branch="${this.escapeHtml(nodeBranchInfo)}" data-detail="${this.escapeHtml(nodeDetail)}" data-meta="${this.escapeHtml(nodeMeta)}" data-hash="${c.hash}">
      `;

      if (parents.length > 1) {
        elements += `
          <circle class="visual-node" cx="${xNode}" cy="${y1}" r="5" fill="${cNode}" stroke="var(--bg-secondary)" stroke-width="1.5" />
          <circle cx="${xNode}" cy="${y1}" r="2" fill="var(--bg-secondary)" />
        `;
      } else if (c.is_unpushed) {
        elements += `<circle class="visual-node" cx="${xNode}" cy="${y1}" r="4.5" fill="#388bfd" stroke="#ffffff" stroke-width="2" />`;
      } else {
        elements += `<circle class="visual-node" cx="${xNode}" cy="${y1}" r="4" fill="var(--bg-secondary)" stroke="${cNode}" stroke-width="2" />`;
      }
      elements += `</g>`;
    }

    svg.setAttribute('width', `${svgW}`);
    svg.setAttribute('height', `${totalH}`);
    svg.style.width = `${svgW}px`;
    svg.style.height = `${totalH}px`;
    svg.innerHTML = elements;

    // Attach interactive tooltip and click event handlers
    svg.onmouseover = (e) => {
      const target = e.target.closest('.graph-node-group, .graph-track-segment');
      if (!target || !this.dom.graphTooltip) return;
      const action = target.getAttribute('data-action') || '';
      const branch = target.getAttribute('data-branch') || '';
      const detail = target.getAttribute('data-detail') || '';
      const meta = target.getAttribute('data-meta') || '';
      this.showGraphTooltip(e, action, branch, detail, meta);
    };

    svg.onmousemove = (e) => {
      this.updateGraphTooltipPos(e);
    };

    svg.onmouseout = () => {
      this.hideGraphTooltip();
    };

    svg.onclick = (e) => {
      const nodeGroup = e.target.closest('.graph-node-group');
      if (nodeGroup) {
        const hash = nodeGroup.getAttribute('data-hash');
        if (hash) {
          const commit = this.historyCommits.find(c => c.hash === hash || c.short_hash === hash);
          if (commit) this.selectCommit(commit);
        }
      }
    };
  }

  renderHistoryList() {
    if (!this.dom.historyListContainer) return;

    let filtered = this.historyCommits;
    if (this.historySearchQuery && this.historySearchQuery.trim()) {
      const q = this.historySearchQuery.toLowerCase().trim();
      filtered = filtered.filter(c => 
        (c.summary && c.summary.toLowerCase().includes(q)) ||
        (c.author && c.author.toLowerCase().includes(q)) ||
        (c.hash && c.hash.toLowerCase().includes(q)) ||
        (c.short_hash && c.short_hash.toLowerCase().includes(q)) ||
        (c.body && c.body.toLowerCase().includes(q)) ||
        (c.refs && c.refs.some(r => r.name && r.name.toLowerCase().includes(q)))
      );
    }

    if (filtered.length === 0) {
      this.dom.historyListContainer.innerHTML = '<div class="p-3 text-muted text-center">No matching commits.</div>';
      const svg = document.getElementById('historyGraphContinuousCanvas');
      if (svg) svg.style.display = 'none';
      return;
    }

    // Sync button states
    this.updateHistoryViewToggleUI();

    this.dom.historyListContainer.innerHTML = '';

    const isGraphMode = this.historyViewMode === 'graph';
    let graphData = null;
    if (isGraphMode) {
      graphData = this.calculateGraphLanes(filtered);
    }

    const cards = [];
    for (let i = 0; i < filtered.length; i++) {
      const c = filtered[i];
      const card = document.createElement('div');
      card.className = isGraphMode ? 'history-card graph-mode' : 'history-card';
      if (this.selectedCommit && this.selectedCommit.hash === c.hash) {
        card.classList.add('selected');
      }
      card.dataset.hash = c.hash;

      const initial = (c.author ? c.author.charAt(0).toUpperCase() : '?');
      const authorText = c.co_authors && c.co_authors.length > 0
        ? `${c.author}, ${c.co_authors.join(', ')}`
        : c.author;

      const unpushedHtml = c.is_unpushed 
        ? `<span class="unpushed-badge" title="Unpushed commit (ahead of remote)">↑</span>`
        : '';

      // Badges
      let badgesHtml = '';
      if (c.refs && c.refs.length > 0) {
        badgesHtml = '<div class="graph-badges-row">';
        c.refs.forEach(ref => {
          let bClass = 'graph-badge-branch';
          let icon = `<svg class="octicon" width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M11.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zm-2.25.75a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.492 2.492 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25zM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5zM3.5 3.25a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Z"></path></svg>`;
          if (ref.is_head) {
            bClass = 'graph-badge-head';
          } else if (ref.type === 'remote') {
            bClass = 'graph-badge-remote';
            icon = `<svg class="octicon" width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0ZM1.5 8a6.5 6.5 0 1 1 13 0 6.5 6.5 0 0 1-13 0Z"></path></svg>`;
          } else if (ref.type === 'tag') {
            bClass = 'graph-badge-tag';
            icon = `<svg class="octicon" width="10" height="10" viewBox="0 0 16 16" fill="currentColor"><path d="M1 7.775V2.75C1 1.784 1.784 1 2.75 1h5.025c.464 0 .91.184 1.238.513l6.25 6.25a1.75 1.75 0 0 1 0 2.474l-5.026 5.026a1.75 1.75 0 0 1-2.474 0l-6.25-6.25A1.752 1.752 0 0 1 1 7.775Zm1.5 0c0 .066.026.13.073.177l6.25 6.25a.25.25 0 0 0 .354 0l5.025-5.025a.25.25 0 0 0 0-.354l-6.25-6.25a.25.25 0 0 0-.177-.073H2.75a.25.25 0 0 0-.25.25ZM6 5a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"></path></svg>`;
          }
          badgesHtml += `<span class="graph-badge ${bClass}" title="${this.escapeHtml(ref.name)}">${icon} ${this.escapeHtml(ref.name)}</span>`;
        });
        badgesHtml += '</div>';
      }

      card.innerHTML = `
        <div class="history-card-header">
          <div style="min-width: 0; flex: 1;">
            ${badgesHtml}
            <div class="history-card-title">${this.escapeHtml(c.summary || 'No commit message')}</div>
          </div>
          ${unpushedHtml}
        </div>
        <div class="history-card-meta">
          <div class="history-card-author-row">
            <span class="history-card-avatar">${this.escapeHtml(initial)}</span>
            <span class="history-card-authors" title="${this.escapeHtml(authorText)}">${this.escapeHtml(authorText)}</span>
          </div>
          <div class="d-flex align-items-center gap-1">
            <span class="history-short-hash">${this.escapeHtml(c.short_hash || '')}</span>
            <span class="text-nowrap">${this.escapeHtml(c.date_rel || '')}</span>
          </div>
        </div>
      `;

      card.addEventListener('click', () => {
        this.selectCommit(c);
      });

      this.dom.historyListContainer.appendChild(card);
      cards.push(card);
    }

    if (isGraphMode && graphData) {
      requestAnimationFrame(() => {
        this.renderContinuousGraph(graphData, cards);
      });
    } else {
      const svg = document.getElementById('historyGraphContinuousCanvas');
      if (svg) svg.style.display = 'none';
    }
  }

  async selectCommit(commit) {
    if (!commit) return;
    this.selectedCommit = commit;

    // Update active highlight in left list
    const cards = this.dom.historyListContainer.querySelectorAll('.history-card');
    cards.forEach(card => {
      card.classList.remove('selected');
      const titleEl = card.querySelector('.history-card-title');
      if (titleEl && titleEl.textContent === commit.summary) {
        card.classList.add('selected');
      }
    });

    if (this.dom.inspectorEmptyState) this.dom.inspectorEmptyState.style.display = 'none';
    if (this.dom.inspectorContent) {
      this.dom.inspectorContent.style.setProperty('display', 'flex', 'important');
      this.dom.inspectorContent.style.setProperty('flex-direction', 'column', 'important');
    }

    // Populate header details
    if (this.dom.inspectorSummary) {
      this.dom.inspectorSummary.textContent = commit.summary || 'No commit message';
    }

    if (this.dom.inspectorShortHash) {
      this.dom.inspectorShortHash.textContent = commit.short_hash || commit.hash.substring(0, 7);
    }
    if (this.dom.btnCopyCommitHash) {
      this.dom.btnCopyCommitHash.title = `Click to copy full commit SHA: ${commit.hash}`;
    }

    if (this.dom.inspectorBody) {
      if (commit.body && commit.body.trim()) {
        this.dom.inspectorBody.textContent = commit.body.trim();
        this.dom.inspectorBody.style.display = 'block';
      } else {
        this.dom.inspectorBody.style.display = 'none';
      }
    }

    const initial = (commit.author ? commit.author.charAt(0).toUpperCase() : '?');
    if (this.dom.inspectorAvatar) {
      this.dom.inspectorAvatar.textContent = initial;
    }

    const authorText = commit.co_authors && commit.co_authors.length > 0
      ? `${commit.author}, ${commit.co_authors.join(', ')}`
      : commit.author;
    if (this.dom.inspectorAuthors) {
      this.dom.inspectorAuthors.textContent = authorText;
    }

    if (this.dom.inspectorDate) {
      this.dom.inspectorDate.textContent = `• ${commit.date_rel || ''}`;
    }

    // Reset diff & stats while loading
    if (this.dom.inspectorStatAdd) this.dom.inspectorStatAdd.textContent = '+...';
    if (this.dom.inspectorStatDel) this.dom.inspectorStatDel.textContent = '-...';
    if (this.dom.inspectorFilesCount) this.dom.inspectorFilesCount.textContent = 'Loading changed files...';
    if (this.dom.inspectorFilesList) this.dom.inspectorFilesList.innerHTML = '<div class="p-3 text-muted">Loading files...</div>';
    if (this.dom.inspectorDiffContent) this.dom.inspectorDiffContent.innerHTML = '<div class="p-4 text-center text-muted">Loading diff...</div>';

    try {
      const res = await fetch(`/api/commit-details?path=${encodeURIComponent(this.currentRepo)}&hash=${encodeURIComponent(commit.hash)}`);
      const details = await res.json();
      this.selectedCommitDetails = details;

      // Update total stats
      if (this.dom.inspectorStatAdd) this.dom.inspectorStatAdd.textContent = `+${details.total_added || 0}`;
      if (this.dom.inspectorStatDel) this.dom.inspectorStatDel.textContent = `-${details.total_deleted || 0}`;

      const files = details.files || [];
      if (this.dom.inspectorFilesCount) {
        this.dom.inspectorFilesCount.textContent = `${files.length} changed file${files.length === 1 ? '' : 's'}`;
      }

      this.renderCommitFiles(files);

      if (files.length > 0) {
        this.loadCommitFileDiff(commit.hash, files[0]);
      } else {
        if (this.dom.inspectorDiffContent) {
          this.dom.inspectorDiffContent.innerHTML = '<div class="p-4 text-center text-muted">No file changes in this commit (e.g. merge commit).</div>';
        }
      }
    } catch (err) {
      if (this.dom.inspectorFilesList) {
        this.dom.inspectorFilesList.innerHTML = `<div class="p-3 text-danger">Failed to load commit details: ${this.escapeHtml(err.message)}</div>`;
      }
    }
  }

  renderCommitFiles(files) {
    if (!this.dom.inspectorFilesList) return;
    this.dom.inspectorFilesList.innerHTML = '';

    files.forEach((file, index) => {
      const item = document.createElement('div');
      item.className = 'commit-file-item';
      if (index === 0) item.classList.add('selected');

      const statusClass = `status-${file.status || 'modified'}`;
      const statusLetter = (file.status_code || file.status || 'M')[0].toUpperCase();
      const statusBadge = `<span class="file-status-badge ${statusClass}">${statusLetter}</span>`;

      item.innerHTML = `
        <div class="d-flex align-items-center gap-2 text-truncate" style="flex: 1; min-width: 0;">
          ${statusBadge}
          <span class="text-truncate" title="${this.escapeHtml(file.path)}">${this.escapeHtml(file.path)}</span>
        </div>
        <div class="d-flex align-items-center gap-1 font-monospace" style="font-size: 11px;">
          <span class="text-success">+${file.added}</span>
          <span class="text-danger">-${file.deleted}</span>
        </div>
      `;

      item.addEventListener('click', () => {
        this.dom.inspectorFilesList.querySelectorAll('.commit-file-item').forEach(el => el.classList.remove('selected'));
        item.classList.add('selected');
        this.loadCommitFileDiff(this.selectedCommit.hash, file);
      });

      this.dom.inspectorFilesList.appendChild(item);
    });
  }

  async loadCommitFileDiff(hash, file) {
    this.selectedCommitFile = file;

    if (this.dom.inspectorDiffFileName) {
      this.dom.inspectorDiffFileName.textContent = file.path;
      this.dom.inspectorDiffFileName.title = file.path;
    }
    if (this.dom.inspectorDiffStatusBadge) {
      this.dom.inspectorDiffStatusBadge.className = `file-status-badge status-${file.status || 'modified'}`;
      this.dom.inspectorDiffStatusBadge.textContent = file.status || 'modified';
      this.dom.inspectorDiffStatusBadge.style.display = 'inline-block';
    }

    if (this.dom.inspectorDiffContent) {
      this.dom.inspectorDiffContent.innerHTML = '<div class="p-3 text-muted">Loading file diff...</div>';
    }

    try {
      const res = await fetch(`/api/commit-diff?path=${encodeURIComponent(this.currentRepo)}&hash=${encodeURIComponent(hash)}&file=${encodeURIComponent(file.path)}&hide_whitespace=${this.diffOptions.hideWhitespace}`);
      const data = await res.json();
    this.currentInspectorDiffData = data;
      this.renderDiff(data, file.path, this.dom.inspectorDiffContent);
    } catch (err) {
      if (this.dom.inspectorDiffContent) {
        this.dom.inspectorDiffContent.innerHTML = `<div class="p-3 text-danger">Failed to load diff: ${this.escapeHtml(err.message)}</div>`;
      }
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

  async loadUserProfile() {
    try {
      const res = await fetch(`/api/user?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();

      const git = data.git || {};
      const github = data.github || null;
      const isSigned = data.is_signed_in && github;

      const authorName = (isSigned ? (github.name || github.login) : (git.name || 'Sign in')).trim();
      const authorEmail = (isSigned ? (github.email || git.email) : (git.email || '')).trim();
      const initial = (authorName ? authorName.charAt(0).toUpperCase() : '?');

      // Topbar Profile Button
      if (this.dom.topbarUserName) {
        this.dom.topbarUserName.textContent = isSigned ? `@${github.login}` : (git.name || 'Profile');
      }

      if (this.dom.userAvatarContainer) {
        if (isSigned && github.avatar_url) {
          this.dom.userAvatarContainer.innerHTML = `<img src="${this.escapeHtml(github.avatar_url)}" class="user-avatar-img" alt="Avatar">`;
        } else {
          this.dom.userAvatarContainer.innerHTML = `<span class="user-avatar-circle">${this.escapeHtml(initial)}</span>`;
        }
      }

      if (this.dom.profileMenuAvatarContainer) {
        if (isSigned && github.avatar_url) {
          this.dom.profileMenuAvatarContainer.innerHTML = `<img src="${this.escapeHtml(github.avatar_url)}" class="rounded-circle border border-secondary" style="width:36px;height:36px;" alt="Avatar">`;
        } else {
          this.dom.profileMenuAvatarContainer.innerHTML = `<span class="user-avatar-circle" style="width:36px;height:36px;font-size:15px;">${this.escapeHtml(initial)}</span>`;
        }
      }

      // Profile Menu Header
      if (this.dom.profileMenuName) this.dom.profileMenuName.textContent = authorName;
      if (this.dom.profileMenuEmail) this.dom.profileMenuEmail.textContent = authorEmail || 'No email configured';

      // GitHub Status & Menu Items
      if (isSigned) {
        if (this.dom.githubStatusBadge) {
          this.dom.githubStatusBadge.className = 'badge bg-success';
          this.dom.githubStatusBadge.textContent = `GitHub: @${github.login}`;
        }
        if (this.dom.menuItemSignIn) this.dom.menuItemSignIn.style.display = 'none';
        if (this.dom.menuItemSignOut) this.dom.menuItemSignOut.style.display = 'flex';

        // Modal GitHub card
        if (this.dom.githubSignedInCard) this.dom.githubSignedInCard.style.display = 'block';
        if (this.dom.githubSignedOutCard) this.dom.githubSignedOutCard.style.display = 'none';
        if (this.dom.modalGithubAvatar) this.dom.modalGithubAvatar.src = github.avatar_url || '';
        if (this.dom.modalGithubName) this.dom.modalGithubName.textContent = github.name || github.login;
        if (this.dom.modalGithubLogin) this.dom.modalGithubLogin.textContent = `@${github.login}` + (github.public_repos ? ` • ${github.public_repos} public repos` : '');
        if (this.dom.modalGithubBio) this.dom.modalGithubBio.textContent = github.bio || '';
        if (this.dom.btnModalViewGitHubProfile) this.dom.btnModalViewGitHubProfile.href = github.html_url || `https://github.com/${github.login}`;
      } else {
        if (this.dom.githubStatusBadge) {
          this.dom.githubStatusBadge.className = 'badge bg-secondary';
          this.dom.githubStatusBadge.textContent = 'GitHub: Not Connected';
        }
        if (this.dom.menuItemSignIn) this.dom.menuItemSignIn.style.display = 'flex';
        if (this.dom.menuItemSignOut) this.dom.menuItemSignOut.style.display = 'none';

        // Modal GitHub card
        if (this.dom.githubSignedInCard) this.dom.githubSignedInCard.style.display = 'none';
        if (this.dom.githubSignedOutCard) this.dom.githubSignedOutCard.style.display = 'block';
      }

      this.currentUserData = data;
    } catch (err) {
      console.error('Failed to load user profile:', err);
    }
  }

  async openSettingsModal(defaultTab = 'accounts') {
    this.dom.settingsModalBackdrop.classList.add('show');
    this.switchSettingsTab(defaultTab);
    this.syncAutoRefreshSettingsUI();
    await this.loadGitConfig();
    await this.loadRemotes();
    if (this.dom.settingsActiveRepoPath) {
      this.dom.settingsActiveRepoPath.textContent = this.currentRepo || 'No repository open';
    }
  }

  closeSettingsModal() {
    this.dom.settingsModalBackdrop.classList.remove('show');
    if (this.dom.authAlertBox) this.dom.authAlertBox.style.display = 'none';
    if (this.dom.gitIdentityFeedback) this.dom.gitIdentityFeedback.style.display = 'none';
    if (this.dom.remoteFeedback) this.dom.remoteFeedback.style.display = 'none';
  }

  switchSettingsTab(tabName) {
    this.dom.settingsTabBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    const panels = {
      'accounts': document.getElementById('tabContentAccounts'),
      'git-identity': document.getElementById('tabContentGitIdentity'),
      'repository': document.getElementById('tabContentRepository'),
      'appearance': document.getElementById('tabContentAppearance'),
      'about': document.getElementById('tabContentAbout')
    };

    Object.keys(panels).forEach(key => {
      if (panels[key]) {
        panels[key].style.display = (key === tabName) ? 'block' : 'none';
      }
    });

    // Sync appearance radios and theme cards
    if (tabName === 'appearance') {
      const effectiveTheme = document.documentElement.getAttribute('data-theme') || 'dark';
      this.syncThemeUI(effectiveTheme);
      if (this.dockPosition === 'bottom') {
        this.dom.dockPosBottom.checked = true;
      } else if (this.dockPosition === 'right') {
        this.dom.dockPosRight.checked = true;
      }
    }
  }

  initTheme() {
    this.applyTheme(this.theme, false);

    // Watch OS system theme changes
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (this.theme === 'system') {
          this.applyTheme('system', false);
        }
      });
    }
  }

  applyTheme(themeName, persist = true) {
    this.theme = themeName || 'dark';
    if (persist) {
      localStorage.setItem('gitflow_theme', this.theme);
    }

    let effectiveTheme = this.theme;
    if (effectiveTheme === 'system') {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      effectiveTheme = prefersDark ? 'dark' : 'light';
    }

    document.documentElement.setAttribute('data-theme', effectiveTheme);
    document.body.setAttribute('data-theme', effectiveTheme);
    if (effectiveTheme === 'light') {
      document.body.classList.add('theme-light');
      document.body.classList.remove('theme-dark');
    } else {
      document.body.classList.add('theme-dark');
      document.body.classList.remove('theme-light');
    }

    this.syncThemeUI(effectiveTheme);

    // Update real terminal if initialized
    if (window.realTerminal && typeof window.realTerminal.setTheme === 'function') {
      window.realTerminal.setTheme(effectiveTheme);
    }
  }

  toggleTheme() {
    const currentResolved = document.documentElement.getAttribute('data-theme') || 'dark';
    const nextTheme = (currentResolved === 'light') ? 'dark' : 'light';
    this.applyTheme(nextTheme, true);
  }

  syncThemeUI(effectiveTheme) {
    // Update Topbar button icon and tooltip
    if (this.dom.btnToggleTheme) {
      const isLight = effectiveTheme === 'light';
      this.dom.btnToggleTheme.title = isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme';
      if (this.dom.themeToggleIcon) {
        if (isLight) {
          // Show Sun icon
          this.dom.themeToggleIcon.innerHTML = `<svg class="octicon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 12a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-1.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm5.657-8.157a.75.75 0 0 1 0 1.06l-.707.708a.75.75 0 0 1-1.06-1.061l.707-.707a.75.75 0 0 1 1.06 0Zm-9.193 9.192a.75.75 0 0 1 0 1.061l-.707.707a.75.75 0 0 1-1.06-1.06l.707-.708a.75.75 0 0 1 1.06 0ZM8 0a.75.75 0 0 1 .75.75v1a.75.75 0 0 1-1.5 0v-1A.75.75 0 0 1 8 0ZM8 13.5a.75.75 0 0 1 .75.75v1a.75.75 0 0 1-1.5 0v-1a.75.75 0 0 1 .75-.75ZM2.5 8a.75.75 0 0 1-.75.75h-1a.75.75 0 0 1 0-1.5h1A.75.75 0 0 1 2.5 8Zm13 0a.75.75 0 0 1-.75.75h-1a.75.75 0 0 1 0-1.5h1a.75.75 0 0 1 .75.75Zm-11.45-5.904a.75.75 0 0 1 1.06 0l.708.707a.75.75 0 0 1-1.06 1.061l-.708-.707a.75.75 0 0 1 0-1.061Zm9.192 9.192a.75.75 0 0 1 1.061 0l.707.708a.75.75 0 0 1-1.06 1.06l-.708-.707a.75.75 0 0 1 0-1.06Z"></path>
          </svg>`;
        } else {
          // Show Moon icon
          this.dom.themeToggleIcon.innerHTML = `<svg class="octicon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M9.598 1.591a.749.749 0 0 1 .785-.175 7.001 7.001 0 1 1-8.967 8.967.75.75 0 0 1 .961-.96 5.5 5.5 0 0 0 7.046-7.046.75.75 0 0 1 .175-.786Zm1.616 1.945a7 7 0 0 1-7.678 7.678 5.499 5.499 0 1 0 7.678-7.678Z"></path>
          </svg>`;
        }
      }
    }

    // Sync radio inputs in Settings Modal
    if (this.dom.themeRadios) {
      this.dom.themeRadios.forEach(radio => {
        radio.checked = (radio.value === this.theme);
      });
    }

    // Sync Theme Option Cards active styling
    if (this.dom.themeCardDark) {
      this.dom.themeCardDark.classList.toggle('active', this.theme === 'dark');
    }
    if (this.dom.themeCardLight) {
      this.dom.themeCardLight.classList.toggle('active', this.theme === 'light');
    }
    if (this.dom.themeCardSystem) {
      this.dom.themeCardSystem.classList.toggle('active', this.theme === 'system');
    }
  }

  async loadGitConfig() {
    try {
      const res = await fetch(`/api/config?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();

      if (this.dom.globalGitNameInput) this.dom.globalGitNameInput.value = data.global_name || '';
      if (this.dom.globalGitEmailInput) this.dom.globalGitEmailInput.value = data.global_email || '';
      if (this.dom.globalDefaultBranchInput) this.dom.globalDefaultBranchInput.value = data.default_branch || 'main';
      if (this.dom.localGitNameInput) this.dom.localGitNameInput.value = data.local_name || '';
      if (this.dom.localGitEmailInput) this.dom.localGitEmailInput.value = data.local_email || '';
    } catch (err) {
      console.error('Failed to load git config:', err);
    }
  }

  async saveGitIdentity() {
    try {
      this.dom.btnSaveGitIdentity.disabled = true;
      this.dom.btnSaveGitIdentity.textContent = 'Saving...';

      const payload = {
        path: this.currentRepo,
        global_name: this.dom.globalGitNameInput.value.trim(),
        global_email: this.dom.globalGitEmailInput.value.trim(),
        default_branch: this.dom.globalDefaultBranchInput.value.trim() || 'main',
        local_name: this.dom.localGitNameInput.value.trim(),
        local_email: this.dom.localGitEmailInput.value.trim()
      };

      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      this.dom.btnSaveGitIdentity.disabled = false;
      this.dom.btnSaveGitIdentity.textContent = 'Save Git Configuration';

      if (data.success) {
        this.dom.gitIdentityFeedback.style.display = 'inline-block';
        setTimeout(() => { if (this.dom.gitIdentityFeedback) this.dom.gitIdentityFeedback.style.display = 'none'; }, 3000);
        await this.loadUserProfile();
      }
    } catch (err) {
      this.dom.btnSaveGitIdentity.disabled = false;
      this.dom.btnSaveGitIdentity.textContent = 'Save Git Configuration';
      alert('Error saving Git configuration: ' + err.message);
    }
  }

  async handleSignIn() {
    const token = this.dom.githubTokenInput.value.trim();
    if (!token) {
      this.dom.authAlertBox.textContent = 'Please enter a Personal Access Token.';
      this.dom.authAlertBox.style.display = 'block';
      return;
    }

    this.dom.btnModalSignIn.disabled = true;
    this.dom.btnModalSignIn.textContent = 'Verifying...';
    this.dom.authAlertBox.style.display = 'none';

    try {
      const res = await fetch('/api/auth/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token })
      });
      const data = await res.json();

      this.dom.btnModalSignIn.disabled = false;
      this.dom.btnModalSignIn.textContent = 'Sign In';

      if (res.ok && data.success) {
        this.dom.githubTokenInput.value = '';
        await this.loadUserProfile();
      } else {
        this.dom.authAlertBox.textContent = data.error || 'Authentication failed. Check token validity.';
        this.dom.authAlertBox.style.display = 'block';
      }
    } catch (err) {
      this.dom.btnModalSignIn.disabled = false;
      this.dom.btnModalSignIn.textContent = 'Sign In';
      this.dom.authAlertBox.textContent = 'Network error: ' + err.message;
      this.dom.authAlertBox.style.display = 'block';
    }
  }

  async handleSignOut() {
    const ok = await this.showConfirm('Are you sure you want to sign out of GitHub?', 'Sign Out of GitHub');
    if (!ok) return;
    try {
      await fetch('/api/auth/signout', { method: 'POST' });
      await this.loadUserProfile();
    } catch (err) {
      await this.showAlert(err.message, 'Sign Out Error');
    }
  }

  async loadRemotes() {
    if (!this.currentRepo) return;
    try {
      const res = await fetch(`/api/remotes?path=${encodeURIComponent(this.currentRepo)}`);
      const data = await res.json();
      const origin = (data.remotes || []).find(r => r.name === 'origin');
      if (this.dom.settingsRemoteUrlInput) {
        this.dom.settingsRemoteUrlInput.value = origin ? origin.url : '';
      }
    } catch (err) {
      console.error('Failed to load remotes:', err);
    }
  }

  async saveRemoteUrl() {
    const url = this.dom.settingsRemoteUrlInput.value.trim();
    if (!url) return;

    try {
      this.dom.btnSaveRemoteUrl.disabled = true;
      this.dom.btnSaveRemoteUrl.textContent = 'Updating...';

      const res = await fetch('/api/remotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          name: 'origin',
          url: url,
          action: 'set-url'
        })
      });
      const data = await res.json();

      this.dom.btnSaveRemoteUrl.disabled = false;
      this.dom.btnSaveRemoteUrl.textContent = 'Update Remote URL';

      if (data.exit_code === 0) {
        this.dom.remoteFeedback.style.display = 'inline-block';
        setTimeout(() => { if (this.dom.remoteFeedback) this.dom.remoteFeedback.style.display = 'none'; }, 3000);
      } else {
        await this.showAlert(data.output || 'Unable to update remote repository URL.', 'Remote URL Error');
      }
    } catch (err) {
      this.dom.btnSaveRemoteUrl.disabled = false;
      this.dom.btnSaveRemoteUrl.textContent = 'Update Remote URL';
      await this.showAlert(err.message, 'Remote URL Error');
    }
  }

  async openExternal(target, url = '') {
    if (!this.currentRepo) return;
    try {
      await fetch('/api/open-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: this.currentRepo,
          target: target,
          url: url
        })
      });
    } catch (err) {
      console.error(`Failed to open in ${target}:`, err);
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
