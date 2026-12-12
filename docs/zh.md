# DSH Smart Notes — 快速指南

在 DSH 网页配置中安装。AI 功能可能会把笔记和工作区上下文发送给配置的模型提供商。截图使用示例数据。

```sh
dsh plugin --profile web add github:brungcm/dsh-smart-notes
```

DSH Smart Notes 是 DeepSeek Harness Web GUI 的本地优先智能笔记插件。读取文本、公开链接和常见文档，生成带来源引用的摘要，并连接项目。

![笔记看板](board.png)

## 五分钟流程

1. 在侧栏打开 **Smart notes**。
2. 点击 **Take a note**，输入上下文，粘贴 URL 或拖入文件。
3. 按需选择目标、语言、长度、框架和模型。
4. 等待 **queued**、**reading**、**summarizing**、**ready**。
5. 打开卡片查看执行摘要、引用、提取内容和项目提示。

支持 PDF、DOCX、PPTX、XLSX、CSV、TXT、Markdown 和 HTML，单文件最大 50 MB。公开可读取的 YouTube、X、Instagram 和文章可以处理。失败来源提供 **Retry** 或 **Paste content**。

## 整理与连接

可以固定、改色、添加标签、建立清单、归档和搜索。输入 [[ 创建双向链接；**Graph** 查看反向链接和智能关系。

![知识图谱](graph.png)

**Tips** 说明笔记与 DSH 工作区、子项目和仓库的关联。索引只读取文档文件，并跳过 .env*、*.pem、credentials*、id_rsa* 等秘密模式。

## 隐私与排障

数据保存在 $DSH_HOME/smart-notes。只有所选来源/播放器和生成摘要所需的 LLM 提供商会收到必要内容。可用时使用本机语音转文字。请在 Settings 排除工作区，并在截图和测试夹具中使用模拟数据。

没有转录可能是平台没有字幕、本机转录不可用或需要登录。扫描 PDF 显示 no text；v1 不执行 OCR。使用 **Regenerate** 更换摘要格式。

完整 FAQ 请参阅[葡萄牙语 README](../README.md)。
