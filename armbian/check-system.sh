#!/bin/bash

# 系统检查脚本
# 用于检查 Armbian 系统是否满足运行要求

echo "=========================================="
echo "系统环境检查"
echo "=========================================="
echo ""

# 检查操作系统
echo "操作系统信息:"
if [ -f /etc/os-release ]; then
    . /etc/os-release
    echo "  - 发行版: $PRETTY_NAME"
    echo "  - 版本: $VERSION_ID"
else
    echo "  无法确定操作系统版本"
fi
echo ""

# 检查架构
ARCH=$(uname -m)
echo "系统架构: $ARCH"
echo ""

# 检查 Node.js
echo "Node.js 检查:"
if command -v node &> /dev/null; then
    NODE_VERSION=$(node --version)
    NODE_MAJOR=$(node -p "parseInt(process.versions.node.split('.')[0])")
    echo "  ✓ Node.js 已安装: $NODE_VERSION"
    if [ $NODE_MAJOR -ge 18 ]; then
        echo "  ✓ 版本符合要求 (>= 18)"
    else
        echo "  ✗ 版本过低，建议升级到 18+"
    fi
else
    echo "  ✗ Node.js 未安装"
fi
echo ""

# 检查 npm
echo "npm 检查:"
if command -v npm &> /dev/null; then
    NPM_VERSION=$(npm --version)
    echo "  ✓ npm 已安装: $NPM_VERSION"
else
    echo "  ✗ npm 未安装"
fi
echo ""

# 检查内存
echo "内存检查:"
TOTAL_MEM=$(free -m | awk 'NR==2{printf "%.0f", $2}')
echo "  总内存: ${TOTAL_MEM}MB"
if [ $TOTAL_MEM -ge 2048 ]; then
    echo "  ✓ 内存充足 (>= 2GB)"
else
    echo "  ⚠ 内存可能不足，建议至少 2GB"
fi
echo ""

# 检查磁盘空间
echo "磁盘空间检查:"
AVAILABLE=$(df -h "$(pwd)" | awk 'NR==2 {print $4}')
echo "  可用空间: $AVAILABLE"
echo ""

# 检查端口 3000 是否被占用
echo "端口检查:"
if netstat -tuln 2>/dev/null | grep -q ":3000 "; then
    echo "  ⚠ 端口 3000 已被占用"
    netstat -tuln 2>/dev/null | grep ":3000 "
else
    echo "  ✓ 端口 3000 可用"
fi
echo ""

# 检查 systemd（如果使用）
if systemctl --version &> /dev/null; then
    echo "systemd 检查:"
    echo "  ✓ systemd 可用"
    if systemctl list-unit-files | grep -q "web-ai.service"; then
        echo "  ✓ web-ai 服务已配置"
        if systemctl is-active --quiet web-ai; then
            echo "  ✓ 服务正在运行"
        else
            echo "  - 服务未运行"
        fi
    else
        echo "  - web-ai 服务未配置"
    fi
else
    echo "systemd 检查:"
    echo "  - systemd 不可用"
fi
echo ""

echo "=========================================="
echo "检查完成"
echo "=========================================="

