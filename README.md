# Feishu Local Vault

Feishu Local Vault 是一个把飞书 / Lark 云文档备份到本地磁盘的工具项目。当前主功能是一个完整的 Node.js 命令行脚本，后续扩展能力包括 MCP 服务和 Codex / Agent Skill，三者都放在同一个项目目录中，方便本地使用和开源维护。

默认推荐备份目录：

```text
H:\Backup\FeishuBackups
```

## 功能概览

- 递归读取飞书知识库空间和节点。
- 保留知识库中的父子目录结构，导出到本地文件夹。
- 支持 `doc` / `docx` 导出为 Markdown。
- 支持 `sheet` 导出为 `.xlsx`。
- 支持 `bitable` 导出为 `.base`。
- 支持 `slides` 导出为 `.pptx`。
- 支持普通云盘文件节点，通过 `drive +download` 下载原文件。
- 支持 `--dry-run`，只遍历和检查，不写入文档。
- 支持 `--mock-data`，不用真实飞书账号也能跑通本地测试。
- 导出 Markdown 时自动下载飞书图片到本地 `_assets` 目录并改写链接，避免图片 URL 过期失效。
- 每次备份生成 `backup-manifest.json`，记录空间数、节点数、成功数、失败数和输出目录。
- 支持 Windows 计划任务，每周或每日自动备份到本地目录。
- 预留 MCP 扩展和 Skill 扩展，方便后续接入 AI 客户端。

## 项目结构

```text
feishu-local-vault/
├─ bin/
│  ├─ lark-wiki-backup.mjs          # 主备份脚本
│  └─ lib/
│     └─ images.mjs                 # 飞书图片下载与链接改写
├─ examples/
│  └─ mock-lark-data.json           # 本地模拟数据
├─ tests/
│  ├─ lark-wiki-backup.test.mjs     # 主脚本测试
│  └─ images.test.mjs              # 图片采集测试
├─ extensions/
│  ├─ mcp/                          # 可选 MCP 服务扩展
│  └─ skills/
│     └─ feishu-local-vault/         # 可选 Agent / Codex Skill
├─ package.json
├─ package-lock.json
├─ README.md
└─ LICENSE
```

本地私有文件不会提交到 GitHub，例如：

- `.env` / `.env.*`
- `*.local.*`
- `run-weekly-backup.local.cmd`
- `run-daily-backup.local.cmd`
- `backups/`
- `exports/`
- `output/`
- `tmp/`
- `*.log`

这些文件可能包含本机路径、日志、导出的文档或认证相关信息，必须只留在本地。

## 环境要求

请先准备：

- Node.js 18 或更高版本。
- npm。
- Git。
- 已安装并登录的 `lark-cli`。

检查 Node.js：

```bash
node --version
npm --version
```

如果你的 `lark-cli` 已经加入 PATH，可以直接运行：

```bash
lark-cli --help
```

如果没有加入 PATH，也可以在运行脚本时手动指定：

```bash
npm run check -- --lark-cli-bin "C:/path/to/lark-cli.exe"
```

## 安装依赖

进入项目目录：

```bash
cd feishu-local-vault
```

安装依赖：

```bash
npm install
```

运行测试：

```bash
npm test
```

查看脚本帮助：

```bash
npm run backup -- --help
```

## 飞书登录和权限

首次使用前，需要用 `lark-cli` 登录飞书 / Lark：

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

如果 `lark-cli` 不在 PATH 中，请改用你的实际路径：

```bash
"C:/path/to/lark-cli.exe" auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

建议权限保持只读。这个项目只需要读取和导出文档，不需要写入、删除或修改飞书内容。

## 本地模拟测试

在没有真实飞书登录的情况下，可以先用 mock 数据跑通完整流程：

```bash
npm run backup -- --mock-data examples/mock-lark-data.json --output ./tmp/mock-backup --no-date-folder --overwrite
```

运行后会生成：

```text
tmp/mock-backup/
├─ Demo Wiki/
│  └─ ...
└─ backup-manifest.json
```

这个命令适合用于验证脚本逻辑、文件名清理、目录结构和 manifest 生成。

## 检查真实环境

在开始真实备份前，建议先运行检查：

```bash
npm run check -- --lark-cli-bin "C:/path/to/lark-cli.exe"
```

如果 `lark-cli` 已经在 PATH 中，可以简化为：

```bash
npm run check
```

检查内容包括：

- 当前 Node.js 是否可用。
- 是否能找到 `lark-cli`。
- `lark-cli` 是否已经登录。
- 是否能读取飞书知识库空间列表。

## 执行真实备份

备份到默认推荐目录：

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --lark-cli-bin "C:/path/to/lark-cli.exe"
```

如果 `lark-cli` 已经在 PATH 中：

```bash
npm run backup -- --output "H:/Backup/FeishuBackups"
```

默认情况下，脚本会在输出目录下创建日期文件夹，例如：

```text
H:\Backup\FeishuBackups\2026-06-11
```

每个知识库空间会成为一个本地文件夹，知识库节点会按照父子层级保存。备份完成后会生成：

```text
backup-manifest.json
```

manifest 中会记录类似信息：

```json
{
  "spaces": 12,
  "nodes": 233,
  "exported": 233,
  "skipped": 0,
  "failed": 0,
  "outputDir": "H:\\Backup\\FeishuBackups\\2026-06-11"
}
```

## 常用命令参数

`--output <dir>`：指定备份输出根目录。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups"
```

`--space <name-or-id>`：只备份某一个知识库空间。可以重复传入多次。

```bash
npm run backup -- --space "产品知识库" --space "space_id_xxx" --output "H:/Backup/FeishuBackups"
```

`--dry-run`：只遍历，不导出文件。适合先确认能获取全部文档。

```bash
npm run backup -- --dry-run --output "H:/Backup/FeishuBackups"
```

`--overwrite`：覆盖已经存在的本地文件。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --overwrite
```

`--no-date-folder`：不创建日期目录，直接写入 `--output` 指定目录。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups/latest" --no-date-folder
```

`--manifest <file>`：指定 manifest 输出位置。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --manifest "H:/Backup/FeishuBackups/latest-manifest.json"
```

`--delay-ms <number>`：控制递归读取节点之间的等待时间，默认是 `300` 毫秒。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --delay-ms 500
```

`--include-personal-library`：额外尝试备份个人文档库。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --include-personal-library
```

`--lark-cli-bin <path>`：指定 `lark-cli` 可执行文件路径。

```bash
npm run backup -- --output "H:/Backup/FeishuBackups" --lark-cli-bin "C:/path/to/lark-cli.exe"
```

## 每周自动备份

本机已经使用 Windows 计划任务配置每周自动备份。

计划任务名称：

```text
LarkWikiWeeklyBackup
```

备份目录：

```text
H:\Backup\FeishuBackups
```

本地运行脚本：

```text
run-weekly-backup.local.cmd
```

这个 `.local.cmd` 文件被 `.gitignore` 忽略，不会提交到 GitHub。它保存了本机 npm 路径、项目目录和备份目录。

查看计划任务：

```powershell
schtasks /Query /TN "LarkWikiWeeklyBackup" /V /FO LIST
```

手动触发一次计划任务：

```powershell
schtasks /Run /TN "LarkWikiWeeklyBackup"
```

查看备份日志：

```powershell
Get-Content -LiteralPath "H:\Backup\FeishuBackups\weekly-backup.log" -Tail 80
```

如果更换电脑或目录，需要重新创建本地的 `run-weekly-backup.local.cmd`，再重新注册计划任务。不要把本地脚本提交到仓库。

## 每日镜像备份

除了每周备份外，本机还配置了每日镜像备份，每天 06:00 将飞书知识库同步到本地文件夹，始终保持最新状态。镜像备份使用 `--no-date-folder --overwrite` 参数，直接覆盖目标目录中的文件，不创建日期子目录。

计划任务名称：

```text
LarkWikiDailyBackup
```

备份目录：

```text
C:\Users\27100\Documents\Notes
```

本地运行脚本：

```text
run-daily-backup.local.cmd
```

这个 `.local.cmd` 文件被 `.gitignore` 忽略，不会提交到 GitHub。它保存了本机 npm 路径、项目目录和备份目录。

查看计划任务：

```powershell
schtasks /Query /TN "LarkWikiDailyBackup" /V /FO LIST
```

手动触发一次计划任务：

```powershell
schtasks /Run /TN "LarkWikiDailyBackup"
```

查看备份日志：

```powershell
Get-Content -LiteralPath "C:\Users\27100\Documents\Notes\daily-backup.log" -Tail 80
```

### 飞书图片本地化

导出的 Markdown 文件中可能包含两种飞书图片链接，脚本在导出后会自动本地化：

- 旧格式：`https://internal-api-drive-stream.feishu.cn/...authcode...`（约 1 小时后过期）
- 当前格式：`https://feishu.cn/file/<token>`（飞书 2026-09 起的新导出格式，需登录态才能访问）

处理流程：

1. 扫描上述两种图片链接。
2. 旧格式直接用 HTTP 下载；当前格式通过 `lark-cli docs +media-download --token <token>` 借用本地 lark-cli 登录态下载。
3. 下载图片二进制到文档同级的 `<文档名>_assets/` 目录。
4. 通过文件头魔数（magic bytes）自动识别图片格式（jpg / png / gif / bin）。
5. 用 sha256 哈希前 16 位作为文件名，实现幂等去重。
6. 将 Markdown 中的链接改写为本地相对路径。

CLI 下载命令从 `--lark-cli-bin` 读取可执行文件位置；调用时会清除 TRAE/hermes 注入的临时环境变量，确保使用本地存储的凭据。

对于非飞书域名的外部图片链接，脚本不会修改。

重新运行备份时，已存在的图片文件会自动跳过，不会重复下载。

## MCP 扩展

MCP 不是当前备份流程的必要条件。主流程优先使用 `bin/lark-wiki-backup.mjs`。

如果需要构建 MCP 扩展：

```bash
npm run mcp:install
npm run mcp:test
npm run mcp:build
```

构建后的入口文件：

```text
extensions/mcp/build/index.js
```

MCP 客户端可以指向这个文件。MCP 扩展的目标是把备份能力包装成 AI 客户端可调用的工具。

## Skill 扩展

Skill 文件位置：

```text
extensions/skills/feishu-local-vault/SKILL.md
```

它用于告诉 Codex / Agent 如何执行以下流程：

- 检查 Node.js 和 `lark-cli`。
- 运行 mock 备份。
- 运行真实备份。
- 避免提交导出的文档和本地密钥。
- 在失败时收集日志和 manifest。

## 发布到 GitHub

目标仓库：

```text
https://github.com/linhongyu510/feishu-local-vault.git
```

本地设置远程仓库：

```bash
git remote add origin https://github.com/linhongyu510/feishu-local-vault.git
```

推送 main 分支：

```bash
git push -u origin main
```

重要安全提醒：不要在聊天、README、命令历史、提交记录或配置文件中保存 GitHub PAT。已经暴露过的 PAT 必须立刻在 GitHub 中吊销，然后重新使用 GitHub CLI 浏览器登录。

推荐认证方式：

```bash
gh auth logout -h github.com
gh auth login -h github.com -p https -w
gh auth status
```

确认登录安全后再推送。

## 安全注意事项

- 不要提交飞书登录态、token、app secret 或 GitHub PAT。
- 不要提交真实备份文件。
- 不要提交 `run-weekly-backup.local.cmd` 和 `run-daily-backup.local.cmd`。
- 不要提交 `.env`、日志和临时输出目录。
- 建议只授予飞书只读权限。
- 如果命令行输出中出现 token，立刻停止并清理历史记录。
- GitHub 上的公开仓库只应包含源码、测试、mock 示例和文档。

## 故障排查

### 找不到 lark-cli

错误通常类似：

```text
lark-cli was not found
```

解决方法：

```bash
npm run check -- --lark-cli-bin "C:/path/to/lark-cli.exe"
```

或者把 `lark-cli` 所在目录加入系统 PATH。

### lark-cli 未登录

重新登录：

```bash
lark-cli auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

如果使用完整路径：

```bash
"C:/path/to/lark-cli.exe" auth login --scope "wiki:wiki:readonly drive:drive:readonly sheets:spreadsheet:readonly search:docs:read"
```

### 能读取空间，但导出失败

常见原因：

- 当前账号没有某些文档权限。
- 文档类型暂不支持导出。
- 飞书接口或 `lark-cli` 返回临时错误。
- 本地输出目录没有写入权限。

建议先运行：

```bash
npm run backup -- --dry-run --output "H:/Backup/FeishuBackups" --lark-cli-bin "C:/path/to/lark-cli.exe"
```

然后查看终端输出和 `backup-manifest.json`。

### 计划任务没有产生备份

检查任务状态：

```powershell
schtasks /Query /TN "LarkWikiWeeklyBackup" /V /FO LIST
```

手动运行任务：

```powershell
schtasks /Run /TN "LarkWikiWeeklyBackup"
```

查看日志：

```powershell
Get-Content -LiteralPath "H:\Backup\FeishuBackups\weekly-backup.log" -Tail 80
```

如果 H 盘不存在或未挂载，计划任务会失败。请先确认：

```powershell
Test-Path "H:\Backup\FeishuBackups"
```

## 开发和验证

运行主脚本测试：

```bash
npm test
```

运行 MCP 扩展测试和构建：

```bash
npm run mcp:install
npm run mcp:test
npm run mcp:build
```

运行完整测试链：

```bash
npm run test:all
```

检查 npm 安全审计：

```bash
npm audit --json
```

提交前建议检查：

```bash
git status --short
git diff --check
```

## License

MIT
