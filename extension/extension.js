// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Szymon Wilczek

import Clutter from "gi://Clutter";
import Cogl from "gi://Cogl";
import GLib from "gi://GLib";
import Shell from "gi://Shell";
import St from "gi://St";
import Gio from "gi://Gio";

import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { hslToRgb } from "./utils.js";
import {
  buildDrawSettings,
  calculateCanvasSize,
} from "./modules/style-manager.js";
import { Physics, STEP_MS } from "./modules/physics.js";
import { Glow } from "./modules/glow.js";
import { renderHighlight } from "./modules/highlight-renderer.js";
import { initShaders } from "./shaders/shaders.js";
import { Magnifier } from "./modules/magnifier.js";
import { AutoHide } from "./modules/auto-hide.js";
import Indicator from "./modules/indicator.js";
import { Spotlight } from "./modules/spotlight.js";
import { debugLog } from "./debug.js";

const BUTTON_MASK =
  Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON3_MASK;

export default class HatiExtension extends Extension {
  constructor(metadata) {
    super(metadata);
    this._containerActor = null;
    this._timeline = null;
    this._settings = null;
    this._settingsChangedId = null;
    this._indicator = null;
  }

  async enable() {
    debugLog("[Hati] Enabling cursor highlighter...");

    const shaderLoad = initShaders(this.path);
    this._shaderLoad = shaderLoad;
    await shaderLoad;
    if (this._shaderLoad !== shaderLoad) return;
    this._shaderLoad = null;

    this._settings = this.getSettings();
    this._interfaceSettings = new Gio.Settings({
      schema_id: "org.gnome.desktop.interface",
    });

    // watch for settings changes
    this._settingsChangedId = this._settings.connect_after(
      "changed",
      (_settings, key) => {
        this._onSettingsChanged(key);
      },
    );

    // watch for system accent changes
    this._interfaceSettingsChangedId = this._interfaceSettings.connect(
      "changed::accent-color",
      () => {
        if (this._settings.get_boolean("use-system-accent")) {
          this._refreshStyle();
        }
      },
    );

    this._syncIndicator();

    this._syncEnabled();

    debugLog("[Hati] Enabled successfully");
  }

  disable() {
    debugLog("[Hati] Disabling cursor highlighter...");

    if (this._indicator) {
      this._indicator.destroy();
      this._indicator = null;
    }

    this._shaderLoad = null;
    this._stop();

    // cleanup settings
    if (this._settings) {
      if (this._settingsChangedId) {
        this._settings.disconnect(this._settingsChangedId);
        this._settingsChangedId = null;
      }
      this._settings = null;
    }

    if (this._interfaceSettings) {
      if (this._interfaceSettingsChangedId) {
        this._interfaceSettings.disconnect(this._interfaceSettingsChangedId);
        this._interfaceSettingsChangedId = null;
      }
      this._interfaceSettings = null;
    }

    debugLog("[Hati] Disabled successfully");
  }

  _start() {
    if (this._timeline) return;

    this._physics = new Physics(this._settings);
    this._magnifier = new Magnifier(this._settings, this._physics);
    this._spotlight = new Spotlight(this._settings, () => this._syncTracking());

    this._timeline = new Clutter.Timeline({
      actor: Main.layoutManager.uiGroup,
      duration: 1000,
      repeat_count: -1,
    });
    this._timelineId = this._timeline.connect("new-frame", (timeline) => {
      this._tick(timeline.get_delta());
    });
    this._lastPointer = null;

    this._cursorTracker = global.backend.get_cursor_tracker();
    this._syncMagnifierInput();
    this._syncRing();
  }

  _stop() {
    if (!this._timeline) return;

    this._syncCursorTracking(false);
    this._cursorTracker = null;
    if (this._stageEventId) {
      global.stage.disconnect(this._stageEventId);
      this._stageEventId = null;
    }
    this._clearIdlePoll();

    this._timeline.stop();
    this._timeline.disconnect(this._timelineId);
    this._timeline.set_actor(null);
    this._timeline = null;
    this._timelineId = null;
    this._lastPointer = null;

    this._removeHighlightActor();
    this._magnifier.destroy();
    this._magnifier = null;
    this._spotlight.destroy();
    this._spotlight = null;
    this._physics = null;
  }

  _syncRing() {
    if (!this._timeline) return;

    // Prefer the ring's monitor-specific clock while the ring is visible.
    if (this._settings.get_boolean("ring-enabled")) {
      if (!this._containerActor) {
        this._createHighlightActor();
        this._timeline.set_actor(this._containerActor);
      }
    } else if (this._containerActor) {
      this._timeline.set_actor(Main.layoutManager.uiGroup);
      this._removeHighlightActor();
    }

    this._syncTracking();
  }

  _syncMagnifierInput() {
    if (this._magnifier.getActivationMask()) {
      this._stageEventId ??= global.stage.connect(
        "captured-event",
        (_actor, event) => {
          if (this._magnifier.handleKeyEvent(event)) this._syncTracking();
          return Clutter.EVENT_PROPAGATE;
        },
      );
    } else if (this._stageEventId) {
      global.stage.disconnect(this._stageEventId);
      this._stageEventId = null;
    }
  }

  _createHighlightActor() {
    this._containerActor = new St.Widget({
      style_class: "hati-container",
      reactive: false,
      can_focus: false,
      layout_manager: new Clutter.BinLayout(),
    });

    this._canvas = new St.DrawingArea({
      style_class: "hati-canvas",
      reactive: false,
      can_focus: false,
      x_align: Clutter.ActorAlign.CENTER,
      y_align: Clutter.ActorAlign.CENTER,
    });

    this._canvas.connect("repaint", (area) => {
      this._drawHighlight(area);
    });

    if (Shell.util_set_hidden_from_pick) {
      Shell.util_set_hidden_from_pick(this._containerActor, true);
      Shell.util_set_hidden_from_pick(this._canvas, true);
    }

    this._containerActor.add_child(this._canvas);

    this._rgbEnabled = this._settings.get_boolean("rgb-enabled");
    this._rgbSpeed = this._settings.get_double("rgb-speed");
    this._glow = new Glow(this._settings);
    this._autoHide = new AutoHide(
      this._settings,
      this._canvas,
      this._containerActor,
    );

    this._refreshStyle();
    const [x, y] = global.get_pointer();
    this._positionRing(x, y);

    global.stage.add_child(this._containerActor);
    const overlay = this._spotlight.actor;
    if (overlay) global.stage.set_child_below_sibling(this._containerActor, overlay);

    global.compositor.disable_unredirect();
    this._containerActor.connect("destroy", () => global.compositor.enable_unredirect());
  }

  _removeHighlightActor() {
    if (!this._containerActor) return;

    this._autoHide.destroy();
    this._containerActor.destroy();
    this._containerActor = null;
    this._canvas = null;
    this._autoHide = null;
    this._glow = null;
    this._rgbTint = null;
    this._rgbTintColor = null;
    this._clickState = null;
    this._drawSettings = null;
  }

  _hasActiveVisuals() {
    return (
      this._containerActor !== null ||
      this._magnifier.isActive() ||
      this._spotlight.isActive()
    );
  }

  _syncTracking() {
    const active = this._hasActiveVisuals();
    this._syncCursorTracking(active);
    if (active) {
      this._wake();
    } else {
      this._lastPointer = null;
      this._pause();
    }
  }

  _syncCursorTracking(active) {
    if (active) {
      this._cursorMovedId ??= this._cursorTracker.connect(
        "position-invalidated",
        () => this._wake(),
      );
    } else if (this._cursorMovedId) {
      this._cursorTracker.disconnect(this._cursorMovedId);
      this._cursorMovedId = null;
    }
  }

  _wake() {
    if (this._timeline.is_playing() || !this._hasActiveVisuals()) return;

    this._clearIdlePoll();
    this._timeline.start();
  }

  _pause() {
    this._timeline.stop();
    this._syncIdlePoll();
  }

  _clearIdlePoll() {
    if (!this._idlePollId) return;

    GLib.source_remove(this._idlePollId);
    this._idlePollId = null;
  }

  _syncIdlePoll() {
    let watchedMask =
      this._magnifier.getActivationMask() | this._spotlight.getActivationMask();
    if (this._canvas && (this._clickState || this._settings.get_boolean("auto-hide"))) {
      watchedMask |= BUTTON_MASK;
    }

    this._clearIdlePoll();
    if (!watchedMask) return;

    // Wayland clients can consume button and modifier events before the stage
    // sees them. While idle, poll only for input used by an enabled feature.
    this._idlePollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
      const [x, y, mask] = global.get_pointer();
      this._pollActivation(mask);
      if (!this._hasActiveVisuals()) {
        this._syncCursorTracking(false);
        this._lastPointer = null;
        return GLib.SOURCE_CONTINUE;
      }

      const last = this._lastPointer;
      if (
        last &&
        x === last[0] &&
        y === last[1] &&
        !((mask ^ last[2]) & watchedMask)
      ) {
        return GLib.SOURCE_CONTINUE;
      }

      this._idlePollId = null;
      this._syncTracking();
      return GLib.SOURCE_REMOVE;
    });
  }

  _pollActivation(mask) {
    this._magnifier.pollActivation(mask);
    this._spotlight.pollActivation(mask);
  }

  _isSettled(pointerX, pointerY, mask) {
    const last = this._lastPointer;
    return (
      last !== null &&
      last[0] === pointerX &&
      last[1] === pointerY &&
      last[2] === mask &&
      this._physics.isSettled(pointerX, pointerY) &&
      !this._clickState?.active &&
      !(this._canvas && this._rgbEnabled) &&
      !this._magnifier.isActive() &&
      (!this._autoHide || this._autoHide.isSettled())
    );
  }

  /**
   * Per-frame update
   * @param {number} deltaMs - Time since the previous frame in ms
   */
  _tick(deltaMs) {
    const [pointerX, pointerY, mask] = global.get_pointer();
    this._pollActivation(mask);

    if (!this._hasActiveVisuals()) {
      this._syncTracking();
      return;
    }

    if (!this._lastPointer) this._physics.reset(pointerX, pointerY);
    const [curX, curY] = this._physics.update(pointerX, pointerY, deltaMs);
    this._magnifier.update(curX, curY);
    this._spotlight.update(curX, curY);
    if (this._canvas) this._updateRing(curX, curY, mask, deltaMs);

    const settled = this._isSettled(pointerX, pointerY, mask);
    this._lastPointer = [pointerX, pointerY, mask];
    if (settled) this._pause();
  }

  _updateClickAnimation(pressedButton, deltaMs) {
    // react to state changes
    if (pressedButton && !this._clickState.active) {
      // START CLICK
      this._clickState.active = true;
      this._clickState.button = pressedButton;
      this._clickState.progress = 0.0;
      this._clickState.closing = false;
      this._canvas.queue_repaint();
    } else if (
      !pressedButton &&
      this._clickState.active &&
      !this._clickState.closing
    ) {
      // RELEASE CLICK
      this._clickState.closing = true;
    }

    // animate progress
    if (this._clickState.active) {
      const speed = (0.15 * deltaMs) / STEP_MS;

      if (!this._clickState.closing) {
        if (this._clickState.progress < 1.0) {
          this._clickState.progress = Math.min(
            1.0,
            this._clickState.progress + speed,
          );
          this._canvas.queue_repaint();
        }
      } else {
        if (this._clickState.progress > 0.0) {
          this._clickState.progress = Math.max(
            0.0,
            this._clickState.progress - speed,
          );
          this._canvas.queue_repaint();
        } else {
          this._clickState.active = false;
          this._clickState.button = null;
        }
      }
    }
  }

  _positionRing(x, y) {
    this._containerActor.set_position(
      x - this._containerActor.get_width() / 2,
      y - this._containerActor.get_height() / 2,
    );
  }

  _updateRing(x, y, mask, deltaMs) {
    this._autoHide.update(x, y, (mask & BUTTON_MASK) !== 0, deltaMs);
    if (this._clickState) {
      const leftPressed = (mask & Clutter.ModifierType.BUTTON1_MASK) !== 0;
      const rightPressed = (mask & Clutter.ModifierType.BUTTON3_MASK) !== 0;
      const pressedButton = leftPressed ? "left" : rightPressed ? "right" : null;
      this._updateClickAnimation(pressedButton, deltaMs);
    }

    this._positionRing(x, y);

    if (this._rgbEnabled) {
      const now = GLib.get_monotonic_time() / 1000; // ms
      const speed = this._rgbSpeed || 2.0;
      const hue = (now * speed * 0.1) % 360;
      const rgb = hslToRgb(hue, 1.0, 0.5);

      if (this._clickState?.active) {
        this._setRgbTint(false);
        this._setDrawColor(rgb.red, rgb.green, rgb.blue);
        this._canvas.queue_repaint();
      } else {
        this._setRgbTint(true);
        this._rgbTintColor.red = rgb.red;
        this._rgbTintColor.green = rgb.green;
        this._rgbTintColor.blue = rgb.blue;
        this._rgbTint.set_tint(this._rgbTintColor);
      }
    }
  }

  /**
   * Switch between recoloring the highlight on the GPU and drawing the color
   * into the canvas. With the tint on, the canvas holds a white highlight
   * and only the effect's uniform changes each frame, so the hue animation
   * needs no Cairo redraw.
   * @param {boolean} enabled
   */
  _setRgbTint(enabled) {
    if (enabled === !!this._rgbTint) return;

    if (enabled) {
      this._rgbTintColor = new Cogl.Color({
        red: 255,
        green: 255,
        blue: 255,
        alpha: 255,
      });
      this._rgbTint = new Clutter.ColorizeEffect({ tint: this._rgbTintColor });
      this._canvas.add_effect(this._rgbTint);
      this._setDrawColor(255, 255, 255);
    } else {
      this._canvas.remove_effect(this._rgbTint);
      this._rgbTint = null;
      this._rgbTintColor = null;
    }
    this._canvas.queue_repaint();
  }

  _setDrawColor(red, green, blue) {
    const color = this._drawSettings.color;
    color.red = red;
    color.green = green;
    color.blue = blue;
    color.alpha = 1.0;
  }

  _syncEnabled() {
    if (this._settings.get_boolean("enabled")) {
      this._start();
    } else {
      this._stop();
    }
  }

  _syncIndicator() {
    const show = this._settings.get_boolean("show-indicator");

    if (show && !this._indicator) {
      this._indicator = new Indicator(this.path, this._settings, () => {
        this.openPreferences();
      });
      Main.panel.addToStatusArea("hati", this._indicator);
    } else if (!show && this._indicator) {
      this._indicator.destroy();
      this._indicator = null;
    }
  }

  _onSettingsChanged(key) {
    if (key === "show-indicator") {
      this._syncIndicator();
      return;
    }

    if (key === "enabled") {
      this._syncEnabled();
      return;
    }

    if (!this._timeline) return;

    if (key === "ring-enabled") {
      this._syncRing();
      return;
    }

    if (key.startsWith("inertia-")) {
      this._physics.updateConstants();
      this._wake();
      return;
    }

    if (key.startsWith("spotlight-")) return;

    if (key.startsWith("magnifier-")) {
      if (key !== "magnifier-zoom") {
        this._syncMagnifierInput();
        this._magnifier.pollActivation(global.get_pointer()[2]);
        this._syncTracking();
      }
      return;
    }

    if (!this._canvas) return;
    if (key.startsWith("auto-hide")) {
      this._wake();
      return;
    }

    if (key === "glow" || key === "glow-radius" || key === "glow-spread") {
      this._glow.updateConstants();
    }
    if (key === "rgb-enabled") {
      this._rgbEnabled = this._settings.get_boolean("rgb-enabled");
    }
    if (key === "rgb-speed") {
      this._rgbSpeed = this._settings.get_double("rgb-speed");
    }

    this._refreshStyle();
    this._wake();
  }

  _refreshStyle() {
    if (!this._canvas) return;

    this._drawSettings = buildDrawSettings({
      settings: this._settings,
      interfaceSettings: this._interfaceSettings,
      glow: this._glow,
    });

    if (this._drawSettings.clickAnimations) {
      this._clickState ??= {
        active: false,
        button: null,
        progress: 0.0,
        closing: false,
      };
    } else {
      this._clickState = null;
    }

    if (!this._rgbEnabled) this._setRgbTint(false);
    else if (this._rgbTint) this._setDrawColor(255, 255, 255);

    const totalSize = calculateCanvasSize(this._drawSettings.size, this._glow);

    this._containerActor.set_size(totalSize, totalSize);
    this._canvas.set_size(totalSize, totalSize);
    this._canvas.queue_repaint();
  }

  _drawHighlight(area) {
    renderHighlight(area, {
      drawSettings: this._drawSettings,
      clickState: this._clickState,
      glow: this._glow,
      settings: this._settings,
    });
  }
}
