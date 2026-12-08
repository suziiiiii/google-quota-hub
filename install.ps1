$ErrorActionPreference = "Stop"

Write-Host "=== Google 额度中心 (google-quota-hub) Windows 一键安装 ===" -ForegroundColor Cyan

# 1. 检查 Node.js 版本 (>= 20)
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Node.js，请先安装 Node.js 20 LTS 或更高版本: https://nodejs.org/"
    exit 1
}

$nodeVerRaw = (node -v).Trim().TrimStart("v")
$nodeMajor = [int]($nodeVerRaw.Split(".")[0])
if ($nodeMajor -lt 20) {
    Write-Error "当前 Node.js 版本为 v$nodeVerRaw，需要 >= 20.0.0。"
    exit 1
}

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repoRoot

# 2. 安装依赖并构建
Write-Host "[1/4] 正在安装构建依赖..." -ForegroundColor Yellow
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/4] 正在构建服务端与单文件 UI..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. 复制插件文件到 Antigravity 插件目录
$targetDir = Join-Path $HOME ".gemini\config\plugins\google-quota-hub"
Write-Host "[3/4] 正在部署插件到 $targetDir ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null

Copy-Item -Force (Join-Path $repoRoot "plugin.json") $targetDir
Copy-Item -Force (Join-Path $repoRoot "mcp_config.json") $targetDir
Copy-Item -Force (Join-Path $repoRoot "package.json") $targetDir
if (Test-Path (Join-Path $repoRoot "package-lock.json")) {
    Copy-Item -Force (Join-Path $repoRoot "package-lock.json") $targetDir
}
Copy-Item -Recurse -Force (Join-Path $repoRoot "assets") $targetDir
Copy-Item -Recurse -Force (Join-Path $repoRoot "skills") $targetDir
Copy-Item -Recurse -Force (Join-Path $repoRoot "dist") $targetDir

# 4. 在目标目录安装生产依赖
Write-Host "[4/4] 正在安装运行时生产依赖..." -ForegroundColor Yellow
Set-Location $targetDir
npm ci --omit=dev
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "✅ Antigravity 插件已安装完成！" -ForegroundColor Green
Write-Host "下一步：" -ForegroundColor Cyan
Write-Host "  1. 重启或刷新 Google Antigravity，打开「Google 额度中心」面板。"
Write-Host "  2. 点击右上角「设置」→「3. Google Chrome 自动同步扩展配对」复制 32 位 Token。"
Write-Host "  3. 打开 Chrome 的 chrome://extensions → 开启「开发者模式」→ 点击「加载已解压的扩展程序」"
Write-Host "     选择目录: $(Join-Path $repoRoot 'chrome-extension')"
Write-Host "  4. 点击 Chrome 扩展图标粘贴 Token 并保存即可自动同步！"
