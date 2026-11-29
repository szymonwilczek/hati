// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Szymon Wilczek

import Adw from "gi://Adw";
import Gtk from "gi://Gtk";
import Gio from "gi://Gio";
import Gdk from "gi://Gdk";

const MODES = [
  ["hold", "Hold a Modifier"],
  ["toggle", "Toggle with a Shortcut"],
  ["always", "Always On"],
];

const HOLD_KEYS = [
  ["Shift_L", "Left Shift"],
  ["Shift_R", "Right Shift"],
  ["Control_L", "Left Control"],
  ["Control_R", "Right Control"],
  ["Alt_L", "Left Alt"],
  ["Alt_R", "Right Alt"],
  ["Super_L", "Left Super"],
  ["Super_R", "Right Super"],
];

const TOGGLE_SHORTCUT = "spotlight-toggle-shortcut";

function buildChoiceRow(settings, key, title, choices) {
  const row = new Adw.ComboRow({
    title,
    model: Gtk.StringList.new(choices.map(([, label]) => label)),
  });
  row.connect("notify::selected", () => {
    const choice = choices[row.selected];
    if (choice) settings.set_string(key, choice[0]);
  });
  return row;
}

function editShortcut(row, settings) {
  const instructions = "Press a key combination with Ctrl, Alt or Super.";
  const dialog = new Adw.AlertDialog({
    heading: "Set Spotlight Shortcut",
    body: instructions,
    close_response: "cancel",
  });
  dialog.add_response("cancel", "Cancel");
  dialog.add_response("reset", "Restore Default");
  dialog.connect("response::reset", () => settings.reset(TOGGLE_SHORTCUT));

  const controller = new Gtk.EventControllerKey({
    propagation_phase: Gtk.PropagationPhase.CAPTURE,
  });
  controller.connect("key-pressed", (controller, keyval, _keycode, state) => {
    if (controller.get_current_event().is_modifier()) return Gdk.EVENT_STOP;

    const modifiers = state & Gtk.accelerator_get_default_mod_mask();
    if (keyval === Gdk.KEY_Escape && !modifiers) return Gdk.EVENT_PROPAGATE;

    const key = Gdk.keyval_to_lower(keyval);
    const requiredModifiers =
      Gdk.ModifierType.CONTROL_MASK |
      Gdk.ModifierType.ALT_MASK |
      Gdk.ModifierType.SUPER_MASK;
    if (!(modifiers & requiredModifiers) || !Gtk.accelerator_valid(key, modifiers)) {
      dialog.body = "Choose a valid shortcut using Ctrl, Alt or Super.";
      return Gdk.EVENT_STOP;
    }

    settings.set_strv(TOGGLE_SHORTCUT, [Gtk.accelerator_name(key, modifiers)]);
    dialog.close();
    return Gdk.EVENT_STOP;
  });
  dialog.add_controller(controller);
  dialog.present(row);
}


export function buildSpotlightGroup(settings) {
  const group = new Adw.PreferencesGroup({
    title: "Spotlight",
  });

  const enabledRow = new Adw.SwitchRow({
    title: "Enable Spotlight",
    subtitle: "Darken screen and show hole around cursor",
  });
  settings.bind(
    "spotlight-enabled",
    enabledRow,
    "active",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(enabledRow);

  const modeRow = buildChoiceRow(
    settings,
    "spotlight-mode",
    "Activation Mode",
    MODES,
  );
  const holdKeyRow = buildChoiceRow(
    settings,
    "spotlight-key",
    "Key to Hold",
    HOLD_KEYS,
  );
  const shortcutRow = new Adw.ActionRow({ title: "Toggle Shortcut" });
  const shortcutLabel = new Gtk.ShortcutLabel({ disabled_text: "Not Set" });
  const shortcutButton = new Gtk.Button({
    child: shortcutLabel,
    valign: Gtk.Align.CENTER,
    tooltip_text: "Edit Spotlight Shortcut",
  });
  shortcutButton.update_property(
    [Gtk.AccessibleProperty.LABEL],
    ["Edit Spotlight Shortcut"],
  );
  shortcutButton.connect("clicked", () => editShortcut(shortcutRow, settings));
  shortcutRow.add_suffix(shortcutButton);
  shortcutRow.activatable_widget = shortcutButton;
  group.add(modeRow);
  group.add(holdKeyRow);
  group.add(shortcutRow);

  const syncActivationRows = () => {
    const enabled = settings.get_boolean("spotlight-enabled");
    const mode = settings.get_string("spotlight-mode");
    const key = settings.get_string("spotlight-key");
    modeRow.selected = MODES.findIndex(([value]) => value === mode);
    holdKeyRow.selected = HOLD_KEYS.findIndex(([value]) => value === key);
    shortcutLabel.accelerator = settings.get_strv(TOGGLE_SHORTCUT).find(
      (accelerator) => Gtk.accelerator_parse(accelerator)[0],
    ) ?? "";
    modeRow.sensitive = enabled;
    holdKeyRow.visible = mode === "hold";
    holdKeyRow.sensitive = enabled;
    shortcutRow.visible = mode === "toggle";
    shortcutRow.sensitive = enabled;
  };
  let activationChangedId;
  group.connect("realize", () => {
    activationChangedId = settings.connect("changed", (_settings, key) => {
      if (
        key === "spotlight-enabled" ||
        key === "spotlight-mode" ||
        key === "spotlight-key" ||
        key === TOGGLE_SHORTCUT
      ) {
        syncActivationRows();
      }
    });
    syncActivationRows();
  });
  group.connect("unrealize", () => settings.disconnect(activationChangedId));
  syncActivationRows();

  const opacityRow = new Adw.SpinRow({
    title: "Overlay Opacity",
    subtitle: "Darkness of the background",
    digits: 2,
    adjustment: new Gtk.Adjustment({
      lower: 0.1,
      upper: 1.0,
      step_increment: 0.05,
      page_increment: 0.1,
      value: settings.get_double("spotlight-opacity"),
    }),
  });
  settings.bind(
    "spotlight-opacity",
    opacityRow,
    "value",
    Gio.SettingsBindFlags.DEFAULT,
  );
  settings.bind(
    "spotlight-enabled",
    opacityRow,
    "sensitive",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(opacityRow);

  const sizeRow = new Adw.SpinRow({
    title: "Spotlight Size",
    subtitle: "Diameter of the light circle",
    digits: 0,
    adjustment: new Gtk.Adjustment({
      lower: 50,
      upper: 500,
      step_increment: 10,
      page_increment: 50,
      value: settings.get_int("spotlight-size"),
    }),
  });
  settings.bind(
    "spotlight-size",
    sizeRow,
    "value",
    Gio.SettingsBindFlags.DEFAULT,
  );
  settings.bind(
    "spotlight-enabled",
    sizeRow,
    "sensitive",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(sizeRow);

  return group;
}
