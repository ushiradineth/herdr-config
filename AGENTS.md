# Herdr configuration

- Run `nix flake check` for all repository checks; `nix fmt` formats maintained files.
- Check each changed mod from `home/` with `herdr-app check mods/<mod>`.
- `home/` holds Herdr settings, layouts, mods and icons. `factory/` holds the command, configuration
  and prompts. `default.nix` exports the Home Manager module; `flake.nix` owns checks and
  formatting.
- Once linked by Home Manager, this folder is live: Herdr writes here and reloads edits immediately.
  Preserve compatibility with existing factory state and mods reached through the configuration
  links.
- This repository is public. Personal values belong in ignored `factory/config.local.json`. Add root
  ignore allow rules for new root files or new entries directly in `factory/`. `home/.gitignore`
  controls `home/`; files in our mods and layouts follow its existing rules.
- Leave formatting and spelling in `home/` and `factory/` alone. Keep licenses and icon attribution.
- Use conventional commits. Do not add AI attribution to code, documentation or commit messages.
