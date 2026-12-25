# 女巫的毒药 · Witch's Poison

[![CI & Deploy Pages](https://github.com/wangqiang1988/witch-poison/actions/workflows/deploy.yml/badge.svg)](https://github.com/wangqiang1988/witch-poison/actions/workflows/deploy.yml)

一款打开浏览器就能玩的 **2–4 人同屏英语单词小游戏**：每人偷偷选一个单词下毒，再轮流猜词；谁翻到别人的毒药，谁就出局。内置小学 1–6 年级 **480 个核心词**，带英式音标、中文释义和浏览器发音，一边心跳加速，一边把单词记牢。无任何第三方依赖。

## 现在就能玩

- 在线（GitHub Pages）：<https://wangqiang1988.github.io/witch-poison/>
- 本机：<http://localhost:4173/>
- 局域网：<http://10.255.1.98:4173/>

本机 / 局域网服务由 `server.py` 提供，监听 `0.0.0.0:4173`，只暴露本项目目录里的静态文件。推送到 `main` 分支后，GitHub Actions 会先跑规则测试与静态服务冒烟测试，再把纯静态文件发布到 GitHub Pages。

## 怎么玩

1. **设置**：选 2–4 位玩家、单词年级（1–2 / 3–4 / 5–6 / 1–6 混合）和药水卡数量（12 / 16 / 20 张），可以给每位玩家改名字。
2. **预习**：先看本局词表，英文、音标、中文都在，点小喇叭听发音。
3. **秘密下毒**：设备会依次交给每位玩家，自动弹出全屏遮挡页，其他人请回避。每人选 1 个单词当毒药。如果几个人恰好选了同一个词，这个词对选它的人都安全。
4. **轮流猜词**：先手每局轮换。轮到你时先大声读出单词，再点开一张卡：
   - 普通单词：安全，显示音标和中文并自动朗读，轮到下一位；
   - 自己的毒药：安全化解，卡片作废（忘了自己的毒药？按住“偷看我的毒药”悄悄看一眼）；
   - 别人的毒药：立刻中毒，本局结束。
5. **计分**：中毒者记 1 次中毒，其余玩家各记 1 个胜场；所有卡片翻完都没人中毒则平局。“再来一局”会保留比分并换一批新词。

> 核心规则遵循经典“女巫的毒药”：**只有翻到别人的毒药才会出局**，翻到自己的毒药是安全的。

## 功能

- **2–4 人同屏**：同一台设备轮流操作；传递遮挡页、偷看毒药按需显示，不怕旁人偷瞄。
- **480 个小学核心词**：1–6 年级各 80 词，按年级均衡抽词；每局 12 / 16 / 20 词，同局不重复，跨局优先避开最近用过的词。
- **边玩边学**：预习词表 → 翻牌揭示音标/释义 → 自动朗读 → 结算页“本局单词回顾”，把翻过和没来得及翻的词都补齐。
- **单词魔法书**：随时打开，可按年级筛选、按英文或中文搜索，480 个词都能单独听发音。
- **音效与发音**：Web Audio 合成翻牌、安全、中毒等音效；英语朗读由浏览器 Web Speech API 提供，可一键静音（静音后仍可点小喇叭单独听词）。
- **结算与系列赛**：2 人局显示获胜者；3–4 人局显示中毒者、毒药主人和本局赢家；平局单独呈现。比分跨局累计，返回设置后重置。
- **全屏与响应式**：桌面、平板、手机（实测 320 / 360 / 390 宽）都能玩；支持全屏、键盘操作、弹窗焦点循环与 `prefers-reduced-motion`。
- **本地偏好**：玩家人数、名字、年级、卡数、音效开关保存在浏览器 `localStorage`，刷新不丢（当局进度和比分不跨刷新保存）。

## 文件结构

```text
witch-poison/
├── .github/workflows/deploy.yml  # GitHub Actions：测试 + 发布 GitHub Pages
├── index.html        # 页面结构、首页插画、弹层与图标
├── styles.css        # 午夜药剂铺视觉、卡牌翻转动画与响应式
├── words.js          # 词库：480 个小学 1–6 年级单词（英文 / 音标 / 释义 / 年级）
├── engine.js         # 纯规则引擎：抽词、翻开判定、先手轮换、计分
├── app.js            # 界面渲染、状态流转、音效与发音
├── server.py         # 零依赖静态文件服务器
├── tests/
│   ├── engine.test.mjs  # Node 内置测试：词库、抽词、判定、计分（18 项）
│   └── e2e.mjs          # Playwright 端到端测试（桌面 + 移动端）
├── package.json
└── README.md
```

## 部署（GitHub Actions → GitHub Pages）

推送到 `main`、发起 PR 或手动触发 `workflow_dispatch` 都会运行 `.github/workflows/deploy.yml`：

1. **test 任务**：`node --check` 检查 JS 语法 → `node --test tests/engine.test.mjs` 跑 18 项规则测试 → 启动 `server.py` 对首页与所有静态资源做冒烟检查。
2. **deploy 任务**（仅 `main` 推送或手动触发）：把 `index.html`、`styles.css`、`words.js`、`engine.js`、`app.js` 拷贝到 `_site/`，通过官方 Pages Actions 发布。

手动触发一次部署：

```bash
gh workflow run deploy.yml -R wangqiang1988/witch-poison
```

也可以直接推送：

```bash
git add . && git commit -m "Update game" && git push origin main
```

首次使用 Pages 时，仓库 Settings → Pages → Build and deployment 的 Source 需要是 **GitHub Actions**。工作流里的 `actions/configure-pages` 已带 `enablement: true`，会自动开启 Pages；如果组织策略不允许自动开启，在页面上手动切换即可。本仓库的 Pages 已开启并部署成功。

## 启动 / 重启

只需要 Python 3.9+：

```bash
cd /home/willwang/Repositories/witch-poison
python3 server.py --port 4173
```

后台运行：

```bash
cd /home/willwang/Repositories/witch-poison
setsid nohup python3 server.py --port 4173 > server.log 2>&1 < /dev/null & echo $! > server.pid
```

停止当前服务：

```bash
kill "$(cat /home/willwang/Repositories/witch-poison/server.pid)"
```

> 无构建步骤，修改 `index.html`、`styles.css`、`words.js`、`engine.js`、`app.js` 后刷新页面即可生效（响应头已设置 `Cache-Control: no-cache`）。

## 测试

规则引擎测试（无需安装依赖）：

```bash
cd /home/willwang/Repositories/witch-poison
node --test tests/engine.test.mjs
```

端到端测试（需要本机已有 `playwright-core` 和 Chrome；先启动 4173 端口的服务）：

```bash
NODE_PATH=/path/to/node_modules node tests/e2e.mjs
```

- 可用 `BASE_URL`、`CHROME_PATH` 覆盖默认地址和浏览器路径。
- 设置 `E2E_SCREENSHOTS=1` 会把关键界面截图保存到 `tests/artifacts/`（已加入 `.gitignore`）。
- 端到端测试覆盖：设置与词库搜索、双人完整两局（下毒 → 偷看 → 安全翻牌 → 取消自己的毒药 → 中毒结算 → 新词 → 双方化解自己的毒药 → 翻完平局）、三人局与撞车毒药、弹窗焦点锁定、移动端 390×844 布局、真实触摸长按偷看与返回确认。

## 词库与发音说明

- 词库共 **480 词**，1–6 年级各 80 词；主题涵盖问候、数字、颜色、动物、食物、家庭、身体、衣物、天气、校园、星期、季节、房间、动作、运动、月份、职业、地点、交通、方位、情绪、健康、科技、国家、环保、太空等小学常见话题。
- 年级按常见小学英语教材的主题与难度**大致划分**，不同教材版本（人教版、外研版、译林版等）进度略有差异，仅作学习参考。
- 音标以英式（DJ）为主，释义取小学阶段最常见的意思。
- 发音由浏览器语音合成提供，不同系统/浏览器的音色会有差别；没有可用英语语音时，页面会给出提示，不影响游戏进行。

## 一些实现细节

- 抽词由 `engine.js` 的 `pickWords` 完成：按年级分池、Fisher–Yates 洗牌、各年级轮流出词，因此 1–6 年级混合时每次都会均衡覆盖各年级；最近用过的词排在池子后段优先避开。
- 卡片翻牌是真正的 3D 翻转：点击后卡片旋转到 90° 时替换牌面，转回正面后再弹出单词卡或进入结算。
- `words.js`、`engine.js` 采用 UMD 写法，浏览器直接挂到 `window.WITCH_WORDS` / `window.WitchEngine`，Node 里可直接 `require`。
- 弹层采用统一栈管理：自动锁定页面滚动、Tab 焦点循环、Esc 关闭（`revealModal` 需要玩家明确点击“下一位”，避免误触跳过），关闭后恢复之前的焦点。
- 传递遮挡层放在页面外层，确保 `position: fixed` 能覆盖整个视口和页头。
- 除 4xx/5xx 外的静态请求不写日志，`server.log` 只保留启动信息与真实错误。

## 已知边界

- 当前是**同一台设备轮流玩**的面对面模式，不含联机房间或账号系统。
- 刷新页面会结束当局并回到首页设置，已保存的设置（人数、名字、年级、卡数、音效）仍保留；累计比分不跨刷新保存。
- 全屏、语音朗读、音效依赖浏览器能力：部分浏览器或系统没有英语语音包，朗读会退化为无声或使用默认语音。
- 公网访问需要额外的端口映射或隧道；当前地址适用于本机与同一局域网。
