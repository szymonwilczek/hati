// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Szymon Wilczek

import Adw from "gi://Adw";
import Gtk from "gi://Gtk";
import Gio from "gi://Gio";

export function buildCoreGroup(settings) {
  const group = new Adw.PreferencesGroup({
    title: "Core",
  });

  const enableRow = new Adw.SwitchRow({
    title: "Enable Hati",
    subtitle: "Enable the cursor ring, Spotlight and magnifier",
  });
  settings.bind("enabled", enableRow, "active", Gio.SettingsBindFlags.DEFAULT);
  group.add(enableRow);

  const ringRow = new Adw.SwitchRow({
    title: "Show Cursor Ring",
    subtitle: "Show the ring, its borders, glow and click effects",
  });
  settings.bind("ring-enabled", ringRow, "active", Gio.SettingsBindFlags.DEFAULT);
  group.add(ringRow);

  const indicatorRow = new Adw.SwitchRow({
    title: "Show Panel Icon",
    subtitle: "Show the Hati icon in the top bar",
  });
  settings.bind(
    "show-indicator",
    indicatorRow,
    "active",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(indicatorRow);

  const shapeModel = new Gtk.StringList();
  shapeModel.append("Circle");
  shapeModel.append("Squircle");
  shapeModel.append("Square");

  const shapeRow = new Adw.ComboRow({
    title: "Shape",
    subtitle: "Shape of the ring and Spotlight opening",
    model: shapeModel,
  });

  const currentShape = settings.get_string("shape");
  const shapeMap = { circle: 0, squircle: 1, square: 2 };
  shapeRow.set_selected(shapeMap[currentShape] ?? 0);

  shapeRow.connect("notify::selected", () => {
    const shapes = ["circle", "squircle", "square"];
    const radii = [50, 25, 0];
    const idx = shapeRow.get_selected();
    settings.set_string("shape", shapes[idx]);
    settings.set_int("corner-radius", radii[idx]);
  });
  group.add(shapeRow);

  const sizeRow = new Adw.SpinRow({
    title: "Size",
    subtitle: "Highlight diameter",
    adjustment: new Gtk.Adjustment({
      lower: 40,
      upper: 200,
      step_increment: 1,
      page_increment: 10,
      value: settings.get_int("size"),
    }),
  });
  settings.bind("size", sizeRow, "value", Gio.SettingsBindFlags.DEFAULT);
  group.add(sizeRow);

  const cornerRadiusRow = new Adw.SpinRow({
    title: "Corner Radius (%)",
    subtitle: "0 = Square, 50 = Circle",
    adjustment: new Gtk.Adjustment({
      lower: 0,
      upper: 50,
      step_increment: 1,
      page_increment: 5,
      value: settings.get_int("corner-radius"),
    }),
  });
  settings.bind(
    "corner-radius",
    cornerRadiusRow,
    "value",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(cornerRadiusRow);

  const rotationRow = new Adw.SpinRow({
    title: "Rotation",
    subtitle: "Angle in degrees",
    adjustment: new Gtk.Adjustment({
      lower: 0,
      upper: 360,
      step_increment: 5,
      page_increment: 15,
      value: settings.get_int("rotation"),
    }),
  });
  settings.bind(
    "rotation",
    rotationRow,
    "value",
    Gio.SettingsBindFlags.DEFAULT,
  );
  group.add(rotationRow);

  return group;
}
