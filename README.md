# WeChat Markdown Standalone Uploader

一个独立的上传器：专为 AI 使用的将 MD 文档上传到公众号的工具。把 Markdown 转成微信公众号适配的 HTML，并通过 SSH 远程获取 Access Token 后上传到公众号草稿箱。

## 适用场景

- 用 Obsidian 或普通 Markdown 写文章，直接推送到公众号草稿箱。
- 本地机器没有固定公网ip，需要通过白名单服务器获取 Token。
- 需要自动处理封面图和图片素材上传。

## 功能特点

- Markdown 转换：基于 `markdown-it` + `cheerio` 输出微信适配的内联样式 HTML。
- 远程 Token 获取：SSH 连接到白名单服务器拉取 Access Token。
- 自动上传草稿：生成的 HTML 会直接上传到草稿箱。
- 智能封面：优先使用正文第一张图，不存在则使用素材库第一张图。
- 图片上传与替换：本地或远程图片自动上传到素材库，并替换为微信返回 URL。
- 上传缓存：本地图片上传结果写入缓存，避免重复上传。

## 依赖与前提

- Node.js 或 Bun（二选一）。
- 公众号后台已将白名单服务器 IP 加入白名单。
- 且已获取appid和appsecret
- 本地机器已配置 SSH Key，可免密登录到 `SSH_REMOTE`。
- 已完成公众号开发者配置：

![WeChat Developer Config](wechat_dev.jpg)

## 快速开始

1. 安装依赖

```bash
bun install
```

2. 创建 `.env`

在 `standalone` 目录下创建 `.env`（参考 `.env.example`）：

```env
appid=你的APPID
secret=你的APPSECRET
SSH_REMOTE=root@8.129.228.26
```

3. 上传 Markdown

```bash
bun upload.js path/to/your/article.md
```

如果使用 Node：

```bash
node upload.js path/to/your/article.md
```

## 全局命令安装

将 `wx-upload` 安装为全局命令后，可在任意目录直接上传。

1. 赋予脚本执行权限

```bash
chmod +x wx-upload
```

2. 创建软链接（需要管理员权限）

```bash
sudo ln -s $(pwd)/wx-upload /usr/local/bin/wx-upload
```

3. 使用

```bash
wx-upload path/to/article.md
```

## 配置说明

以下配置项在 `.env` 中设置：

```env
# 公众号配置
appid=你的APPID
secret=你的APPSECRET

# 远程服务器（需要在 IP 白名单）
SSH_REMOTE=root@8.129.228.26

# 封面图（可选，不填则自动获取素材库第一张图）
WX_THUMB_MEDIA_ID=你的封面图MEDIA_ID

# 图片上传（可选）
WX_UPLOAD_LOCAL_IMAGES=true
WX_UPLOAD_REMOTE_IMAGES=true

# 图片缓存（可选）
WX_MEDIA_CACHE=true
WX_MEDIA_CACHE_PATH=.wechat-media-cache.json

# 样式（可选）
WX_STYLE=cyberpunk
```

运行时可显式指定：

- `WX_UPLOAD_BUN=true` 强制使用 Bun。
- `WX_UPLOAD_NODE=true` 强制使用 Node。

## 使用方式

### 基础上传

```bash
wx-upload path/to/article.md
```

### 使用不同的 env 文件

```bash
wx-upload --env /path/to/.env path/to/article.md
```

### 设置标题与作者

```bash
wx-upload --title "My Title" --author "Alice" path/to/article.md
```

### 仅转换测试

你可以用 `test.md` 做转换验证，或在 `upload.js` 中注释掉上传逻辑仅查看 HTML 输出。

## Markdown 编写建议（Obsidian）

- 使用 Obsidian 图片语法：`![[image.png]]`
- 若未设置封面图，正文第一张图会被用作封面

## Skill 使用方式

本仓库提供 `wechat-draft-uploader` Skill，便于在 AI 工具中自动完成上传流程。

- Skill 入口文件：`SKILL.md`
- 典型触发语句示例：“用 wechat-draft-uploader 把 `path/to/article.md` 上传到草稿箱”
- 典型触发语句示例：“使用 Skill 上传 Markdown 并设置标题与作者”
- Skill 会按照 `SKILL.md` 中的步骤执行，包括读取 `.env`、调用 `wx-upload`、处理图片与封面图。

## 目录结构

- `converter.js`：Markdown 转换与样式注入
- `upload.js`：获取 Token、转换、上传
- `wx-upload`：CLI 封装脚本
- `test.md`：示例 Markdown
- `.wechat-media-cache.json`：图片上传缓存
- `.env`：环境变量配置

## 注意事项

- IP 白名单：公众号后台必须将 `SSH_REMOTE` 服务器的公网 IP 加入白名单，否则无法获取 Token。
- 封面图优先级：`WX_THUMB_MEDIA_ID` > 正文第一张图 > 素材库第一张图。
- 草稿同步延迟：上传后可能有数秒同步延迟。

## 常见问题

- Token 获取失败：确认 `SSH_REMOTE` 可免密登录，且服务器在公众号白名单。
- 图片无法上传：检查 `WX_UPLOAD_LOCAL_IMAGES`/`WX_UPLOAD_REMOTE_IMAGES` 配置与网络。
- 封面图为空：确认正文至少有一张图，或设置 `WX_THUMB_MEDIA_ID`。
