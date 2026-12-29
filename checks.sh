set -euo pipefail
alejandra --check .
deadnix --fail .
statix check .
find . -type f \( -name '*.md' -o -name '*.json' -o -name '*.yaml' -o -name '*.yml' \) \
  ! -path './home/*' ! -path './factory/*' -print0 | xargs -0 prettier --check --ignore-unknown
typos .
while IFS= read -r -d '' file; do
  node --input-type=module --check < "$file"
done < <(find . -type f \( -name '*.mjs' -o -path './home/mods/*/main.js' \) -print0)
while IFS= read -r -d '' file; do
  node -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))' "$file"
done < <(find . -type f -name '*.json' -print0)
