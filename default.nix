{
  config,
  lib,
  ...
}: let
  cfg = config.programs.herdr-config;
  link = path: {
    source = config.lib.file.mkOutOfStoreSymlink "${cfg.checkout}/${path}";
    force = true;
  };
in {
  options.programs.herdr-config = {
    enable = lib.mkEnableOption "the Herdr configuration checkout";
    checkout = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/herdr-config";
      description = "Absolute path to the writable Herdr configuration checkout.";
    };
  };

  # Herdr writes here and reloads edits; link the whole writable checkout directories.
  config = lib.mkIf cfg.enable {
    xdg.configFile."herdr-app" = link "home";
    xdg.configFile."factory" = link "factory";
    home.file.".local/bin/factory" = link "factory/factory.mjs";
  };
}
