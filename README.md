# auto-survey · 通用问卷自动填写工具

多平台问卷自动识别 + 浏览器自动化填写提交。支持**随机权重**和**配额精确补填**两种答案生成模式，可让最终提交的统计分布精确吻合目标文档。提供 **GUI（双击即用）** 和 **CLI** 两种使用方式，可打包为 `.exe`。

> ⚠️ 本工具仅供本人拥有的问卷、用于调研分析训练等合法场景的模拟数据填写。请勿用于刷量、干扰真实调研或任何违反平台规则的用途。

---

## 🚀 一键安装（推荐，自动装好一切软件）

下载后**先跑这一步**，它会自动完成：检查/安装 Node.js → 按 lockfile 精确安装依赖（版本不漂移）→ 检测浏览器，没有 Edge/Chrome 就自动装 playwright chromium。

- **Windows**：双击 `scripts\setup.bat`（没装 Node 也能跑，会用 winget 自动装 Node LTS）
- **macOS / Linux**：`bash scripts/setup.sh`
- 已装好 Node 时直接：`npm run setup`

装完提示「全部就绪」即可。以后不需要再装。随时体检环境：`npm run setup:check`。

> 别人克隆仓库后只要跑一次 `npm run setup`，依赖版本就和你完全一致（靠 `package-lock.json` 锁定 + `npm ci`），不会出现「我这能跑你那不能跑」的版本问题。

---

## 一分钟快速开始（零配置也能跑）

> 已按上面跑过 `npm run setup`？跳过安装，直接运行下面任一种方式。

```bash
# 首次或换机器后：一键装好 Node + 依赖 + 浏览器
npm run setup
```

然后任选一种方式运行：

```bash
# 方式 A：图形界面（推荐小白）
npm start

# 方式 B：命令行，最简用法——只给 URL 和份数
node src/cli.js --url https://wj.qq.com/s2/你的问卷ID/ --count 10
```

**只填 URL 也能完整运行**：程序会自动扫描整份问卷、识别所有题型、对选择题均匀随机、对填空题填合理占位符（或用 AI 生成，见下文）。不配置任何分布数据也能提交成功。

---

## 环境要求

| 项目 | 要求 | 说明 |
|------|------|------|
| Node.js | ≥ 16（推荐 18+） | 运行 `node -v` 确认 |
| 浏览器 | **系统 Microsoft Edge**（默认） | Win10/11 自带；如用 Chrome 运行时加 `--channel chrome` |
| 网络 | 能访问问卷网站 | 填问卷本身不需要翻墙；用 AI 才需要相应网络 |

> 首次运行会默认调用系统 Edge，**无需** `npx playwright install chromium`。只有在完全没有 Edge/Chrome 的机器上才需要安装 playwright 浏览器。

---

## 使用时你需要改的只有这些

下面是一份**典型配置**，标 ⭐ 的是每次用都要改的，其余可选：

```json
{
  "url": "https://wj.qq.com/s2/xxxxx/",
  "count": 10,
  "submit": false,
  "mode": "random",
  "multi": [12, 14],
  "dist": {
    "1": [{"text": "男", "w": 0.44}, {"text": "女", "w": 0.56}],
    "2": [{"text": "18岁以下", "w": 0.1}, {"text": "18—44岁", "w": 0.3}],
    "6": {"type": "text", "text": "测试填空内容"}
  },
  "ai": {
    "apiKey": "sk-xxxx",
    "baseURL": "https://api.openai.com/v1",
    "model": "gpt-4o-mini"
  }
}
```

### 字段速查表

| 字段 | 是否必填 | 默认值 | 含义 |
|------|---------|--------|------|
| `url` | ✅ 必填 | — | 问卷地址，支持腾讯问卷 / 问卷星 / 金数据，其它平台走通用识别 |
| `count` | ✅ 必填 | `1` | 提交份数 |
| `submit` | 建议 | `false` | `true` = 真实提交；`false`（默认）= 演练模式（填完不点提交，不产生数据）。**默认不提交，演练确认后再改 true** |
| `mode` | 可选 | `random` | `random` 按权重随机；`quota` 配额精确补填 |
| `multi` | 可选 | 自动识别 | 多选题题号数组。扫描时已能自动识别 checkbox，**一般不用填**；只有自动识别错误时才手动指定 |
| `dist` | 可选 | 均匀随机 | 选择题分布 + 填空题固定值。未列出的题会从扫描到的选项里均匀随机 |
| `adapter` | 可选 | `auto` | 平台名，一般保持 `auto` 自动识别即可 |
| `ai` | 可选 | — | 填空题 AI 生成配置。**问卷没有填空题时完全不会调用 AI** |
| `maxPages` | 可选 | `10` | 问卷最大分页数，超长问卷可调大 |
| `maxRetry` | 可选 | `3` | 单份失败重试次数 |
| `minDelay` / `maxDelay` | 可选 | `300` / `900` | 每题填写间隔毫秒，防过快 |

---

## 配置文件怎么写（最关键的部分）

把上面的 JSON 存成一个文件，例如 `my-survey.json`，然后运行：

```bash
node src/cli.js --config my-survey.json
```

### 1. 选择题分布 `dist`

```json
"dist": {
  "题号": [
    {"text": "选项文字", "w": 权重},
    {"text": "选项文字", "w": 权重}
  ]
}
```

- **`text` 必须和问卷上显示的选项文字完全一致**（包括标点、空格、全角半角）。程序是按可见文字去匹配点击的，字不对就会报错「找不到选项」。
  - 小技巧：第一次用 `submit:false` 演练，日志会打印「题X [类型] 标题（N 个选项）」，确认题号和选项数量；更稳妥是在浏览器里把选项文字复制出来粘进配置。
- **`w` 权重**：
  - 单选题：所有权重会自动归一化，比如 `0.44` 和 `0.56` 就是 44% / 56%。也可以写整数如 `44, 56`，效果一样。
  - 多选题：`w` 当作 **0~1 的独立选中概率**，每个选项各自按概率决定选不选，至少会选 1 项。例如 `"w": 0.3` 表示该选项约 30% 的概率被选中。
- **没写进 `dist` 的选择题**：程序会从扫描到的选项里**均匀随机**选一个，完全不用你操心。
- **选项文字重复**：如果问卷里有两个选项文字一模一样，工具已自动处理（按次序点不同的项），无需特殊配置。

### 2. 填空题（三种策略，按需选一种）

填空题通过 `dist` 里同题号配置，有三种写法，**优先级从上到下**：

**策略 A：所有份都填同一个固定值**（最简单）
```json
"6": {"type": "text", "text": "张三"}
```

**策略 B：从一个选项池里随机挑**（不调用 AI）
```json
"6": {"type": "text", "options": ["张三", "李四", "王五"]}
```

**策略 C：用 AI 生成自然答案**（留空即可，配好 `ai` 即可）
```json
// dist 里不写这道题，程序会自动用题干去问 AI
```

- 如果问卷**没有填空题** → 程序**完全不发起任何 AI 网络请求**，可放心离线使用。
- 如果有填空题但**没配 AI Key** → 程序会自动填合理占位符，不会中断：
  - 手机 → `13800138000`，邮箱 → `auto@example.com`，身份证 → `110101199001011234`，姓名 → `张三`，微信/QQ → `auto_user_001`，其它 → `自动填写`。

### 3. AI 配置 `ai`（可选）

```json
"ai": {
  "apiKey": "sk-xxxx",
  "baseURL": "https://api.openai.com/v1",
  "model": "gpt-4o-mini",
  "batchSize": 20
}
```

- 兼容任何 OpenAI 格式接口（OpenAI / DeepSeek / 通义千问 / Kimi / 本地 vLLM 等），改 `baseURL` 和 `model` 即可。
- 也可用环境变量：`OPENAI_API_KEY`（或 `AI_API_KEY`）、`OPENAI_BASE_URL`、`OPENAI_MODEL`。
- `batchSize`：一次 AI 请求生成多少份答案，默认 20。
- AI 只会被调用一次/批次，批量生成所有填空题的答案。

---

## 两种运行模式

### 模式一：`random` 随机权重（默认，适合快速凑量）

每题按 `dist` 里的权重独立采样。不需要先知道当前已提交多少。

```json
{ "mode": "random", "count": 50, "dist": { } }
```

### 模式二：`quota` 配额精确补填（让最终分布精确吻合目标）

当你已经提交了一部分、想把剩余份数**精确补到目标分布**时用。需要提供目标票数和当前票数：

```json
{
  "url": "https://wj.qq.com/s2/xxxx/",
  "submit": true,
  "count": 82,
  "mode": "quota",
  "quota": {
    "target":  { "1": {"男": 86, "女": 110} },
    "current": { "1": {"男": 53, "女": 61} }
  }
}
```

- `target`：最终（比如 196 份）每题每个选项应该有的**整数票数**。
- `current`：后台统计页当前已有的票数，照着填进去。
- `count`：这次要补的份数。
- 程序会生成 `count` 份答案，使每题每选项的**总票数恰好等于 target**，并做全量校验。
- 注意：单选题某题的 `target` 各选项票数之和必须等于问卷总份数；本次生成的 `target - current` 之和必须等于 `count`，否则会报错（这是为了保证分布精确）。
- `quota` 里没列出的选择题，会自动均匀随机，不影响配额题。

---

## 第一次使用的推荐流程

1. **先演练（不提交）**：默认就是演练（不产生数据），直接跑 1 份：
   ```bash
   node src/cli.js --config my-survey.json --count 1
   ```
   看日志：
   - 确认「识别到 N 道题」数量和题型对不对；
   - 确认每题都「完成」、没有「[校验] 期望…实际…」的警告；
   - 浏览器里看一眼填写效果是否正确。

2. **再正式提交**：把 `submit` 改成 `true`，`count` 改成你要的份数，正式跑。

3. **小批量验证**：第一次提交建议先跑 5~10 份，去问卷后台核对统计分布，没问题再加大量。

---

## GUI 使用（图形界面）

```bash
npm start
```

会自动打开浏览器到 `http://localhost:7788`。在页面里：

1. 填**问卷 URL**；
2. 选**平台**（默认 auto 自动识别）；
3. 填**提交份数**；
4. 选模式：「随机权重模式」或「配额精确补填模式」，在下方文本框粘贴对应的 JSON（`dist` 或 `target`/`current`）；
5. （有填空题时）填 **API Key / Base URL / 模型**；
6. **真实提交** 勾选框：第一次建议取消勾选做演练；
7. 点「开始运行」，右侧实时显示日志。

---

## CLI 全部参数

```bash
node src/cli.js --config <配置文件.json>
node src/cli.js --url <问卷URL> --count <份数>

常用选项:
  --config <path>        JSON 配置文件路径
  --url <url>            问卷地址
  --count <n>            提交份数（默认 1）
  --mode <random|quota>  答案模式（默认 random）
  --multi "12,14"        多选题题号（逗号分隔，通常可省略）
  --adapter <name>       平台：wjqq / wenjuanxing / jinshuju / auto（默认 auto）
  --submit / --no-submit 是否真实提交（默认不提交/演练，需 `--submit` 才真实提交）
  --headless             无头模式（不显示浏览器窗口，服务器上用）
  --channel <name>       系统浏览器：msedge（默认）/ chrome
  --cdp <url>            连接已打开的浏览器，如 http://localhost:9222
  --attach-edge          连接已开启远程调试的系统 Edge（用于需登录的后台）
  --list-platforms       列出支持的平台
  -h, --help             显示帮助
```

命令行参数会覆盖配置文件里的同名字段，所以可以配置文件写死 URL，命令行临时改 `--count 100`。

---

## 连接已登录的浏览器（处理需要登录的统计后台）

有些问卷需要登录才能看统计或提交。可以让工具连接你已经登录好的浏览器：

**方法：用 `--attach-edge`**

1. 先完全关闭所有 Edge 窗口，然后用远程调试端口启动 Edge：
   ```powershell
   & "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9222
   ```
2. 在这个 Edge 里登录好问卷账号；
3. 运行时加参数：
   ```bash
   node src/cli.js --config my-survey.json --attach-edge
   ```
   工具会复用这个已登录的 Edge 会话。

也可以用 `--cdp http://localhost:9222` 连接任意已开远程调试的浏览器（Chrome 同理：`chrome.exe --remote-debugging-port=9222`）。

---

## 常见问题排查

| 现象 | 原因 / 解决 |
|------|------------|
| 报错「找不到选项『xxx』」 | `dist` 里的选项文字和问卷实际显示不一致（标点/空格/全角半角）。复制问卷上的原文粘贴进去。 |
| 启动报错 `Executable doesn't exist ... chrome-headless-shell` | 机器没有 Edge。装 Edge，或改用 `--channel chrome`，或 `npx playwright install chromium`。 |
| 浏览器左上角弹「想要了解你的位置」 | 已在代码中自动授予定位权限，正常不会出现。确认用的是最新代码且通过本工具启动浏览器。 |
| 卡住不动 / 某题超时 | 看日志最后停在「填写题X」。先用 `submit:false` 复现，再定位是哪一题、什么题型。 |
| 校验警告「期望… 实际…」 | 多数是选项文字不完全一致；拉取最新代码重试。 |
| `quota` 模式报错「配额合计 ≠ count」 | 该单选题 `target - current` 的票数之和不等于你填的 `count`。核对后台当前票数是否更新。 |
| 提交很慢 | 每份之间有随机间隔（防检测），正常。份数多时耐心等或分批跑。 |
| 网络断了怎么办 | 工具会重试 `maxRetry` 次；全部失败的份数记为失败。重新运行即可，`quota` 模式记得更新 `current` 为最新后台票数。 |

---

## 打包为 exe（给没装 Node 的电脑用）

```bash
npm run build
```

产物在 `dist/auto-survey.exe`。双击默认启动 GUI（等价 `npm start`）。

> Playwright 的浏览器二进制不打包进 exe。在新机器首次运行前执行一次：
> ```bash
> npx -y playwright install chromium
> ```
> 或直接用系统 Edge（程序默认 channel 为 `msedge`）。
>
> 传 CLI 参数需在终端里运行：
> ```bash
> auto-survey.exe --config my-survey.json
> ```

---

## 上传到 GitHub

```bash
cd auto-survey
git init
git add .
git commit -m "feat: 通用问卷自动填写工具"
git branch -M main
git remote add origin https://github.com/<你的用户名>/auto-survey.git
git push -u origin main
```

`node_modules/`、`dist/` 及开发期临时脚本（`diag*.js`、`patch*.js`、`dump-*` 等）已在 `.gitignore` 中排除，不会污染仓库。

---

## 目录结构

```
auto-survey/
├── package.json
├── configs/
│   └── example.json
├── scripts/
│   └── build.js
└── src/
    ├── cli.js
    ├── gui.js
    ├── config.js
    ├── runner.js
    ├── engine/
    │   ├── SurveyEngine.js
    │   ├── answerGenerator.js
    │   └── aiTextGenerator.js
    ├── browser/
    │   └── BrowserManager.js
    ├── adapters/
    │   ├── base.js
    │   ├── registry.js
    │   ├── wjqq.js
    │   ├── wenjuanxing.js
    │   └── jinshuju.js
    └── gui/public/index.html
```

---

## 支持的题型

程序会自动识别并处理（腾讯问卷已全量适配，其它平台走通用识别）：

- **选择题**：单选、多选、下拉选择、图片单选、图片多选
- **量表题**：星级评分、NPS、费力度 CES、满意度 CSAT、普通量表
- **填空题**：单行文本、多行文本、手机号、邮箱、姓名、身份证
- **特殊题**（自动填默认值通过必填校验）：矩阵单选/多选/星级、矩阵填空、排序、文件上传、签名、地址定位、级联选择、日期时间、MaxDiff、滑动条、比重分配、表格

其中**选择题的分布可由你精确控制**；填空题可用固定值 / 选项池 / AI 生成；特殊题会自动填默认值保证能提交，一般不需要你配置。

---

## 添加新平台

在 `src/adapters/` 下新建 `xxx.js`，继承 `BaseAdapter`：

```js
const BaseAdapter = require('./base');
class XxxAdapter extends BaseAdapter {
  static platformName = 'xxx';
  static async detect(page) { return /your-domain\.com/i.test(page.url()); }
}
module.exports = XxxAdapter;
```

然后在 `src/adapters/registry.js` 的 `ADAPTERS` 数组中注册（放在 `GenericAdapter` 之前）。通用基类的启发式识别已能处理大多数标准 radio/checkbox 结构，多数情况下只需写 `detect`。

---

## License

MIT
