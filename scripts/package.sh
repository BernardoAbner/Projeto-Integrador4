#!/usr/bin/env bash
# Empacota somente o último checkpoint Git, sem ambientes locais ou segredos.
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"
RAR_BIN="${RAR_BIN:-rar}"
if ! command -v "$RAR_BIN" >/dev/null; then
  printf 'Instale o programa rar ou informe RAR_BIN=/caminho/rar.\n' >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  printf 'Crie um checkpoint Git das alterações antes de empacotar.\n' >&2
  exit 1
fi
if ! git cat-file -e HEAD:evals/resultados.md 2>/dev/null; then
  printf 'Execute e versione o eval antes de empacotar.\n' >&2
  exit 1
fi
STAGING_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGING_DIR"' EXIT
mkdir -p "$STAGING_DIR/infra-rede-c2" "$PROJECT_DIR/dist"
git archive HEAD | tar -x -C "$STAGING_DIR/infra-rede-c2"
ARCHIVE_PATH="$PROJECT_DIR/dist/infra-rede-c2-$(git rev-parse --short HEAD).rar"
(cd "$STAGING_DIR" && "$RAR_BIN" a -idq "$ARCHIVE_PATH" infra-rede-c2)
"$RAR_BIN" t -idq "$ARCHIVE_PATH"
printf 'Entrega: %s\n' "$ARCHIVE_PATH"
