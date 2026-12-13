---
name: auto-survey
description: "Auto-fills and batch-submits online surveys (Tencent 腾讯问卷 / 问卷星 / 金数据 / generic) via browser automation, with weighted-random or exact-quota answer generation to match a target distribution. Invoke when the user asks to auto-fill, submit, or batch-fill a questionnaire, or to make a survey's option percentages match a document."
---

# auto-survey · 通用问卷自动填写 Skill

通过浏览器自动化批量识别、填写并提交在线问卷，支持「随机权重」与「配额精确补填」两种答案模式，可让最终统计分布精确吻合目标文档。

## 项目位置

项目代码即 `package.json` 所在目录（仓库的 `auto-survey` 子目录）。使用时按以下顺序确定项目路径 `<项目路径>`：

1. **优先用当前工作区**：若当前打开的工作区或其父目录里存在 `package.json`（且含 `auto-survey` 相关文件 / `scripts/setup.js`），直接用它。
2. 否则让用户提供本地项目路径，或先获取项目：
   ```bash
   git clone https://github.com/wuyv-first/Auto-survey.git
   cd Auto-survey
   npm run setup
   ```
- 代码入口：`src/cli.js`（命令行）、`src/gui.js`（图形界面 `npm start`）。
- 详细文档见项目内 `README.md`；示例配置见 `configs/example.json`。
- 下文所有 `<项目路径>` 均指 `package.json` 所在目录。

## 何时触发

当用户提出以下任一需求时调用本 skill：
- 「帮我自动填写并提交 xx 问卷」
- 「按这份文档的分布批量提交问卷」
- 「把问卷各选项占比凑到和文档一致」
- 「继续填写剩余份数 / 配额补填」

## 前置检查（每次调用先做）

1. 确认项目存在：`<项目路径>/package.json`。
2. 一键准备环境（首次或换机器时跑一次即可，装完无需再跑）：
   ```bash
   cd <项目路径>
   npm run setup
   ```
   它会自动完成：检查 Node ≥ 16 → 用 `npm ci` 按 `package-lock.json` 精确安装依赖（版本与作者完全一致，不漂移）→ 检测浏览器，没有 Edge/Chrome 就自动装 playwright chromium。
   - 若机器上连 Node 都没装（Windows）：让用户双击 `scripts\setup.bat`，它会用 winget 自动安装 Node LTS 后继续；macOS/Linux 用 `bash scripts/setup.sh`。
   - 只体检、不安装：`npm run setup:check`。
3. 程序启动时会自动选用「系统 Edge → Chrome → playwright 自带 chromium」，无需手动指定浏览器。

## 标准流程

### 0. 先演练，确认无误再真实提交（重要）

第一次跑务必用演练模式（不产生数据）：配置里设 `"submit": false`，或命令行加 `--no-submit`，跑 1 份：
```bash
cd <项目路径>
node src/cli.js --url <问卷URL> --count 1 --no-submit
```
看日志确认：
- 「识别到 N 道题」的 N 和题型与问卷一致；
- 每题都显示「完成」；
- **没有**红色的 `[校验] 期望…实际…` 警告。
确认无误后再把 `submit` 改 `true`、`count` 改成目标份数正式提交。

### 1. 确定答案模式

- **random（随机权重，默认）**：用户给的是百分比/比例时，把每题选项转成 `{"text": "...", "w": 比例}` 写入 `dist`。适合快速凑量。未写入 `dist` 的题会自动均匀随机。
- **quota（配额精确补填）**：用户要求「最终占比完全符合文档」且已提交了一部分时，从统计后台读取当前票数 `current`，按文档反推最终目标整数票数 `target`，用 `target - current` 生成剩余份数的精确配额。提交前程序会全量校验每题每选项票数。
- 多选题题号一般**不用手动写 `multi`**：扫描时会自动识别 checkbox；仅当自动识别错误时才在 `multi` 里手动指定。

### 2. 写配置文件

新建一个 JSON（例如 `run.json`）：

```json
{
  "url": "https://wj.qq.com/s2/xxxxx/",
  "count": 10,
  "submit": false,
  "mode": "random",
  "dist": {
    "1": [{"text": "男", "w": 0.44}, {"text": "女", "w": 0.56}]
  }
}
```

⚠️ **关键**：`dist` 里的 `text` 必须与问卷页面上显示的选项文字**完全一致**（标点、空格、全角半角）。最稳妥的做法是在浏览器里把选项文字直接复制粘贴进配置。文字不一致会报「找不到选项」。

quota 模式示例：
```json
{
  "url": "https://wj.qq.com/s2/xxxx/",
  "count": 82,
  "submit": true,
  "mode": "quota",
  "quota": {
    "target":  {"1": {"男": 86, "女": 110}},
    "current": {"1": {"男": 53, "女": 61}}
  }
}
```
注意某单选题 `target - current` 的票数之和必须等于 `count`，否则会报错。

### 3. 运行

```bash
cd <项目路径>
node src/cli.js --config run.json
```
或启动图形界面（实时日志）：
```bash
npm start
```
最简命令行（不写配置，全随机）：
```bash
node src/cli.js --url <问卷URL> --count 100
```

### 4. 验证

跑完日志会打印本批每题的票数统计。去问卷统计后台核对每道题占比；若有偏差，用 quota 模式按差额补填。

## 填空题与 AI

- 问卷**没有填空题时，程序完全不发起任何 AI 网络请求**，可离线使用。
- 填空题三种配置（在 `dist` 同题号下）：
  - 固定值：`"6": {"type": "text", "text": "张三"}`
  - 选项池随机：`"6": {"type": "text", "options": ["张三","李四"]}`
  - 留空 → 用 AI 生成（需在配置或环境变量里设 `ai.apiKey` / `OPENAI_API_KEY`；兼容 OpenAI 格式接口，改 `ai.baseURL` 即可用 DeepSeek/通义/Kimi 等）
- 有填空但未配 AI Key 时，程序自动填合理占位符（手机/邮箱/身份证/姓名等），不会中断。

## 常用 CLI 参数

```
--config <path>        配置文件
--url <url>            问卷地址
--count <n>            份数（默认 1）
--mode random|quota    模式（默认 random）
--multi "12,14"        多选题题号（通常省略，自动识别）
--adapter wjqq|wenjuanxing|jinshuju|auto   平台（默认 auto 自动识别）
--submit / --no-submit 是否真实提交（默认不提交/演练，需 --submit 才真实提交）
--headless             无头模式
--channel msedge|chrome  系统浏览器（默认 msedge）
--attach-edge          连接已开启远程调试的系统 Edge（用于需登录的统计后台）
-h, --help             帮助
```

## 连接已登录的浏览器

需要登录才能看统计/提交时：
1. 关闭所有 Edge，用调试端口启动：`msedge.exe --remote-debugging-port=9222`
2. 在该 Edge 里登录账号；
3. 运行加 `--attach-edge`。

## 注意事项

- 仅用于用户本人拥有的问卷、合法模拟数据场景；不得用于刷量或干扰真实调研。
- 腾讯问卷的「继续上次填写」弹窗、位置权限弹窗、级联/地图浮层，adapter 均已自动处理。
- 打包 exe：`cd <项目路径> && npm run build`，产物在 `dist/auto-survey.exe`。
- 平台适配器名是 `wjqq` / `wenjuanxing` / `jinshuju`，不是域名。