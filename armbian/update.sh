#!/bin/bash

# 更新脚本
# 用于更新项目代码和依赖

set -e

echo "=========================================="
echo "更新 Web AI 项目"
echo "=========================================="
echo ""

# 获取项目根目录
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

# 停止服务
echo "停止服务..."
if systemctl is-active --quiet web-ai; then
    sudo systemctl stop web-ai
    echo "服务已停止"
fi

# 如果使用 git，拉取最新代码
if [ -d ".git" ]; then
    echo ""
    echo "拉取最新代码..."
    git pull
fi

# 更新依赖
echo ""
echo "更新依赖..."
npm install

# 重新构建
echo ""
echo "重新构建项目..."
npm run build

# 启动服务
echo ""
echo "启动服务..."
sudo systemctl start web-ai

echo ""
echo "=========================================="
echo "更新完成！"
echo "=========================================="
echo ""
echo "查看服务状态: sudo systemctl status web-ai"
echo "查看日志: sudo journalctl -u web-ai -f"
echo ""

