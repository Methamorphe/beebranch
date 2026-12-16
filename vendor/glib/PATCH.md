This directory contains GLib 0.18.5 from crates.io with the
[upstream fix](https://github.com/gtk-rs/gtk-rs-core/pull/1343) for
[GHSA-wrw7-89jp-8q8g](https://github.com/advisories/GHSA-wrw7-89jp-8q8g)
backported to `src/variant_iter.rs`. Tauri's Linux GTK 3 dependencies
require the GLib 0.18 series. Remove the override when those dependencies
can use a GLib release with the fix (0.20 or newer).
