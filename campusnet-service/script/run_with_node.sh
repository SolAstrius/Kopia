#!/bin/sh
set -eu

# Set KOPIA_NODE to use a specific Node.js binary instead of the one on PATH.
runtime_node="${KOPIA_NODE:-$(command -v node)}"

exec "$runtime_node" "$@"
