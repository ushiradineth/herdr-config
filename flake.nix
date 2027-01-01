{
  description = "Writable Herdr configuration and factory command";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = {nixpkgs, ...}: let
    systems = ["aarch64-darwin" "x86_64-linux"];
    forSystems = nixpkgs.lib.genAttrs systems;
    tools = pkgs:
      with pkgs; [alejandra deadnix statix prettier typos nodejs];
  in {
    homeManagerModules.default = import ./default.nix;
    formatter = forSystems (system: let
      pkgs = nixpkgs.legacyPackages.${system};
    in
      pkgs.writeShellApplication {
        name = "herdr-format";
        runtimeInputs = with pkgs; [alejandra prettier];
        text = builtins.readFile ./format.sh;
      });
    checks = forSystems (system: let
      pkgs = nixpkgs.legacyPackages.${system};
    in {
      repository =
        pkgs.runCommand "herdr-config-checks" {
          nativeBuildInputs = tools pkgs ++ [pkgs.git];
        } ''
          cp -R ${./.} source
          chmod -R u+w source
          cd source
          bash ./checks.sh
          touch "$out"
        '';
    });
  };
}
