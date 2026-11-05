# GitFlow Desktop — Quick Start Guide

A quick, simple guide to running, customizing, and building **GitFlow Desktop**.

---

## 1. Run as Desktop App (.exe)

- Double-click **`GitFlow.exe`** (or `dist\GitFlow.exe`).
- Opens immediately in a clean desktop window. Closes automatically when you exit.

---

## 2. Run in Your Web Browser

1. Open your terminal in the **`gitflow`** root folder.
2. Run:
   ```cmd
   .\bin\php\php.exe -S 127.0.0.1:8089 -t public server.php
   ```
3. Open your browser and go to: **[http://127.0.0.1:8089/](http://127.0.0.1:8089/)**

> ⚠️ **Important:** Always run the command from the main `gitflow` root folder. Do **not** `cd bin\php`, otherwise it cannot find `public` or `server.php`.

---

## 3. One-Click Launch (`start.bat`)

- Double-click **`start.bat`**.
- It frees port 8089, starts the server, and opens the app window automatically.

---

## 4. Customize the App

All user interface files are in the **`public/`** folder:

| To Change... | Edit File |
|---|---|
| **Colors, theme, styling** | `public/css/app.css` |
| **Buttons, layout, HTML** | `public/index.html` |
| **Features & Git actions** | `public/js/git-gui.js` |
| **Backend Git CLI commands** | `server.php` |

Save your changes and press **`F5`** in your browser to see them instantly.

---

## 5. Rebuild the .exe (`build.bat`)

After customizing, create a new standalone `.exe` in under 2 seconds:

1. Close any running instances of GitFlow Desktop.
2. Double-click **`build.bat`** (or run `.\build.bat` in terminal).
3. Your new executable will be generated at **`dist\GitFlow.exe`** and **`GitFlow.exe`**.

---

## 6. If You Downloaded as a ZIP

1. Extract the ZIP to any folder (e.g., `C:\gitflow`).
2. Double-click **`GitFlow.exe`** to use, or edit files and run **`build.bat`** to recompile. No extra software needed.

---

## 7. Troubleshooting

- **`ERR_CONNECTION_REFUSED`**: The PHP server is not running. Double-click `start.bat` or run the Step 2 command above.
- **`Directory public does not exist`**: You are in the wrong folder. Return to the root folder (`cd ..\..`) and run the command from `gitflow`.

