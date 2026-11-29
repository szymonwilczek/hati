<div align="center">
  <img src="assets/hati_icon.svg" width="150" height="150" alt="Hati Icon">
  <h1>Hati</h1>
  <p><strong>Native cursor highlighter for GNOME Shell on Wayland.</strong></p>

  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-GPL--3.0-green?style=flat-square" alt="License">
  </a>
  <a href="https://wayland.freedesktop.org">
    <img src="https://img.shields.io/badge/Platform-Wayland-orange?style=flat-square" alt="Wayland">
  </a>
</div>

<br>

## Overview

**Hati** is a GNOME Shell extension designed to solve a specific problem: demonstrating software on Wayland. Traditional X11 overlay tools often fail or introduce lag on Wayland compositors. Hati integrates directly into the GNOME Shell rendering pipeline using GLSL shaders, ensuring zero latency and perfect frame synchronization.

It provides a highly customizable visual ring around your cursor, essential for:
- **Teaching / Lectures**
- **Screen Recording**
- **Live Demonstrations**
- **Accessibility**

## Preview

https://github.com/user-attachments/assets/778d996f-08ca-45d9-92bc-cc9d4ac6312a

## Features

| Category | Description |
|----------|-------------|
| **Performance** | **Memory:** ~2-3MB. **Render Time:** ~4.7ms/frame. **Zero Copy** tracking. |
| **Visuals** | Dual-ring design (Solid/Dashed), Corner Radius (Squircle/Circle), dynamic Glow effects. |
| **Interaction** | Visual feedback for clicks: **Pulse**, **Ripple**, **Glow Burst**. Distinct Left/Right click colors. |
| **Utilities** | **Spotlight Mode** (dim screen except cursor), **GPU Magnifier** (instant zoom). Customizable shortcuts. |
| **Config** | Changes apply instantly. **Shareable Presets** (Import/Export JSON). Native GTK4 preferences window. |

## Installation

### Method 1: GNOME Extensions Website

Install via GNOME Extensions: [Hati Cursor Highlighter](https://extensions.gnome.org/extension/9209/hati-cursor-highlighter/).

### Method 2: Manual Installation
1. Download the latest release from [Releases](https://github.com/szymonwilczek/hati/releases).
2. Install via CLI:
   ```bash
   gnome-extensions install hati@szymonwilczek.github.io.zip
   ```
3. Restart GNOME Shell (Log out/in on Wayland).
4. Enable the extension:
   ```bash
   gnome-extensions enable hati@szymonwilczek.github.io
   ```

### Method 3: Build from Source

You'll need following dependencies: 
- `make`
- `zip`

```bash
# Clone repository
git clone https://github.com/szymonwilczek/hati.git
cd hati

# Build and install
make install
```

#### Alternative: Shell Script (No Make required)
If you don't have `make` installed, you can use the provided script:
```bash
./scripts/install.sh
```

## Configuration

Settings can be accessed via the **Extensions** app or by right-clicking the extension icon if enabled. 

- **Appearance:** Show Cursor Ring, Shape (Circle/Square), Size, Colors, Opacity, Border Weight.
- **Behavior:** Auto-hide timeout, Inertia physics sliders.
- **Utilities:** Spotlight configuration, Magnifier zoom level & keys.
- **Presets:** Built-in collections, **Import/Export** functionality to share configs.

### Spotlight

Keep **Enable Hati** on and turn off **Show Cursor Ring** under **Appearance → Core**
to use Spotlight or the magnifier without the ring, borders, glow, or ring click
effects. All three features retain their settings.

Under **Behavior → Spotlight**, enable Spotlight and choose an activation mode.

| Mode | Behavior |
|------|----------|
| Hold a Modifier | Hold the configured modifier (Alt by default) for as long as Spotlight should appear. |
| Toggle with a Shortcut | Press the shortcut once to turn Spotlight on and again to turn it off. Click **Toggle Shortcut** to record a new combination or restore the default (Super+Alt+H). |
| Always On | Show Spotlight whenever Hati and Spotlight are enabled. |

GNOME Shell handles the toggle shortcut globally in the desktop and overview.
Choose a combination with Ctrl, Alt, or Super that GNOME or another extension
has not reserved. The hold
mode uses the compositor's modifier mask, so left and right variants can both
activate it. The activation mode and shortcut are saved in GSettings and included
in presets. Toggling Spotlight on applies to the current run of Hati. Use
**Always On** to restore Spotlight automatically when Hati starts. Spotlight
hides on the lock screen and resumes on unlock.

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

Debug logging is off by default. To enable it, set `HATI_DEBUG=1` in the environment of the process running the extension, e.g. a nested session:

```bash
HATI_DEBUG=1 dbus-run-session gnome-shell --devkit
```

### Verifying ring visibility and Spotlight

Run `glib-compile-schemas --strict --dry-run extension/schemas` to check the
schema. With the development build loaded in a GNOME Shell Wayland test session,
check the following in Hati's preferences.

1. With the ring visible, try both mouse buttons, glow, RGB, inertia, auto-hide
   and the magnifier. Turn off **Show Cursor Ring** and confirm the entire ring
   disappears while the magnifier still responds to its modifier. Restore the
   ring and confirm its appearance and behavior settings are retained.
2. With the ring hidden and **Hold a Modifier** selected, hold and release the
   configured key over a focused Wayland app. Confirm Spotlight follows the
   pointer and disappears after release.
3. Select **Toggle with a Shortcut**. Press the shortcut over an app and in the
   overview, then hold it down to check that auto-repeat does not toggle
   repeatedly. Record another combination and confirm it takes effect
   immediately. Toggle rapidly during the fade to check for overlapping
   overlays.
4. Select **Always On**. Confirm the overlay follows the pointer, ignores the
   ring's auto-hide delay, and responds to changes in size, opacity, rotation,
   and shape. Lock and unlock the session. Where available, change the monitor
   layout while Spotlight is active and check the overlay covers the stage.
5. Turn off **Enable Spotlight**, then turn off **Enable Hati**, including
   during a fade. Confirm the overlay clears and no shortcut still activates it.
   Reopen preferences and apply a saved preset to verify that ring visibility,
   the mode and the shortcut persist.

The ring's drawing area and effects are released while it is hidden. Spotlight
uses one overlay through fade reversals and releases it when the fade finishes.
The shared frame clock pauses when the visuals settle. Idle polling remains for
enabled features that need modifier or button state over Wayland clients.

## License

Copyright (C) 2026 Szymon Wilczek

Hati is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE). Forks and redistributed copies must keep the copyright and license notices in each file.
