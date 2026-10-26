#!/bin/bash
set -e

cd "$(dirname "$0")/.."
# Optional machine-local runtime; other checkouts use Node.js from PATH.
export PATH="$PWD/.local/node/bin:$PATH"

if ! command -v node >/dev/null 2>&1 || ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 12) ? 0 : 1)' 2>/dev/null; then
  echo '需要 Node.js 22.12 或更高版本，推荐 Node.js 24。安装后重新打开 VS Code。'
  exit 1
fi

echo "使用 Node.js $(node --version)"
if [ ! -f node_modules/vite/bin/vite.js ]; then
  echo '首次启动前，请先在项目终端运行 npm ci。'
  exit 1
fi

address='http://127.0.0.1:5173/'
page=$(curl --silent --max-time 2 "$address" 2>/dev/null || true)
case "$page" in
  *'<title>Kotoba Loop · 日语对话练习</title>'*)
    echo "应用已经运行，请打开 $address"
    if [ "$(uname)" = Darwin ]; then open "$address"; fi
    exit 0
    ;;
esac

echo "启动后请保留这个终端；按 Control+C 停止。"
exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --open
