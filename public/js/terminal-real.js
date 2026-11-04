/**
 * GitFlow Desktop - Real CLI Terminal
 * 
 * Embedded Xterm.js instance bound to the currently selected repository.
 * Sends approved CLI commands to POST /api/git and displays stdout/stderr.
 */

class RealTerminal {
  constructor() {
    this.term = null;
    this.fitAddon = null;
    this.commandBuffer = '';
    this.history = [];
    this.historyIndex = -1;
    this.isInitialized = false;

    window.addEventListener('DOMContentLoaded', () => {
      this.initTerminal();
    });
  }

  initTerminal() {
    const container = document.getElementById('terminalContainer');
    if (!container || this.isInitialized) return;

    if (typeof Terminal === 'undefined') {
      console.warn('Xterm library not yet loaded.');
      return;
    }

    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    const isLight = currentTheme === 'light';

    this.term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      fontFamily: 'Consolas, "Courier New", monospace',
      scrollback: 5000,
      theme: {
        background: isLight ? '#f6f8fa' : '#0d1117',
        foreground: isLight ? '#1f2328' : '#c9d1d9',
        cursor: isLight ? '#0969da' : '#58a6ff',
        selectionBackground: isLight ? 'rgba(9, 105, 218, 0.25)' : 'rgba(56, 139, 253, 0.3)'
      },
      convertEol: true
    });

    if (typeof FitAddon !== 'undefined' && FitAddon.FitAddon) {
      this.fitAddon = new FitAddon.FitAddon();
      this.term.loadAddon(this.fitAddon);
    }

    this.term.open(container);
    this.isInitialized = true;

    this.term.writeln('\x1b[1;36mGitFlow Desktop Real CLI Terminal\x1b[0m');
    this.term.writeln('\x1b[90mConnected to local native Git runner (zero disk lock)\x1b[0m\r\n');
    this.prompt();

    this.fit();
    window.addEventListener('resize', () => this.fit());

    this.term.onData(data => this.handleData(data));
  }

  fit() {
    if (this.fitAddon && this.term && this.term.element && this.term.element.offsetParent !== null) {
      try {
        this.fitAddon.fit();
      } catch (e) {
        // Suppress fit errors during transitions
      }
    }
  }

  prompt() {
    this.term.write('\x1b[1;32mgitflow\x1b[0m:\x1b[1;34mrepo\x1b[0m$ ');
  }

  focus() {
    if (this.term) {
      this.term.focus();
      this.fit();
    }
  }

  async handleData(data) {
    if (!this.term) return;

    // Enter key (Carriage return)
    if (data === '\r') {
      this.term.writeln('');
      const cmd = this.commandBuffer.trim();
      this.commandBuffer = '';

      if (cmd) {
        this.history.push(cmd);
        this.historyIndex = this.history.length;
        await this.executeCommand(cmd);
      } else {
        this.prompt();
      }
      return;
    }

    // Backspace
    if (data === '\u007F' || data === '\b') {
      if (this.commandBuffer.length > 0) {
        this.commandBuffer = this.commandBuffer.slice(0, -1);
        this.term.write('\b \b');
      }
      return;
    }

    // Arrow keys
    if (data === '\x1b[A') { // Up arrow
      if (this.history.length > 0 && this.historyIndex > 0) {
        this.historyIndex--;
        this.replaceCommandLine(this.history[this.historyIndex]);
      }
      return;
    }
    if (data === '\x1b[B') { // Down arrow
      if (this.historyIndex < this.history.length - 1) {
        this.historyIndex++;
        this.replaceCommandLine(this.history[this.historyIndex]);
      } else {
        this.historyIndex = this.history.length;
        this.replaceCommandLine('');
      }
      return;
    }

    // Normal typing
    if (data >= ' ' || data === '\t') {
      this.commandBuffer += data;
      this.term.write(data);
    }
  }

  replaceCommandLine(text) {
    while (this.commandBuffer.length > 0) {
      this.term.write('\b \b');
      this.commandBuffer = this.commandBuffer.slice(0, -1);
    }
    this.commandBuffer = text;
    this.term.write(text);
  }

  async executeCommand(cmd) {
    if (cmd === 'clear') {
      this.term.clear();
      this.prompt();
      return;
    }

    const repoPath = window.gitGui ? window.gitGui.currentRepo : '';

    try {
      const res = await fetch('/api/git', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: cmd,
          repo_path: repoPath
        })
      });

      const data = await res.json();
      if (data.error) {
        this.term.writeln(`\x1b[31mError: ${data.error}\x1b[0m`);
      } else {
        if (data.output) {
          const formatted = data.output.replace(/\r?\n/g, '\r\n');
          this.term.writeln(formatted);
        }
      }

      // Automatically refresh Git GUI status after CLI commands run
      if (window.gitGui) {
        window.gitGui.refreshStatus();
      }
    } catch (err) {
      this.term.writeln(`\x1b[31mTerminal execution error: ${err.message}\x1b[0m`);
    }

    this.prompt();
  }

  setTheme(themeName) {
    if (!this.term) return;
    const isLight = themeName === 'light';
    this.term.options.theme = {
      background: isLight ? '#f6f8fa' : '#0d1117',
      foreground: isLight ? '#1f2328' : '#c9d1d9',
      cursor: isLight ? '#0969da' : '#58a6ff',
      selectionBackground: isLight ? 'rgba(9, 105, 218, 0.25)' : 'rgba(56, 139, 253, 0.3)'
    };
  }
}

window.realTerminal = new RealTerminal();
