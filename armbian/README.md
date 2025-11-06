# Armbian 系统部署指南

本目录包含在 Armbian 系统（基于 Debian 的 ARM Linux 发行版）上部署和运行该 Next.js 爬虫项目的所有必要文件。

## 系统要求

- Armbian 系统（基于 Debian 11/12）
- Node.js 18+ 和 npm
- 至少 2GB RAM
- 至少 5GB 可用磁盘空间

## 快速开始

### 1. 安装 Node.js（如果未安装）

```bash
# 使用 NodeSource 仓库安装 Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 验证安装
node --version
npm --version
```

### 2. 克隆或上传项目到 Armbian 设备

```bash
# 如果使用 git
git clone <your-repo-url>
cd web_ai

# 或者直接上传项目文件到设备
```

### 3. 运行安装脚本

```bash
cd armbian
chmod +x install.sh
sudo ./install.sh
```

安装脚本会：
- 安装项目依赖
- 构建 Next.js 应用
- 创建 systemd 服务
- 配置环境变量

### 4. 配置环境变量（可选）

编辑 `.env.local` 文件（如果存在）：

```bash
nano .env.local
```

### 5. 启动服务

```bash
# 使用 systemd 启动（推荐）
sudo systemctl start web-ai
sudo systemctl enable web-ai  # 开机自启

# 或使用启动脚本
./start.sh
```

### 6. 检查服务状态

```bash
sudo systemctl status web-ai
```

### 7. 查看日志

```bash
# 查看实时日志
sudo journalctl -u web-ai -f

# 查看最近 100 行日志
sudo journalctl -u web-ai -n 100
```

## 访问应用

默认情况下，应用运行在 `http://localhost:3000`

如果需要在局域网内访问，确保防火墙允许 3000 端口：

```bash
sudo ufw allow 3000/tcp
```

然后通过 `http://<your-device-ip>:3000` 访问。

## 管理命令

### 启动服务
```bash
sudo systemctl start web-ai
# 或
./start.sh
```

### 停止服务
```bash
sudo systemctl stop web-ai
# 或
./stop.sh
```

### 重启服务
```bash
sudo systemctl restart web-ai
```

### 查看状态
```bash
sudo systemctl status web-ai
```

### 更新应用
```bash
./update.sh
```

## 文件说明

- `install.sh` - 自动安装和配置脚本
- `start.sh` - 启动脚本
- `stop.sh` - 停止脚本
- `update.sh` - 更新脚本
- `web-ai.service` - systemd 服务配置文件
- `.env.example` - 环境变量示例文件

## 故障排除

### 服务无法启动

1. 检查 Node.js 版本：
   ```bash
   node --version  # 应该 >= 18.0.0
   ```

2. 检查端口是否被占用：
   ```bash
   sudo netstat -tlnp | grep 3000
   ```

3. 查看详细错误日志：
   ```bash
   sudo journalctl -u web-ai -n 50 --no-pager
   ```

### 内存不足

如果设备内存较小，可以限制 Node.js 内存使用：

编辑 `web-ai.service` 文件，在 ExecStart 中添加：
```
--max-old-space-size=1536
```

### 构建失败

确保有足够的磁盘空间：
```bash
df -h
```

清理 npm 缓存：
```bash
npm cache clean --force
```

## 性能优化

### 使用 PM2（可选）

如果需要更高级的进程管理，可以使用 PM2：

```bash
sudo npm install -g pm2
pm2 start npm --name "web-ai" -- start
pm2 save
pm2 startup
```

### 使用 Nginx 反向代理（可选）

如果需要通过标准端口（80/443）访问，可以配置 Nginx 反向代理。

## 安全建议

1. 定期更新系统和依赖：
   ```bash
   sudo apt update && sudo apt upgrade
   npm update
   ```

2. 配置防火墙规则
3. 使用 HTTPS（如果暴露到公网）
4. 定期备份重要数据

## 支持

如有问题，请查看项目主 README 或提交 Issue。

