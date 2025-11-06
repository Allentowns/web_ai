#!/bin/bash

# 停止脚本

echo "正在停止 Web AI 服务..."

# 检查是否已安装 systemd 服务
if systemctl list-unit-files | grep -q "web-ai.service"; then
    echo "使用 systemd 停止服务..."
    sudo systemctl stop web-ai
    echo "服务已停止"
else
    echo "systemd 服务未安装，查找进程..."
    pkill -f "next start" || echo "未找到运行中的进程"
fi

