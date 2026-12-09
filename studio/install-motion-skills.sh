#!/usr/bin/env bash
# Install upstream skill folders as local project data, not executable installers.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
mkdir -p .agents/skills
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
manifest="$tmp/manifest.tsv"
count=0
install_pack() {
  local repo="$1"; shift
  local dir="$tmp/${repo//\//_}"
  git clone --quiet --depth 1 --filter=blob:none --sparse "https://github.com/$repo.git" "$dir"
  git -C "$dir" sparse-checkout set skills
  local rev
  rev="$(git -C "$dir" rev-parse HEAD)"
  printf '%s\t%s\n' "$repo" "$rev" >> "$manifest"
  local name
  for name in "$@"; do
    local src="$dir/skills/$name" dst="$root/.agents/skills/$name"
    if [[ ! -f "$src/SKILL.md" ]]; then
      echo "Missing upstream skill: $repo/$name" >&2; return 1
    fi
    if [[ -e "$dst" ]]; then
      if [[ ! -f "$dst/.watad-source" ]] || [[ "$(cat "$dst/.watad-source")" != "$repo" ]]; then
        echo "Refusing to overwrite existing skill: $name" >&2; return 1
      fi
      rm -rf "$dst"
    fi
    mkdir -p "$dst"
    # No symlinks or special files, no execution of upstream code.
    python3 - "$src" "$dst" <<'PY'
import pathlib, shutil, sys
src,dst=map(pathlib.Path,sys.argv[1:])
for p in src.rglob("*"):
    if p.is_symlink() or not p.is_file(): continue
    out=dst/p.relative_to(src)
    out.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(p,out)
PY
    for license in LICENSE LICENSE.md LICENSE.txt; do
      if [[ -f "$dir/$license" ]]; then cp "$dir/$license" "$dst/UPSTREAM-$license"; fi
    done
    printf '%s\n' "$repo" > "$dst/.watad-source"
    printf '%s\t%s\t%s\n' "$name" "$repo" "$rev" >> "$manifest"
    count=$((count+1))
    echo "INSTALLED: $name"
  done
}
install_pack greensock/gsap-skills gsap-core gsap-timeline gsap-plugins gsap-performance
install_pack heygen-com/hyperframes hyperframes
install_pack iart-ai/motion-design-skills animation-principles color-motion shot-composition motion-art-direction beat-sync-editing
cp "$manifest" "$root/.agents/skills/watad-upstream-manifest.tsv"
echo "WATAD SKILLS READY: $count upstream skills + project quality skill"
echo "These are agent guidance files only. No renderer, telemetry, paid API or upstream installer has been executed."
