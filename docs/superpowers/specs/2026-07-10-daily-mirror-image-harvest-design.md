# 每日飞书镜像备份 + 图片本地化 设计

- 日期: 2026-07-10
- 状态: 已实施（2026-11-28 更新：新增 `feishu.cn/file/<token>` 格式支持，见 README「飞书图片本地化」）
- 作者: brainstorming 会话

> 注：本文描述的 authcode 直链是 2026-07 时的导出格式。飞书自 2026-09 起改为 `https://feishu.cn/file/<token>`，现由 `docs +media-download` 通道处理；下文正则仅适用于旧格式。

## 1. 背景与目标

项目 `feishu-local-vault` 已能通过 `bin/lark-wiki-backup.mjs` 把飞书知识库备份到本地磁盘,并已有一个**每周**的 Windows 计划任务 `LarkWikiWeeklyBackup`,以日期快照形式备份到 `H:\Backup\FeishuBackups`。

用户有两个新诉求:

1. **每日 06:00 镜像同步**:把全部知识库空间同步到 `C:\Users\27100\Documents\Notes`,采用镜像模式(`--no-date-folder --overwrite`),本地始终是飞书最新状态。
2. **修复图片无法下载**:导出的 Markdown 中图片是失效链接。

## 2. 关键探查结论(已实证,消除设计不确定性)

通过导出真实文档(CV 空间「GAN」)并分析,确认:

- 导出的 `.md` 图片为标准 Markdown 语法:`![alt](url)`,URL 形如:
  `https://internal-api-drive-stream.feishu.cn/space/api/box/stream/download/authcode/?code=<base64>`
- 解码 `code` 得:`<hash1>_<hash2>_ID:<numeric_id>_<start_ts>:<end_ts>_V3`
  - `<end_ts> - <start_ts> = 3600` 秒 → **链接在生成 1 小时后过期**,这是图片失效的根因。
- authcode URL 是**自带鉴权的预签名链接**:`HTTP GET` 即可下载图片二进制,**无需 lark-cli、无需额外 token**。实测下载成功(97 KB JPEG,魔数 `FF D8 FF`)。
- lark-cli 1.0.67 的 `drive +export` 要求 `--output-dir` 为当前目录内的相对路径;主脚本已用 `cwd: outputDir` + `--output-dir "."` 正确处理,本设计延续该模式。

## 3. 架构总览

两个计划任务并存,职责不同:

| 任务 | 频率 | 目标目录 | 模式 | 状态 |
|---|---|---|---|---|
| `LarkWikiWeeklyBackup` | 每周 | `H:\Backup\FeishuBackups` | 日期快照 | 现有,保持不动 |
| `LarkWikiDailyBackup`(新增) | 每天 06:00 | `C:\Users\27100\Documents\Notes` | 镜像同步 | 新增 |

数据流(每日):

```
schtasks 06:00 → run-daily-backup.local.cmd
  → cd 项目目录; npm run backup -- --output "C:/Users/27100/Documents/Notes" --no-date-folder --overwrite
    → lark-cli 列空间/节点 → 逐个导出 docx→md
      → 图片收割器:扫描 md → HTTP GET 图片 → 存本地 _assets → 改写链接为相对路径
    → 写 backup-manifest.json;日志追加到 daily-backup.log
```

## 4. 组件设计

### 4.1 图片收割器(核心新增组件)

**文件**:新增 `bin/lib/images.mjs`,导出异步函数 `harvestImages({ mdPath, fetchImpl })`,返回统计 `{ found, downloaded, skipped, failed }`。

**触发点**:在 `bin/lark-wiki-backup.mjs` 的 `backupSpace` 中,当 `client.exportDocument` 对 `docx`/`doc` 类型导出成功后调用。

**流程**:

1. 读取刚导出的 `.md` 全文。
2. 正则匹配:`/!\[([^\]]*)\]\((https:\/\/internal-api-drive-stream\.feishu\.cn\/[^)]+)\)/g`。
3. 对每个匹配:
   - 取 URL 的 `code` 查询参数,计算稳定 hash(sha256 前 16 位)作为文件名,保证可重入、重复图去重。
   - 目标目录:`<md 同级目录>/<DocName>_assets/`,目标文件:`<hash>.<ext>`。
   - 若目标文件已存在(镜像重跑):跳过下载,计 `skipped`。
   - 否则 `fetchImpl(url)` 下载二进制,按魔数判定扩展名:
     - `FF D8 FF` → `.jpg`
     - `89 50 4E 47` → `.png`
     - `47 49 46 38` → `.gif`
     - 其他 → `.bin`
   - 改写该处 Markdown 为:`![alt](<DocName>_assets/<hash>.<ext>)`。
4. 若有任何链接被改写,写回 `.md`。
5. 返回统计。

**依赖注入**:`fetchImpl` 默认用全局 `fetch`(Node 18+ 内置),便于单测注入 mock,避免真实网络。

**为何用每文档独立 `_assets` 目录**:避免多文档重名冲突;整个文档 + 其 `_assets` 文件夹可整体搬运,便携性好。

**不在范围**:仅处理 `docx`/`doc`(导出为 markdown)的图片;`sheet`/`bitable`/`slides`/`file` 类型不涉及 Markdown 图片收割。

### 4.2 主脚本改动

`bin/lark-wiki-backup.mjs`:

- import `harvestImages` from `./lib/images.mjs`。
- 在 `backupSpace` 中,导出成功(`exported.ok`)且 `node.obj_type` 为 `docx`/`doc` 且非 `dryRun` 时:
  - 计算 md 路径 = `path.join(targetDir, filename + ".md")`(与 `displayPath` 一致)。
  - 调用 `harvestImages({ mdPath })`。
  - 把返回的统计写入该 file 条目的 `images` 字段。
- `--dry-run` 模式跳过图片收割。
- 现有导出失败、已存在跳过的分支不变。

### 4.3 计划任务配置

**本地启动脚本** `run-daily-backup.local.cmd`(项目根目录,被 `*.local.*` 忽略):

```cmd
@echo off
set NPM_CMD=C:\Program Files\nodejs\npm.cmd
set PROJECT_DIR=D:\Projects\VSCodeProjects\feishu-local-vault
set BACKUP_DIR=C:\Users\27100\Documents\Notes
cd /d "%PROJECT_DIR%"
"%NPM_CMD%" run backup -- --output "%BACKUP_DIR%" --no-date-folder --overwrite --lark-cli-bin lark-cli >> "%BACKUP_DIR%\daily-backup.log" 2>&1
```

> 实施时按本机实际 npm 路径填写;`lark-cli` 已在 PATH。

**注册 schtasks**(一次性,PowerShell):

```powershell
schtasks /Create /TN "LarkWikiDailyBackup" /TR "\"D:\Projects\VSCodeProjects\feishu-local-vault\run-daily-backup.local.cmd\"" /SC DAILY /ST 06:00 /F
```

- `/F` 强制覆盖,便于重建。
- 日志追加写到 `C:\Users\27100\Documents\Notes\daily-backup.log`。

### 4.4 文档更新

在 `README.md`「每周自动备份」章节之后新增「每日镜像备份」章节,记录任务名 `LarkWikiDailyBackup`、目标目录、查看 / 手动触发 / 查日志命令,以及与每周快照任务的区别。

## 5. 数据与 manifest

manifest 中每个 file 条目新增可选 `images` 字段(仅 docx/doc 导出成功时存在):

```json
{
  "title": "GAN",
  "obj_type": "docx",
  "status": "exported",
  "path": "C:\\Users\\27100\\Documents\\Notes\\CV\\GAN.md",
  "images": { "found": 8, "downloaded": 8, "skipped": 0, "failed": 0 }
}
```

`backup-manifest.json` 落在 `C:\Users\27100\Documents\Notes\backup-manifest.json`(`--no-date-folder` 模式下与内容同级)。

## 6. 错误处理

- 图片下载失败**不阻断整体备份**:单张图失败计入 `images.failed` 并保留原因,继续下一张;图片处理完仍视为文档导出成功。
- HTTP 超时单张 20 秒;网络错误计入 `failed`,不抛出。
- authcode URL 过期(理论上不会发生,因为收割紧跟导出):若返回非 2xx,计 `failed`。
- manifest 已有的 `failed`/`skipped` 语义不变。

## 7. 测试策略

- `bin/lib/images.mjs` 单元测试(独立测试文件):
  - mock 一段含真实 authcode URL 的 md,断言匹配数、改写后链接、扩展名判定(用各魔数 fixture)、已存在跳过、fetch 失败计 failed。
  - `fetchImpl` 注入 mock,无真实网络。
- `tests/lark-wiki-backup.test.mjs`:扩展 `MockLarkClient` 使其导出含图片链接的 md,断言端到端 `_assets` 目录生成、链接改写、manifest `images` 字段、`--dry-run` 跳过收割。
- 手动验收:`npm run backup -- --space GAN --output ./tmp/img-verify --no-date-folder --overwrite`,确认 `_assets` 下有图片、md 链接指向本地相对路径。
- 用现有 mock 数据回归,确认无图片的文档不受影响。

## 8. 安全与一致性

- 不提交 `run-daily-backup.local.cmd`(`*.local.*` 已忽略)、日志(`*.log`)、tmp 探查产物(`tmp/`)。
- 只读飞书权限,沿用现有 scope。
- 不修改现有每周任务及其 `.cmd`,避免影响既有快照能力。

## 9. 范围外

- 不实现飞书文档到其他格式(如 PDF)的图片处理。
- 不处理飞书「示例知识库 / Wiki samples」(主脚本已过滤)。
- 不引入 MCP 扩展改动;主流程仍走 `bin/lark-wiki-backup.mjs`。
- 不实现增量同步(只删不增);`--overwrite` 覆盖已有文件,删除的远程文档不会在本地清理(超出当前范围)。
