# Lark Wiki Backup MCP

MCP server for backing up Feishu/Lark Wiki spaces to local disk through `lark-cli`.

This project exposes safe MCP tools that let an AI client list wiki spaces, inspect wiki nodes, export documents, and back up one or all spaces. It keeps authentication in `lark-cli`; no app secrets, access tokens, or GitHub tokens should be stored in this repository.

## English Guide

### Features

- List accessible Feishu/Lark wiki spaces.
- Recursively list wiki document nodes.
- Export `docx`/`doc` to Markdown, `sheet` to XLSX, `bitable` to `.base`, and `slides` to PPTX.
- Back up a single wiki space or all wiki spaces to local folders.
- Check standalone drive files that are not part of wiki spaces.
- Check local readiness with the optional `check_environment` tool.

### Requirements

- Node.js 18 or newer.
- npm 9 or newer.
- `lark-cli` installed and available in `PATH`.
- A Feishu/Lark user session authenticated through `lark-cli`.

Install dependencies and build:

```bash
npm install
npm run build
```

Run local verification:

```bash
npm run typecheck
npm test
npm run build
npm audit --json
```

### lark-cli Authentication

Initialize and authenticate `lark-cli` before using the MCP server. The exact install command depends on your environment, but the executable must be available as `lark-cli`.

Recommended scopes:

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

If your tenant requires additional document scopes, grant the missing scopes reported by `lark-cli`.

### MCP Client Configuration

Build the project first, then point your MCP client to `build/index.js`.

Example:

```json
{
  "mcpServers": {
    "lark-wiki-backup": {
      "command": "node",
      "args": ["C:/path/to/lark-wiki-backup-mcp/build/index.js"]
    }
  }
}
```

Use `examples/mcp-server.example.json` as a copyable template. Keep your real local MCP config outside git or name it `*.local.*`.

### Tools

| Tool | Purpose |
| --- | --- |
| `list_wiki_spaces` | List accessible wiki spaces. |
| `list_wiki_nodes` | List nodes in a wiki space; recursive by default. |
| `export_document` | Export one document by `obj_token`, `obj_type`, title, and output directory. |
| `backup_wiki_space` | Back up one wiki space by exact name or `space_id`. |
| `backup_all_spaces` | Back up all wiki spaces, optionally filtered by one exact name or `space_id`. |
| `check_drive_files` | Search standalone drive files outside wiki spaces. |
| `check_environment` | Check Node.js, `lark-cli`, and user wiki access readiness. |

### Backup Examples

Ask your MCP client to run:

```text
Use check_environment to verify this machine is ready.
```

```text
List my wiki spaces.
```

```text
Back up the wiki space named "Team Wiki" to D:/Backups/LarkWiki without overwrite.
```

```text
Back up all wiki spaces to D:/Backups/LarkWiki and skip existing files.
```

The backup tool creates one folder per wiki space. Child documents are placed under folders named after their parent documents, preserving the wiki hierarchy.

### Security Notes

- Do not commit tokens, app secrets, exported documents, or local MCP config.
- The code invokes `lark-cli` with `spawn` and argument arrays instead of shell strings.
- Export output directories are created locally and are ignored by default when they use common names such as `backups/`, `exports/`, or `output/`.
- If a GitHub PAT was ever pasted into chat, revoke it immediately in GitHub and create a new least-privilege token only if absolutely needed.

### Troubleshooting

- `lark-cli: not available`: install `lark-cli` and make sure it is in `PATH`.
- `User auth/wiki access: not ready`: run `lark-cli auth login` with the required scopes.
- Empty wiki space list: confirm the user account has access to the target wiki spaces.
- File already exists: rerun with `overwrite=true` only when replacement is intended.
- Windows build errors from `chmod`: fixed in this version; use `npm run build`.

## 中文指南

### 项目说明

这是一个用于备份飞书/Lark 知识库的 MCP Server。它通过本机已登录的 `lark-cli` 调用飞书 Open API，让 AI 客户端可以按需列出知识空间、查看节点、导出文档、备份单个或全部知识库。

认证和授权都交给 `lark-cli` 管理。本仓库不应该保存 app secret、access token、GitHub PAT、真实 MCP 本地配置或备份文件。

### 功能

- 列出当前用户可访问的飞书/Lark 知识空间。
- 递归列出知识库文档节点。
- 导出 `docx`/`doc` 为 Markdown，导出 `sheet` 为 XLSX，导出 `bitable` 为 `.base`，导出 `slides` 为 PPTX。
- 备份单个知识空间或全部知识空间到本地目录。
- 检查云空间中不属于知识库的独立文件。
- 通过 `check_environment` 检查 Node.js、`lark-cli` 和用户授权状态。

### 环境要求

- Node.js 18 或更高版本。
- npm 9 或更高版本。
- 已安装 `lark-cli`，并且可以在命令行中直接运行。
- 已通过 `lark-cli` 完成飞书/Lark 用户身份授权。

安装依赖并构建：

```bash
npm install
npm run build
```

本地验证：

```bash
npm run typecheck
npm test
npm run build
npm audit --json
```

### lark-cli 授权

首次使用前，请先完成 `lark-cli` 初始化和登录。推荐授权范围：

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

如果飞书返回缺少权限，请按 `lark-cli` 提示追加授权缺失的 scope。

### MCP 客户端配置

先运行 `npm run build`，然后在 MCP 客户端里指向 `build/index.js`。

示例：

```json
{
  "mcpServers": {
    "lark-wiki-backup": {
      "command": "node",
      "args": ["C:/path/to/lark-wiki-backup-mcp/build/index.js"]
    }
  }
}
```

可以复制 `examples/mcp-server.example.json` 作为模板。真实本地配置请放在仓库外，或使用 `*.local.*` 命名以避免提交。

### MCP 工具列表

| 工具 | 作用 |
| --- | --- |
| `list_wiki_spaces` | 列出可访问的知识空间。 |
| `list_wiki_nodes` | 列出指定知识空间的节点，默认递归。 |
| `export_document` | 按 `obj_token`、`obj_type`、标题和输出目录导出单个文档。 |
| `backup_wiki_space` | 按知识空间名称或 `space_id` 备份单个知识库。 |
| `backup_all_spaces` | 备份全部知识空间，可用名称或 `space_id` 精确过滤。 |
| `check_drive_files` | 搜索不属于知识库的独立云空间文件。 |
| `check_environment` | 检查 Node.js、`lark-cli` 和用户知识库访问状态。 |

### 使用示例

可以让 MCP 客户端执行类似请求：

```text
请调用 check_environment，检查当前机器是否准备好。
```

```text
请列出我可以访问的飞书知识库。
```

```text
请把名为 "Team Wiki" 的知识库备份到 D:/Backups/LarkWiki，不要覆盖已有文件。
```

```text
请把所有知识库备份到 D:/Backups/LarkWiki，已有文件跳过。
```

备份时，每个知识空间会生成一个独立目录。子文档会放在父文档命名的文件夹下，尽量保留知识库层级结构。

### 安全建议

- 不要提交 token、app secret、导出的文档、本地 MCP 配置或真实备份目录。
- 本项目使用 `spawn` 参数数组调用 `lark-cli`，避免 shell 字符串拼接带来的命令注入风险。
- 常见输出目录如 `backups/`、`exports/`、`output/` 已默认加入 `.gitignore`。
- 如果 GitHub PAT 曾经出现在聊天记录中，请立即在 GitHub 吊销，并只在确有需要时重新创建最小权限 token。

### 常见问题

- `lark-cli: not available`: 请安装 `lark-cli` 并确认它在 `PATH` 中。
- `User auth/wiki access: not ready`: 请使用所需 scope 重新运行 `lark-cli auth login`。
- 知识空间列表为空：确认当前授权用户确实有目标知识库访问权限。
- 文件已存在：只有在确认需要替换时，才使用 `overwrite=true`。
- Windows 下构建报 `chmod`：此版本已修复，直接运行 `npm run build` 即可。
