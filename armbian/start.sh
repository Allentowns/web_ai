#!/bin/bash

# 启动脚本

echo "正在启动 Web AI 服务..."

# 检查是否已安装 systemd 服务
if systemctl list-unit-files | grep -q "web-ai.service"; then
    echo "使用 systemd 启动服务..."
    sudo systemctl start web-ai
    sudo systemctl status web-ai
else
    echo "systemd 服务未安装，使用 npm 直接启动..."
    cd "$(dirname "$0")/.."
    npm start
fi

