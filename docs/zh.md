# DSH Smart Notes — 详细指南

[Português](pt.md) · [English](en.md) · [根目录 README](../README.md)

DSH Smart Notes 是 DeepSeek Harness Web GUI 的本地优先智能笔记插件。它保存来源，整理笔记，生成可配置的摘要，并把想法连接到项目。本文档描述预期行为，不声称任何环境、链接、发布文件或安装已经独立验证。截图和演示使用示例数据。

[观看演示视频](https://github.com/brungcm/dsh-smart-notes/releases/download/v0.1.0/demo.mp4)

![笔记看板](board.png)

## 安装与快速流程

在 DSH 网页配置中打开 **Plugins → Add plugin**，使用 `github:brungcm/dsh-smart-notes`；也可以运行：

```sh
dsh plugin --profile web add github:brungcm/dsh-smart-notes
```

1. 在侧栏打开 **Smart notes**。
2. 点击 **Take a note**，输入可选标题和上下文。
3. 粘贴公开 URL 或拖入文件。按需选择目标、语言、长度、框架和模型。
4. 等待 **queued → reading → summarizing → ready**。
5. 打开卡片查看执行摘要、来源、提取内容、关系和项目提示。

## 内容来源与功能

支持 PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown 和 HTML，单文件最大 50 MB。公开可读取的 YouTube、X、Instagram、文章和普通网页会根据来源可用性处理。失败来源提供 **Retry** 或 **Paste content**。YouTube 会尝试可用字幕和本机转录；长 X 帖子在没有主机授权配置 `DSH_SMART_NOTES_X_BEARER` 时可能不完整。

可以固定、改色、添加标签、建立清单、归档、移入垃圾箱和搜索。输入 `[[` 创建双向链接；**Graph** 显示反向链接和建议关系；**Tips** 说明与 DSH 工作区、子项目和仓库的关联。重复链接会显示已有笔记；**Add anyway** 可有意创建副本。每条笔记最多 10 个来源。

摘要执行部分最多 80 个词。**Regenerate** 会按新选项重新生成。扫描 PDF 显示 **no text**；v1 不执行 OCR。

![知识图谱](graph.png)

## 隐私与安全

- SQLite、文件和图像默认保存在 `$DSH_HOME/smart-notes`。
- 根据操作需要，内容可能发送给所选来源、嵌入播放器或配置的 LLM 提供商；请阅读这些服务的隐私政策。
- 可用时，本机语音转文字使用 DSH 服务。
- 项目索引跳过 `.env*`、`*.pem`、`*.key`、`credentials*`、`id_rsa*` 等秘密模式。
- 在 Settings 中排除工作区后再建立索引；截图和 fixtures 使用模拟数据。
- 不要在笔记、issue 或 Git 中放入凭据、令牌或不必要的个人数据。

## 故障排除

没有转录可能是字幕、本机转录或公开访问不可用。卡片会显示失败原因并接受粘贴内容。有效性取决于本地 DSH 环境和来源网站的行为。

## 许可证

MIT。请参阅 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
