# the untitled dock

*Less interface. More intention.*

A minimalist, monochromatic floating desktop dock for Windows 10 and Windows 11 built with **Tauri 2**, **Rust**, **React**, **TypeScript**, **Vite**, **Zustand**, **@dnd-kit**, and **`@tauri-apps/plugin-store`**.

## Implemented Features

- **Minimalist Monochromatic Design**: Floating horizontal capsule with rounded corners, translucent surface, hairline border, soft ambient shadow, and zero permanent labels, titles, search bars, clocks, widgets, or settings chrome.
- **Dark & Light Themes**: CSS-variable theme system built strictly on the dark (`#171717`, `#242424`, `#FFFFFF`, `#A0A0A0`) and light (`#F2F2F2`, `#FFFFFF`, `#171717`, `#777777`) palettes.
- **10 Original Animated Monochromatic SVG Icons**: Custom squircle-framed geometric artwork for **Folder**, **Browser**, **Terminal**, **Code**, **Settings**, **Music**, **Documents**, **Trash**, **Home**, and **Generic Application**. Strictly static at idle; each performs a subtle individual animation on hover (folder flap opens, compass needle rotates, terminal cursor blinks, code brackets spread, gear rotates, equalizer bars animate, page corner folds, trash lid lifts and tilts, home roof lifts, app quad expands). Respects `prefers-reduced-motion`.
- **Native Windows Application Icons & Custom Images**: Extracts native icons from `.exe`, `.lnk`, and shell items in Rust using `IShellItemImageFactory` (128×128 with alpha un-premultiplication) and `PrivateExtractIconsW` fallback, cached as PNGs under `%LOCALAPPDATA%\the-untitled-dock\icons`. Supports switching any item between **Custom** (monochromatic animated), **Native** (extracted Windows icon), or **Image…** (user-selected `.png`, `.ico`, `.svg`, `.jpg`, `.jpeg`, `.webp`).
- **Application Management & Launching**:
  - Auto-populates on first run with real detected Windows apps (File Explorer, installed browser, Windows Terminal / PowerShell, VS Code / Cursor if present, Spotify / VLC if present, Documents, and Recycle Bin).
  - Add applications or folders via native Windows file pickers (`IFileOpenDialog`) or drag-and-drop directly onto the dock.
  - Launch executables, `.lnk` shortcuts, folders, and shell URIs (`shell:RecycleBinFolder`, `ms-settings:`) natively via `ShellExecuteW` with error handling and transient feedback toast on invalid paths.
  - Reorder items via `@dnd-kit` horizontal drag-and-drop.
  - Remove items, reveal in File Explorer, bring running apps to the front, or empty Recycle Bin from the right-click context menu.
- **Windows Desktop Integration**:
  - Frameless, transparent, always-on-top native window (`WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED` with `WS_EX_APPWINDOW` cleared) so the dock does not appear in the taskbar/Alt+Tab and avoids stealing keyboard focus during interaction.
  - Selective click-through (`WS_EX_TRANSPARENT` toggled dynamically by cursor proximity to the capsule rect).
  - DPI-aware positioning anchored to monitor work area (`rcWork`, respecting the Windows taskbar) for `bottom-center`, `bottom-left`, and `bottom-right`, plus multi-monitor selection when multiple displays are connected.
  - Smooth auto-hide with bottom-edge reveal trigger and fullscreen-window auto-hiding.
  - Running-application detection via `EnumWindows` + `DWMWA_CLOAKED` filtering + process image path resolution (plus smart `CabinetWClass` detection for Explorer folders and Recycle Bin), displayed as a tiny monochromatic indicator dot.
  - System tray integration (Show Dock, Add Application…, Settings, Quit), single-instance guard, and optional Start with Windows (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`).
- **Minimal Settings & Context Menu**: Accessed via right-click on the dock or from the system tray icon (no permanent settings button on the dock). Persists all applications, order, icon preferences, theme, position, display, icon size, auto-hide, and default icon source via Zustand + `@tauri-apps/plugin-store` (`%APPDATA%\com.untitled.dock\dock-config.json`).

## Project Structure

```text
the-untitled-dock/
├── src/
│   ├── assets/icons/           # Standalone SVG exports of the 10 custom icons
│   ├── components/
│   │   ├── Dock/               # Dock, DockItem, DockContextMenu, DockSeparator
│   │   ├── Icons/              # IconRenderer, IconRegistry, 10 animated SVG icons
│   │   └── Settings/           # SettingsPanel (General & Applications tabs)
│   ├── hooks/                  # useRunningApps, useReducedMotion
│   ├── store/                  # Zustand + @tauri-apps/plugin-store persistence
│   ├── styles/                 # themes.css, global.css, dock.css, animations.css
│   ├── types/                  # Explicit TypeScript interfaces
│   ├── utils/                  # Tauri IPC bridge & dock layout defaults
│   ├── App.tsx
│   └── main.tsx
└── src-tauri/
    ├── capabilities/           # Scoped Tauri 2 permissions (default, settings)
    ├── icons/                  # Monochrome PNG & ICO bundle/tray icons
    └── src/
        ├── commands/           # applications.rs, icons.rs, window.rs
        ├── state.rs            # Shared AppState
        ├── win32.rs            # Native Win32 styles, monitors, launcher, watcher
        ├── lib.rs              # Tauri builder, tray, drag-and-drop, commands
        └── main.rs
```

## Development

Requirements:
- Windows 10 or Windows 11 with WebView2 Runtime
- Node.js 20+
- Rust stable (`x86_64-pc-windows-msvc`) and Visual Studio C++ Build Tools

```powershell
npm install
npm run build
npx tauri dev
```

## Build Instructions

Standalone Windows executable:

```powershell
npx tauri build --no-bundle
```

Output: `src-tauri/target/release/the-untitled-dock.exe`

Windows NSIS installer:

```powershell
npx tauri build
```

Output: `src-tauri/target/release/bundle/nsis/the untitled dock_1.0.0_x64-setup.exe`

## Remaining Limitations

- **Backdrop blur over desktop windows**: WebView2 CSS `backdrop-filter: blur()` only blurs content within the WebView2 surface rather than live windows behind a transparent HWND. To avoid muddy text legibility while avoiding `SetWindowRgn` shadow clipping, the capsule uses a richly calibrated translucent gradient surface with a subtle hairline border and ambient shadow. True per-pixel desktop acrylic blur around a soft-shadowed rounded capsule would require a custom DWM/DirectComposition rendering surface.
- **Packaged (UWP/MSIX) app launching & running detection**: The app picker supports `.exe`, `.lnk`, `.bat`, `.cmd`, and folders (plus drag-and-drop). Packaged Microsoft Store apps that do not expose a standalone `.exe` or `.lnk` are not currently enumerated automatically.
- **Window positioning edge**: Positioning currently supports bottom-center, bottom-left, and bottom-right on any selected display. Side-edge (left/right vertical) or top-edge docking is not included.
- **Per-app taskbar thumbnail previews**: Running indicators show a minimal active dot and right-click **Bring to Front** action, without Windows thumbnail previews or window-group jump lists.
- **Multiple windows of the same Explorer folder**: Folder running-state detection matches `CabinetWClass` window titles against the folder name, which may occasionally match unrelated folders that share the same leaf name.
