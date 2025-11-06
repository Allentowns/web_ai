#!/bin/bash

# Armbian 系统安装脚本
# 用于在 Armbian 设备上安装和配置 Next.js 爬虫项目

set -e  # 遇到错误立即退出

echo "=========================================="
echo "Next.js 爬虫项目 - Armbian 安装脚本"
echo "=========================================="
echo ""

# 检查是否以 root 权限运行
if [ "$EUID" -ne 0 ]; then 
    echo "错误: 请使用 sudo 运行此脚本"
    exit 1
fi

# 获取项目根目录（假设脚本在 armbian/ 目录下）
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

echo "项目目录: $PROJECT_DIR"
echo ""

# 检查 Node.js 是否安装
if ! command -v node &> /dev/null; then
    echo "Node.js 未安装，正在安装 Node.js 20..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
else
    NODE_VERSION=$(node --version)
    echo "检测到 Node.js: $NODE_VERSION"
    if [[ $(node -p "parseInt(process.versions.node.split('.')[0])") -lt 18 ]]; then
        echo "警告: Node.js 版本过低，建议升级到 18+"
    fi
fi

# 检查 npm 是否安装
if ! command -v npm &> /dev/null; then
    echo "npm 未安装，正在安装..."
    apt-get install -y npm
fi

echo ""
echo "Node.js 版本: $(node --version)"
echo "npm 版本: $(npm --version)"
echo ""

# 安装项目依赖
echo "正在安装项目依赖..."
cd "$PROJECT_DIR"
npm install

# 构建项目
echo ""
echo "正在构建 Next.js 应用..."
npm run build

# 创建必要的目录
echo ""
echo "创建必要的目录..."
mkdir -p /var/log/web-ai
mkdir -p /var/run/web-ai

# 复制 systemd 服务文件
echo ""
echo "配置 systemd 服务..."
SERVICE_FILE="$PROJECT_DIR/armbian/web-ai.service"
if [ -f "$SERVICE_FILE" ]; then
    # 替换服务文件中的路径占位符
    sed "s|{{PROJECT_DIR}}|$PROJECT_DIR|g" "$SERVICE_FILE" > /etc/systemd/system/web-ai.service
    systemctl daemon-reload
    echo "systemd 服务已配置"
else
    echo "警告: 未找到服务文件 $SERVICE_FILE"
fi

# 设置权限
echo ""
echo "设置文件权限..."
chown -R $SUDO_USER:$SUDO_USER "$PROJECT_DIR"
chmod +x "$PROJECT_DIR/armbian/start.sh"
chmod +x "$PROJECT_DIR/armbian/stop.sh"
chmod +x "$PROJECT_DIR/armbian/update.sh"

echo ""
echo "=========================================="
echo "安装完成！"
echo "=========================================="
echo ""
echo "下一步操作："
echo "1. 启动服务: sudo systemctl start web-ai"
echo "2. 设置开机自启: sudo systemctl enable web-ai"
echo "3. 查看状态: sudo systemctl status web-ai"
echo "4. 查看日志: sudo journalctl -u web-ai -f"
echo ""
echo "应用将在 http://localhost:3000 运行"
echo ""

