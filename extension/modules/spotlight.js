// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Szymon Wilczek

import Clutter from "gi://Clutter";
import Meta from "gi://Meta";
import Shell from "gi://Shell";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { getShapeValue } from "../utils.js";
import { SpotlightEffect } from "../shaders/spotlight-effect.js";

const KEY_MASKS = {
  Shift_L: Clutter.ModifierType.SHIFT_MASK,
  Shift_R: Clutter.ModifierType.SHIFT_MASK,
  Control_L: Clutter.ModifierType.CONTROL_MASK,
  Control_R: Clutter.ModifierType.CONTROL_MASK,
  Alt_L: Clutter.ModifierType.MOD1_MASK,
  Alt_R: Clutter.ModifierType.MOD1_MASK,
  Super_L: Clutter.ModifierType.MOD4_MASK | Clutter.ModifierType.SUPER_MASK,
  Super_R: Clutter.ModifierType.MOD4_MASK | Clutter.ModifierType.SUPER_MASK,
};

const TOGGLE_SHORTCUT = "spotlight-toggle-shortcut";
const ACTIVATION_KEYS = [
  "spotlight-enabled",
  "spotlight-mode",
  "spotlight-key",
  TOGGLE_SHORTCUT,
];
const STYLE_KEYS = [
  "spotlight-opacity",
  "spotlight-size",
  "shape",
  "rotation",
  "corner-radius",
];

export class Spotlight {
  constructor(settings, onActivationChanged) {
    this._settings = settings;
    this._onActivationChanged = onActivationChanged;
    this._active = false;
    this._toggled = false;
    this._shortcutRegistered = false;
    this._actor = null;
    this._effect = null;
    this._readStyle();
    this._readActivation();

    this._settingsChangedId = settings.connect("changed", (_settings, key) => {
      if (ACTIVATION_KEYS.includes(key)) {
        this._readActivation();
        onActivationChanged();
      } else if (STYLE_KEYS.includes(key)) {
        this._readStyle();
        this._syncUniforms();
      }
    });
    this._sessionChangedId = Main.sessionMode.connect("updated", () => {
      this._syncActivation();
      onActivationChanged();
    });
  }

  get actor() {
    return this._actor;
  }

  isActive() {
    return this._active;
  }

  getActivationMask() {
    return this._enabled && this._mode === "hold" && !Main.sessionMode.isLocked
      ? this._holdMask
      : 0;
  }

  pollActivation(mask) {
    const holdMask = this.getActivationMask();
    if (holdMask) this._setActive((mask & holdMask) !== 0);
  }

  update(x, y) {
    if (!this._active || (x === this._x && y === this._y)) return;

    this._x = x;
    this._y = y;
    this._effect.updatePosition(x, y);
  }

  _readActivation() {
    const mode = this._settings.get_string("spotlight-mode");
    const hasShortcut = this._settings.get_strv(TOGGLE_SHORTCUT).some(
      (accelerator) => accelerator && accelerator !== "disabled",
    );
    this._enabled = this._settings.get_boolean("spotlight-enabled");
    if (mode !== this._mode || !this._enabled || !hasShortcut) {
      this._toggled = false;
    }
    this._mode = mode;
    this._holdMask = KEY_MASKS[this._settings.get_string("spotlight-key")];

    this._syncKeybinding(this._enabled && mode === "toggle" && hasShortcut);
    this._syncActivation();
  }

  _syncKeybinding(shouldRegister) {
    if (shouldRegister === this._shortcutRegistered) return;

    if (!shouldRegister) {
      Main.wm.removeKeybinding(TOGGLE_SHORTCUT);
      this._shortcutRegistered = false;
      return;
    }

    const action = Main.wm.addKeybinding(
      TOGGLE_SHORTCUT,
      this._settings,
      Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
      Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
      () => {
        this._toggled = !this._toggled;
        this._syncActivation();
        this._onActivationChanged();
      },
    );
    this._shortcutRegistered = action !== Meta.KeyBindingAction.NONE;
    if (!this._shortcutRegistered) {
      console.warn("[Hati] Could not register the Spotlight shortcut");
    }
  }

  _syncActivation() {
    if (!this._enabled || Main.sessionMode.isLocked) {
      this._removeOverlay();
    } else if (this._mode === "hold") {
      this.pollActivation(global.get_pointer()[2]);
    } else {
      this._setActive(this._mode === "always" || this._toggled);
    }
  }

  _readStyle() {
    this._opacity = this._settings.get_double("spotlight-opacity");
    this._size = this._settings.get_int("spotlight-size");
    this._shape = getShapeValue(this._settings.get_string("shape"));
    this._rotation = this._settings.get_int("rotation");
    const cornerRadius = this._settings.get_int("corner-radius");
    this._radius = (cornerRadius / 50.0) * (this._size / 2.0);
  }

  _syncUniforms() {
    if (!this._effect) return;

    const { width, height } = global.stage;
    this._actor.set_size(width, height);
    this._effect.updateUniforms({
      size: this._size,
      opacity: this._opacity,
      shape: this._shape,
      radius: this._radius,
      rotation: this._rotation,
      width,
      height,
    });
  }

  _setActive(active) {
    if (active === this._active) return;
    this._active = active;

    if (active) {
      if (!this._actor) this._createOverlay();
      this._actor.remove_all_transitions();
      [this._x, this._y] = global.get_pointer();
      this._effect.updatePosition(this._x, this._y);
      this._actor.ease({
        opacity: 255,
        duration: 250,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
      });
    } else {
      this._actor.remove_all_transitions();
      this._actor.ease({
        opacity: 0,
        duration: 250,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onComplete: () => this._removeOverlay(),
      });
    }
  }

  _createOverlay() {
    this._actor = new St.Widget({
      style_class: "hati-spotlight-overlay",
      reactive: false,
      can_focus: false,
      x: 0,
      y: 0,
      opacity: 0,
    });

    if (Shell.util_set_hidden_from_pick) {
      Shell.util_set_hidden_from_pick(this._actor, true);
    }

    this._effect = new SpotlightEffect();
    this._actor.add_effect(this._effect);
    this._syncUniforms();
    this._monitorsChangedId = Main.layoutManager.connect(
      "monitors-changed",
      () => this._syncUniforms(),
    );

    global.stage.add_child(this._actor);
    global.stage.set_child_above_sibling(this._actor, null);
    global.compositor.disable_unredirect();
    this._actor.connect("destroy", () => global.compositor.enable_unredirect());
  }

  _removeOverlay() {
    this._active = false;
    if (!this._actor) return;

    Main.layoutManager.disconnect(this._monitorsChangedId);
    this._monitorsChangedId = null;
    this._actor.destroy();
    this._actor = null;
    this._effect = null;
  }

  destroy() {
    this._syncKeybinding(false);
    this._settings.disconnect(this._settingsChangedId);
    Main.sessionMode.disconnect(this._sessionChangedId);
    this._removeOverlay();
    this._settings = null;
    this._onActivationChanged = null;
  }
}
