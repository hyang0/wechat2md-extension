# 微信公众号转 Markdown

一个 Chrome 扩展，用于将微信公众号文章导出为 Markdown 文件，并把文章图片下载到同一目录下的 `images` 子目录。

## 功能

- 提取微信公众号文章标题、作者、发布时间和正文内容
- 将正文转换为 Markdown
- 下载文章图片到本地 `images/` 目录
- 在 Markdown 中使用 `./images/xxx` 相对路径引用图片
- 支持当前页面转换，也支持粘贴公众号文章链接后打开并转换

## 安装方式

1. 下载或克隆本项目到本地。
2. 打开 Chrome 扩展管理页面：`chrome://extensions/`。
3. 开启右上角的「开发者模式」。
4. 点击「加载已解压的扩展程序」。
5. 选择本项目目录。

## 使用方式

1. 打开一篇微信公众号文章。
2. 点击浏览器工具栏中的扩展图标。
3. 点击「转换当前文章为 Markdown」。
4. 在浏览器下载目录中查看导出的文件夹。

导出结构示例：

```text
文章标题/
├── 文章标题.md
└── images/
    ├── img_001.jpg
    └── img_002.jpg
```

Markdown 图片引用示例：

```md
![图片1](./images/img_001.jpg)
```

## 项目结构

```text
manifest.json   Chrome 扩展配置
background.js   后台下载逻辑
content.js      页面内容提取和 Markdown 转换
popup.html      扩展弹窗页面
popup.js        弹窗交互逻辑
icon.png        扩展图标
```

## 开发

本项目不依赖构建工具，修改源码后在 `chrome://extensions/` 页面点击扩展的刷新按钮即可重新加载。

## 注意事项

- 仅匹配 `https://mp.weixin.qq.com/*` 页面。
- 图片下载依赖 Chrome 下载能力，下载失败时请检查浏览器下载权限和网络状态。
- 微信公众号页面结构可能变化，若导出内容不完整，需要同步调整 `content.js` 的提取逻辑。
