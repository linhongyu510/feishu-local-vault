# Feishu Local Vault

Feishu Local Vault backs up a user's Feishu/Lark documents to local disk.

The main feature is a standalone Node.js backup script. Optional extensions live in the same project folder:

- `bin/lark-wiki-backup.mjs`: complete local backup script.
- `extensions/mcp/`: optional MCP server wrapper.
- `extensions/skills/feishu-local-vault/`: optional agent/Codex skill instructions.

## Why This Project Name

**Feishu Local Vault** describes the product clearly: it turns Feishu/Lark documents into a local, user-controlled archive. The npm/package name is `feishu-local-vault`.

## Quick Start

```bash
npm install
npm test
npm run backup -- --help
```

Run a full local mock backup first:

```bash
npm run backup -- --mock-data examples/mock-lark-data.json --output ./tmp/mock-backup --no-date-folder --overwrite
```

Run a real backup after installing and authenticating `lark-cli`:

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
npm run backup -- --output "H:/Backup/FeishuBackups"
```

By default, real backups are written into a dated folder such as `H:/Backup/FeishuBackups/2026-06-11`. Wiki documents are exported by type, and ordinary Drive file nodes are downloaded with `drive +download`.

## Script Options

- `--output <dir>`: backup root directory.
- `--space <name-or-id>`: back up one exact wiki space name or `space_id`; repeat for multiple spaces.
- `--overwrite`: replace existing exported files.
- `--dry-run`: traverse and print planned exports without writing documents.
- `--no-date-folder`: write directly into output instead of `output/YYYY-MM-DD`.
- `--include-personal-library`: also try the personal library pseudo-space `my_library`.
- `--delay-ms <number>`: delay between recursive node-list calls. Default: `300`.
- `--manifest <file>`: write manifest to a custom JSON path.
- `--mock-data <file>`: run without `lark-cli` using local mock data.
- `--lark-cli-bin <path>`: custom `lark-cli` executable path.
- `--check-only`: only check Node.js, `lark-cli`, and wiki access.

## MCP Extension

The MCP extension is optional and kept under `extensions/mcp`.

```bash
npm run mcp:install
npm run mcp:test
npm run mcp:build
```

After building, point an MCP client to:

```text
E:/Projects/VSCodeProjects/feishu-local-vault/extensions/mcp/build/index.js
```

The root backup script remains the primary workflow; MCP is an integration layer for AI clients.

## Agent Skill Extension

The skill instructions are in:

```text
extensions/skills/feishu-local-vault/SKILL.md
```

They tell an agent how to check the local environment, run mock backups, run real backups, and avoid committing exported documents or secrets.

## Weekly Local Backup

This project includes a local helper script:

```text
run-weekly-backup.local.cmd
```

It is intentionally ignored by git because it contains local paths. On this machine it backs up to:

```text
H:/Backup/FeishuBackups
```

The Windows scheduled task name is:

```text
LarkWikiWeeklyBackup
```

## 中文说明

**Feishu Local Vault** 的核心功能是把用户自己的飞书/Lark 文档备份到本地目录。主流程是独立脚本，不依赖 MCP；MCP 和 Skills 都作为扩展放在同一个项目文件夹里。

建议使用顺序：

```bash
npm test
npm run backup -- --mock-data examples/mock-lark-data.json --output ./tmp/mock-backup --no-date-folder --overwrite
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
npm run backup -- --output "H:/Backup/FeishuBackups"
```

如果暂时没安装 `lark-cli`，可以先跑 mock 流程确认脚本链路完整。真实备份会先检查 `lark-cli` 和用户授权，未准备好时会清楚报错，不会静默失败。
