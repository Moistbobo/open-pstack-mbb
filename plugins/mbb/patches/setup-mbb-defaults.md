## MBB defaults (mbb)

When the mbb plugin is installed, it ships `MBB-SETUP.md` at the root of the plugin. Find it with `ls <config-home>/plugins/cache/*/mbb/*/MBB-SETUP.md`, or at `../../../mbb/MBB-SETUP.md` from this skill in a source checkout. Take the highest version if several match. Its "Default sheet" block is the mbb replacement for the catalog's role defaults. If the file is missing or the block does not parse, use the catalog's role defaults and say so.

- **Seeding.** Wherever the steps below say "role defaults", "first-run defaults" or "seed", use the MBB sheet. That covers a missing sheet and any documented role row a loaded sheet lacks. Keep its row order and its descriptors as written, including efforts.
- **A sheet exists.** The loaded sheet wins. Never replace its rows from `MBB-SETUP.md`. Only when the operator asks to use `MBB-SETUP.md`, treat every row that differs as a role change the operator named, show the differences, and ask before writing.
- **Nothing else changes.** The MBB sheet carries no extra authority. Validation, writer-sandbox questions, probes, confirmation, the smoke panel, snapshots and readback all run as written. A first run is not a qualifying rerun, so it asks for confirmation. A descriptor whose CLI or login is missing on this device fails its probe and writes nothing; report it and offer a native replacement instead of dropping it.
