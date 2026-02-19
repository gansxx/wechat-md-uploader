# WeChat Markdown Standalone Uploader

这是一个独立的工具包，用于将 Markdown 文件转换为微信公众号格式的 HTML，并通过 SSH 远程获取 Access Token 后上传到公众号草稿箱。

## 功能特点

1.  **Markdown 转换**：使用 `markdown-it` 和 `cheerio` 将 Markdown 转换为微信适配的内联样式 HTML。
2.  **远程 Token 获取**：通过 SSH 连接到指定的服务器获取 Access Token，有效解决微信接口 IP 白名单限制问题。
3.  **自动上传**：将转换后的 HTML 上传至微信公众号草稿箱。
4.  **智能封面**：优先使用正文第一张图作为封面图；若不存在则从素材库中拉取第一张图片作为封面。
5.  **图片上传与替换**：本地或远程图片自动上传到素材库，并替换为微信返回的 URL。
6.  **上传缓存**：本地图片上传结果会写入缓存，避免重复上传。

## 环境配置

在 `standalone` 目录下创建或编辑 `.env` 文件：

```env
# 微信公众号配置
appid=你的APPID
secret=你的APPSECRET

# 封面图 ID (可选，如果不填则自动获取素材库第一张图)
WX_THUMB_MEDIA_ID=你的封面图MEDIA_ID

# 图片上传配置 (可选)
WX_UPLOAD_LOCAL_IMAGES=true
WX_UPLOAD_REMOTE_IMAGES=true
WX_MEDIA_CACHE=true
WX_MEDIA_CACHE_PATH=.wechat-media-cache.json

# 样式配置 (可选)
WX_STYLE=cyberpunk

# 远程服务器配置 (用于绕过 IP 白名单)
SSH_REMOTE=root@8.129.228.26
```

### 前提条件

-   本地机器需配置 SSH Key 免密登录到 `SSH_REMOTE` 服务器。
-   安装依赖：
    ```bash
    bun install
    ```
    `wx-upload` 会优先使用 `bun`，若未安装则自动回退到 `node`。
    如需显式指定运行时，可使用 `WX_UPLOAD_BUN` 或 `WX_UPLOAD_NODE` 环境变量。

## 全局指令安装 (Global Command)

你可以将 `wx-upload` 脚本安装为全局命令，方便在任何目录下直接上传 Markdown 文件。

### 安装步骤

1.  赋予脚本执行权限：
    ```bash
    chmod +x wx-upload
    ```

2.  创建软链接到系统路径（需要管理员权限）：
    ```bash
    # 请确保你在 standalone 目录下运行此命令
    sudo ln -s $(pwd)/wx-upload /usr/local/bin/wx-upload
    ```

### 使用方法

在任意目录下：
```bash
wx-upload path/to/article.md
```

## 使用方法

### 转换并上传

将你的 Markdown 文件路径作为参数传递给 `upload.js`：

```bash
bun upload.js path/to/your/article.md
```

如果需要使用 Node：
```bash
node upload.js path/to/your/article.md
```

### 仅测试转换

如果你只想测试转换逻辑，可以查看 `test.md` 并在 `upload.js` 中注释掉上传部分，或者直接运行。

## 文件说明

-   `converter.js`: 核心转换逻辑，包含微信特有的 CSS 样式注入。
-   `upload.js`: 执行脚本，负责获取 Token、转换、上传及验证。
-   `test.md`: 示例 Markdown 文件。
-   `.env`: 环境变量配置。

## 注意事项

1.  **IP 白名单**：微信公众号后台必须将远程服务器 (`8.129.228.26`) 的 IP 加入白名单，否则无法获取 Token。
2.  **封面图**：微信草稿箱强制要求 `thumb_media_id`。
3.  **封面图优先级**：`WX_THUMB_MEDIA_ID` > 正文第一张图 > 素材库第一张图。
4.  **缓存文件**：默认写入 `.wechat-media-cache.json`，可通过 `WX_MEDIA_CACHE_PATH` 修改路径。
5.  **延迟**：上传后数据同步到微信后台可能有几秒钟延迟。
