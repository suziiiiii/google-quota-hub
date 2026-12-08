#!/usr/bin/env bash
set -euo pipefail

echo "=== Google 额度中心 (google-quota-hub) macOS / Linux 一键安装 ==="

if ! command -v node >/dev/null 2>&1; then
  echo "错误: 未检测到 Node.js，请先安装 Node.js >= 20.0.0" >&2
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "错误: 当前 Node.js 主版本为 $NODE_MAJOR，需要 >= 20" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

echo "[1/4] 正在安装构建依赖..."
npm install

echo "[2/4] 正在构建服务端与单文件 UI..."
npm run build

TARGET_DIR="$HOME/.gemini/config/plugins/google-quota-hub"
echo "[3/4] 正在部署插件到 $TARGET_DIR ..."
mkdir -p "$TARGET_DIR"

cp -f "$REPO_ROOT/plugin.json" "$REPO_ROOT/mcp_config.json" "$REPO_ROOT/package.json" "$TARGET_DIR/"
if [ -f "$REPO_ROOT/package-lock.json" ]; then
  cp -f "$REPO_ROOT/package-lock.json" "$TARGET_DIR/"
fi
cp -Rf "$REPO_ROOT/assets" "$REPO_ROOT/skills" "$REPO_ROOT/dist" "$TARGET_DIR/"

echo "[4/4] 正在安装运行时生产依赖..."
cd "$TARGET_DIR"
npm ci --omit=dev

echo ""
echo "✅ Antigravity 插件已安装完成！"
echo "下一步："
echo "  1. 重启或刷新 Google Antigravity，打开「Google 额度中心」面板。"
echo "  2. 点击右上角「设置」→「3. Google Chrome 自动同步扩展配对」复制 32 位 Token。"
echo "  3. 打开 Chrome 的 chrome://extensions → 开启「开发者模式」→ 点击「加载已解压的扩展程序」"
echo "     选择目录: $REPO_ROOT/chrome-extension"
echo "  4. 点击 Chrome 扩展图标粘贴 Token 并保存即可自动同步！"
