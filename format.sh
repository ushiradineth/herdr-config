set -euo pipefail
alejandra .
find . -type f \( -name '*.md' -o -name '*.json' -o -name '*.yaml' -o -name '*.yml' \) \
  ! -path './home/*' ! -path './factory/*' ! -path './.git/*' -print0 | xargs -0 prettier --write --ignore-unknown
