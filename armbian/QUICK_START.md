# 快速部署指南

## 一键安装（推荐）

```bash
cd armbian
sudo chmod +x *.sh
sudo ./install.sh
sudo systemctl start web-ai
sudo systemctl enable web-ai
```

## 手动安装步骤

### 1. 安装 Node.js（如果未安装）

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
```

### 2. 安装项目依赖

```bash
cd /path/to/web_ai
npm install
npm run build
```

### 3. 配置 systemd 服务

```bash
cd armbian
# 编辑 web-ai.service，将 {{PROJECT_DIR}} 替换为实际项目路径
sudo nano web-ai.service
sudo cp web-ai.service /etc/systemd/system/
sudo systemctl daemon-reload
```

### 4. 启动服务

```bash
sudo systemctl start web-ai
sudo systemctl enable web-ai
```

## 常用命令

```bash
# 启动
sudo systemctl start web-ai

# 停止
sudo systemctl stop web-ai

# 重启
sudo systemctl restart web-ai

# 查看状态
sudo systemctl status web-ai

# 查看日志
sudo journalctl -u web-ai -f

# 更新项目
cd armbian && ./update.sh
```

## 检查系统

运行系统检查脚本：

```bash
cd armbian
chmod +x check-system.sh
./check-system.sh
```

## 访问应用

- 本地访问: http://localhost:3000
- 局域网访问: http://<设备IP>:3000

## 故障排除

### 服务无法启动

```bash
# 查看详细日志
sudo journalctl -u web-ai -n 50 --no-pager

# 检查端口占用
sudo netstat -tlnp | grep 3000
```

### 权限问题

```bash
# 确保脚本有执行权限
chmod +x armbian/*.sh

# 检查文件所有者
ls -la
```

### 内存不足

编辑 `/etc/systemd/system/web-ai.service`，在 ExecStart 中添加内存限制：

```
ExecStart=/usr/bin/node --max-old-space-size=1536 node_modules/.bin/next start
```

