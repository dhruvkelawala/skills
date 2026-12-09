#!/usr/bin/env bash
# Read-only: lists build artifacts under a code root and package-manager caches under $HOME.
set -u
export GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0

if [ "$#" -gt 1 ]; then
    printf 'Expected at most one code-root argument\n' >&2
    exit 1
fi
if [ "${1:-}" = --help ]; then
    printf 'Usage: %s [code-root] (default: current repo)\n' "$0"
    exit 0
fi
root=${1:-$(git rev-parse --show-toplevel 2>/dev/null)}
[ -d "$root" ] || { printf 'Not a directory: %s\n' "$root" >&2; exit 1; }
artifacts=0
caches=0

row() {
    local kind=$1 name=$2 bucket=$3 clean=$4 worktree=$5 path=$6 size
    size=$(du -sk "$path" 2>/dev/null | awk 'NR == 1 {print $1}')
    printf '%s\t%s\t%s\t%s\t%s\t%q\t%q\n' "$kind" "$name" "${size:-UNKNOWN}" "$bucket" "$clean" "$worktree" "$path"
}

has_cleanup_keep() {
    local dir=${1%/}
    [ -n "$dir" ] || dir=/
    while :; do
        [ -f "${dir%/}/.cleanup-keep" ] && return 0
        [ "$dir" = / ] && return 1
        dir=${dir%/*}
        [ -n "$dir" ] || dir=/
    done
}

artifact_row() {
    local path=$1 worktree bucket
    worktree=$(git -C "${path%/*}" rev-parse --show-toplevel 2>/dev/null) || worktree=-
    if has_cleanup_keep "$path"; then
        bucket=HOLD-CLEANUP-KEEP
    elif [ "$worktree" = - ]; then
        bucket=HOLD-OUTSIDE-GIT
    elif [ -n "$(find "$path" -name .git -print -quit 2>/dev/null)" ]; then
        bucket=HOLD-GIT-CHECKOUT
    elif git -C "$worktree" check-ignore -q -- "$path"; then
        bucket=CANDIDATE-CHECK-USAGE
    else
        bucket=HOLD-NOT-IGNORED
    fi
    row artifact "${path##*/}" "$bucket" delete "$worktree" "$path"
    artifacts=$((artifacts + 1))
}

printf 'KIND\tNAME\tSIZE_KIB\tBUCKET\tCLEAN\tWORKTREE\tPATH\n'
while IFS= read -r -d '' path; do
    artifact_row "$path"
done < <(find "$(cd "$root" && pwd -P)" -name .git -prune -o -type d \
    \( -name node_modules -o -name target -o -name .next -o -name .turbo \) -prune -print0)

derived="$HOME/Library/Developer/Xcode/DerivedData"
if [ -d "$derived" ]; then
    derived_bucket=CANDIDATE
    if has_cleanup_keep "$derived"; then derived_bucket=HOLD-CLEANUP-KEEP; fi
    row artifact DerivedData "$derived_bucket" delete - "$derived"
    artifacts=$((artifacts + 1))
fi

# ponytail: default locations only, so a cache moved by an environment variable such as GOMODCACHE
# is missed. Read those variables when a moved cache matters.
while IFS='|' read -r name clean path; do
    [ -d "$HOME/$path" ] || continue
    row cache "$name" CANDIDATE "$clean" - "$HOME/$path"
    caches=$((caches + 1))
done <<'EOF'
npm|npm cache clean --force|.npm/_cacache
pnpm|pnpm store prune|Library/pnpm/store
pnpm|pnpm store prune|.local/share/pnpm/store
yarn|delete|Library/Caches/Yarn
yarn|delete|.cache/yarn
yarn|delete|.yarn/berry/cache
bun|delete|.bun/install/cache
go-build|go clean -cache|Library/Caches/go-build
go-build|go clean -cache|.cache/go-build
go-mod|go clean -modcache|go/pkg/mod
pip|pip3 cache purge|Library/Caches/pip
pip|pip3 cache purge|.cache/pip
uv|uv cache clean|.cache/uv
homebrew|brew cleanup --prune=all|Library/Caches/Homebrew
homebrew|brew cleanup --prune=all|.cache/Homebrew
cocoapods|pod cache clean --all|Library/Caches/CocoaPods
cargo|delete|.cargo/registry
gradle|delete|.gradle/caches
EOF

printf 'SUMMARY artifacts=%s caches=%s (read-only; nothing removed)\n' "$artifacts" "$caches" >&2
