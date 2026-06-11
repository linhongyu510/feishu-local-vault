---
name: feishu-local-vault
description: Use when backing up Feishu/Lark wiki documents to local disk with the Feishu Local Vault standalone script.
---

# Feishu Local Vault

Use this skill when the user wants to back up Feishu/Lark documents, validate the local backup workflow, inspect backup output, or configure local automation.

## Project Layout

- Root project: `E:/Projects/VSCodeProjects/feishu-local-vault`
- Main script: `bin/lark-wiki-backup.mjs`
- Mock data: `examples/mock-lark-data.json`
- MCP extension: `extensions/mcp`
- Default local backup output: `H:/Backup/FeishuBackups`

## Safety Rules

- Never commit exported documents, `.env` files, local MCP configs, app secrets, access tokens, or GitHub PATs.
- Prefer the standalone script first. Use MCP only when the user explicitly wants an MCP integration.
- If `lark-cli` is missing or unauthenticated, report that setup issue clearly instead of attempting a real backup.
- Use `--mock-data` to validate the full backup path without calling Feishu.

## Commands

Validate the script:

```bash
npm test
npm run backup -- --mock-data examples/mock-lark-data.json --output ./tmp/mock-backup --no-date-folder --overwrite
```

Check real environment:

```bash
npm run check
```

Run real backup:

```bash
npm run backup -- --output "H:/Backup/FeishuBackups"
```

Authenticate lark-cli when needed:

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

Build/test MCP extension:

```bash
npm run mcp:install
npm run mcp:test
npm run mcp:build
```
