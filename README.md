# auto-survey · 通用问卷自动填写工具

多平台问卷自动识别 + 浏览器自动化填写提交。支持**随机权重**和**配额精确补填**两种答案生成模式，可让最终提交的统计分布精确吻合目标文档。提供 **GUI（双击即用）** 和 **CLI** 两种使用方式，可打包为 `.exe`。

> ⚠️ 本工具仅供本人拥有的问卷、用于调研分析训练等合法场景的模拟数据填写。请勿用于刷量、干扰真实调研或任何违反平台规则的用途。

## 特性

- **多平台自动识别**：腾讯问卷、问卷星、金数据，以及通用启发式识别兜底；新增平台只需写一个 adapter。
- **两种答案模式**：
  - `random` 按权重随机采样（适合快速凑量）
  - `quota` 配额精确补填（目标票数 − 当前票数，精确命中最终分布）
- **GUI / CLI 双模式**：GUI 实时日志，CLI 适合脚本批处理。
- **浏览器复用**：可连接已登录的系统 Edge / Chrome（CDP），处理需要登录的统计后台。
- **可打包 exe**：`npm run build` 一键打包。

## 目录结构

```
auto-survey/
├── package.json
├── configs/
│   └── example.json          # 示例配置（腾讯问卷 14 题分布）
├── scripts/
│   └── build.js              # 打包 exe 脚本
└── src/
    ├── cli.js                # CLI 入口
    ├── gui.js                # GUI 入口（本地网页 + 实时日志）
    ├── config.js             # 配置加载与答案集构建
    ├── engine/
    │   ├── SurveyEngine.js   # 核心填写引擎（翻页/填写/校验/提交）
    │   └── answerGenerator.js# 答案生成（随机权重 / 配额补填）
    ├── browser/
    │   └── BrowserManager.js # 浏览器启动 / CDP 连接
    ├── adapters/
    │   ├── base.js           # 适配器基类 + 通用启发式识别
    │   ├── registry.js       # 平台注册与自动检测
    │   ├── wjqq.js           # 腾讯问卷
    │   ├── wenjuanxing.js    # 问卷星
    │   └── jinshuju.js       # 金数据
    └── gui/public/index.html # GUI 前端
```

## 安装

```bash
npm install
npx playwright install chromium
```

> 使用系统 Edge / Chrome 时可跳过 `playwright install`，但需在运行时指定 `--channel msedge` 或 `chrome`。

## 使用

### 方式一：GUI（推荐，双击即用）

```bash
npm start
```

会自动打开浏览器到 `http://localhost:7788`，在页面中填写问卷 URL、选项分布，点击「开始运行」即可，日志实时显示。

### 方式二：CLI

```bash
# 使用配置文件
npm run cli -- --config configs/example.json

# 命令行参数
node src/cli.js --url https://wj.qq.com/s2/xxxx/ --count 10 --mode random --multi 12,14 --dist-file configs/example.json

# 配额精确补填
node src/cli.js --config configs/quota.json

# 连接已登录的系统 Edge（需先在 Edge 开启远程调试）
node src/cli.js --config configs/example.json --attach-edge

# 列出支持的平台
node src/cli.js --list-platforms
```

## 配置格式

### random 模式（按权重随机）

```json
{
  "url": "https://wj.qq.com/s2/xxxx/",
  "adapter": "auto",
  "submit": true,
  "count": 10,
  "mode": "random",
  "multi": [12, 14],
  "dist": {
    "1": [{"text": "男", "w": 0.44}, {"text": "女", "w": 0.56}],
    "2": [{"text": "18岁以下", "w": 0.1}, {"text": "18—44岁", "w": 0.3}]
  }
}
```

- `w`：权重。单选按权重归一化采样；多选按独立概率（`w` 视为 0~1 概率）选中，至少选 1 项。
- `multi`：多选题的题号数组。

### quota 模式（配额精确补填）

当已经提交了一部分、需要把剩余份数精确补到目标分布时使用：

```json
{
  "url": "https://wj.qq.com/s2/xxxx/",
  "submit": true,
  "count": 82,
  "mode": "quota",
  "multi": [12, 14],
  "quota": {
    "target": {
      "1": {"男": 86, "女": 110}
    },
    "current": {
      "1": {"男": 53, "女": 61}
    }
  }
}
```

- `target`：最终（如 196 份）每题每选项应有的**整数票数**。
- `current`：当前后台已有的票数（从统计页读取后填入）。
- 程序会生成 `count` 份答案，使每题每选项总票数恰好等于 `target`，并做全量校验。

## 添加新平台

在 `src/adapters/` 下新建 `xxx.js`，继承 `BaseAdapter`，至少覆盖：

```js
const BaseAdapter = require('./base');
class XxxAdapter extends BaseAdapter {
  static platformName = 'xxx';
  static async detect(page) { return /your-domain\.com/i.test(page.url()); }
  // 可选覆盖 readQuestions / pickOption / dismissDialog / ... 通用实现已兜底
}
module.exports = XxxAdapter;
```

然后在 `src/adapters/registry.js` 的 `ADAPTERS` 数组中注册（放在 `GenericAdapter` 之前）。通用基类的启发式识别已能处理大多数标准 radio/checkbox 结构，多数情况下只需写 `detect`。

## 打包为 exe

```bash
npm run build
```

产物在 `dist/auto-survey.exe`。

> Playwright 浏览器二进制不打包进 exe。在新机器首次运行前执行一次：
> ```bash
> npx -y playwright install chromium
> ```
> 或设置环境变量 `PLAYWRIGHT_BROWSERS_PATH` 指向已有缓存。运行时用 `--channel msedge` 也可直接调用系统 Edge。

双击 `auto-survey.exe` 默认启动 GUI（等价于 `npm start`）。若要传 CLI 参数，在终端运行：
```bash
auto-survey.exe --config configs/example.json
```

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

`node_modules/` 和 `dist/` 已在 `.gitignore` 中排除。

## 作为 Trae Skill 使用

将本项目放在工作区后，在 `.trae/skills/auto-survey/SKILL.md`（或项目内的 `skill-template.md`）注册，即可在对话中说「帮我自动填写 xx 问卷」时触发。

## License

MIT