/*
 * 女巫的毒药 · 浏览器端端到端测试
 *
 * 运行前先启动本地服务：
 *   python3 server.py --port 4173
 * 再运行：
 *   NODE_PATH=/path/to/node_modules node tests/e2e.mjs
 * 可选环境变量：
 *   BASE_URL=http://127.0.0.1:4173/
 *   CHROME_PATH=/usr/bin/google-chrome
 *   E2E_SCREENSHOTS=1   （把关键界面截图保存到 tests/artifacts/）
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright-core"));
} catch (error) {
  console.error("找不到 playwright-core。请设置 NODE_PATH 指向已安装 playwright-core 的 node_modules 目录。");
  throw error;
}

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4173/";
const ARTIFACT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "artifacts");
const TAKE_SHOTS = process.env.E2E_SCREENSHOTS === "1";

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

async function launchBrowser() {
  const executablePath = findChrome();
  const options = { headless: true, args: ["--no-sandbox"] };
  if (executablePath) options.executablePath = executablePath;
  return chromium.launch(options);
}

async function shot(page, name) {
  if (!TAKE_SHOTS) return;
  await page.waitForTimeout(380);
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, name), fullPage: false });
}

async function visible(locator, timeout = 4000) {
  await locator.waitFor({ state: "visible", timeout });
}

async function gone(locator, timeout = 4000) {
  await locator.waitFor({ state: "hidden", timeout });
}

async function createPage(browser, viewport, options = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    isMobile: Boolean(options.mobile),
    hasTouch: Boolean(options.mobile)
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push("console: " + message.text());
  });
  page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  return { context, page, errors };
}

async function readPreviewCards(page) {
  return page.$$eval("#previewGrid .vocab-card", (cards) =>
    cards.map((card) => ({
      word: card.querySelector(".vocab-word").textContent.trim(),
      ipa: card.querySelector(".vocab-ipa").textContent.trim(),
      zh: card.querySelector(".vocab-zh").textContent.trim(),
      grade: card.querySelector(".grade-chip").textContent.trim()
    }))
  );
}

async function choosePoisonFor(page, name, cardId) {
  await visible(page.locator("#coverLayer"));
  assert.match(await page.locator("#coverLayer").innerText(), new RegExp(name));
  const box = await page.locator("#coverLayer").boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box, "cover layer should have a box");
  assert.ok(Math.abs(box.x) < 1 && Math.abs(box.y) < 1, "cover layer should start at viewport origin");
  assert.ok(Math.abs(box.width - viewport.width) < 1 && Math.abs(box.height - viewport.height) < 1, "cover layer should cover the whole viewport");
  assert.ok(await page.evaluate(() => document.body.classList.contains("no-scroll")), "body should be scroll-locked while covered");

  await page.locator("#coverBtn").click();
  await gone(page.locator("#coverLayer"));
  await page.locator(`#chooseGrid [data-action="pick-poison"][data-card-id="${cardId}"]`).click();
  assert.equal(await page.locator("#confirmPoisonBtn").isEnabled(), true);
  await page.locator("#confirmPoisonBtn").click();
}

async function awaitReveal(page) {
  await visible(page.locator("#revealModal"), 5000);
  const word = (await page.locator("#revealWord").textContent()).trim();
  const zh = (await page.locator(".reveal-zh").textContent()).trim();
  return { word, zh };
}

async function continueReveal(page) {
  await page.locator("#revealContinueBtn").click();
  await gone(page.locator("#revealModal"));
}

async function pickCard(page, cardId) {
  const card = page.locator(`#guessGrid [data-action="pick-card"][data-card-id="${cardId}"]`);
  await visible(card);
  await card.click();
}

async function testSetupAndWordbook(browser) {
  const { context, page, errors } = await createPage(browser, { width: 1440, height: 900 });
  try {
    assert.match(await page.title(), /女巫的毒药/);
    await visible(page.locator("#setupScreen"));
    assert.equal(await page.locator("#nameList .name-field").count(), 2);
    assert.equal(await page.locator("#bandControl .band-btn.is-active").getAttribute("data-band"), "all");
    assert.equal(await page.locator("#cardControl .seg-btn.is-active").getAttribute("data-cards"), "16");

    // 词库：480 词、搜索、按年级筛选
    await page.locator("#wordbookBtn").click();
    await visible(page.locator("#wordbookModal"));
    assert.ok(await page.evaluate(() => document.body.classList.contains("no-scroll")));
    assert.match(await page.locator("#wbMeta").textContent(), /480/);
    assert.equal(await page.locator("#wbList .wb-row").count(), 480);
    assert.equal(await page.locator("#wbTabs .wb-tab").count(), 1, "setup 中只有全部词库标签");

    await page.locator("#wbSearch").fill("apple");
    assert.equal(await page.locator("#wbList .wb-row").count(), 1);
    assert.equal((await page.locator("#wbList .wb-word").textContent()).trim(), "apple");
    assert.match(await page.locator("#wbList .wb-zh").textContent(), /苹果/);

    await page.locator("#wbSearch").fill("苹果");
    assert.equal(await page.locator("#wbList .wb-row").count(), 1);

    await page.locator("#wbSearch").fill("zzzzzz-not-a-word");
    await visible(page.locator("#wbList .wb-empty"));

    await page.locator("#wbSearch").fill("");
    await page.locator('#wbFilters [data-grade="1"]').click();
    assert.equal(await page.locator("#wbList .wb-row").count(), 80);
    assert.match(await page.locator("#wbMeta").textContent(), /80/);
    await page.locator('#wbFilters [data-grade="6"]').click();
    assert.equal(await page.locator("#wbList .wb-row").count(), 80);

    await page.keyboard.press("Escape");
    await gone(page.locator("#wordbookModal"));
    assert.equal(await page.evaluate(() => document.body.classList.contains("no-scroll")), false);

    // 玩法说明
    await page.locator(".rules-btn").click();
    await visible(page.locator("#rulesModal"));
    assert.match(await page.locator("#rulesModal").innerText(), /自己的毒药/);
    await page.keyboard.press("Escape");
    await gone(page.locator("#rulesModal"));

    // 人数切换会增减名字输入框
    await page.locator('#countControl [data-count="4"]').click();
    assert.equal(await page.locator("#nameList .name-field").count(), 4);
    await page.locator('#countControl [data-count="3"]').click();
    assert.equal(await page.locator("#nameList .name-field").count(), 3);
    await page.locator('#countControl [data-count="2"]').click();

    // 声音开关与本地偏好
    assert.equal(await page.locator("#soundBtn").getAttribute("aria-pressed"), "true");
    await page.locator("#soundBtn").click();
    assert.equal(await page.locator("#soundBtn").getAttribute("aria-pressed"), "false");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("witchPoison.settings.v1")));
    assert.equal(saved.soundOn, false);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator("#soundBtn").getAttribute("aria-pressed"), "false");
    await page.locator("#soundBtn").click();
    assert.equal(await page.locator("#soundBtn").getAttribute("aria-pressed"), "true");

    assert.deepEqual(errors, []);
    await shot(page, "01-home-1440.png");
    console.log("✓ 设置、词库、玩法说明与偏好保存");
  } finally {
    await context.close();
  }
}

async function testTwoPlayerSeries(browser) {
  const { context, page, errors } = await createPage(browser, { width: 1440, height: 900 });
  try {
    // 自定义名字、12 张卡、XSS 字符应按文本呈现
    await page.locator("#playerName0").fill("<b>小魔女</b>");
    await page.locator("#playerName1").fill("阿明");
    assert.equal((await page.locator('[data-name-avatar="0"]').textContent()).trim(), "<");
    await page.locator('#cardControl [data-cards="12"]').click();

    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));
    assert.equal(await page.locator("#previewRound").textContent(), "1");
    assert.equal(await page.locator("#previewCount").textContent(), "12");
    assert.equal(await page.locator("#previewGrid .vocab-card").count(), 12);
    const firstRoundCards = await readPreviewCards(page);
    assert.equal(firstRoundCards.length, 12);
    for (const card of firstRoundCards) {
      assert.ok(card.word.length > 0);
      assert.match(card.ipa, /^\/.+\/$/);
      assert.ok(card.zh.length > 0);
      assert.match(card.grade, /^[一二三四五六]年级$/);
    }
    await shot(page, "02-preview-1440.png");

    // 返回设置再开始，名字仍保留
    await page.locator('[data-action="preview-back"]').click();
    await visible(page.locator("#setupScreen"));
    assert.equal(await page.locator("#playerName0").inputValue(), "<b>小魔女</b>");
    assert.equal(await page.locator("#playerName1").inputValue(), "阿明");
    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));
    const roundCards = await readPreviewCards(page);
    assert.equal(roundCards.length, 12);

    // ── 秘密下毒：小魔女选 0 号，阿明选 1 号 ──
    await page.locator('[data-action="start-poison"]').click();
    await visible(page.locator("#coverLayer"));
    await shot(page, "03-cover-1440.png");
    await choosePoisonFor(page, "小魔女", 0);
    await choosePoisonFor(page, "阿明", 1);

    await visible(page.locator("#coverLayer"));
    assert.match(await page.locator("#coverLayer").innerText(), /毒药都封存好了/);
    assert.match(await page.locator("#coverLayer").innerText(), /本局由 <b[^>]*>小魔女<\/b> 先猜词|本局由 小魔女 先猜词/);
    await shot(page, "04-ready-1440.png");
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));

    // ── 第 1 局：猜词阶段 ──
    await visible(page.locator("#guessScreen"));
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "<b>小魔女</b>");
    assert.equal(await page.locator("#guessProgress").textContent(), "0");
    assert.equal(await page.locator("#guessTotal").textContent(), "12");
    assert.equal(await page.locator("#guessGrid .potion-card").count(), 12);
    assert.equal(await page.locator("#guessGrid .card-zh:visible").count(), 0, "未翻开的卡片不应显示中文");
    await shot(page, "05-guess-1440.png");

    // 偷看毒药：按住显示、松开隐藏
    const peek = page.locator("#turnCard [data-peek]");
    const peekBox = await peek.boundingBox();
    assert.ok(peekBox, "desktop peek button should exist");
    await page.mouse.move(peekBox.x + peekBox.width / 2, peekBox.y + peekBox.height / 2);
    await page.mouse.down();
    await visible(page.locator("#peekOverlay"), 1500);
    assert.equal((await page.locator("#peekWord").textContent()).trim(), roundCards[0].word);
    assert.match(await page.locator("#peekOwner").textContent(), /小魔女/);
    await page.mouse.up();
    await gone(page.locator("#peekOverlay"), 1500);

    // 小魔女翻到 2 号安全词
    await pickCard(page, 2);
    let reveal = await awaitReveal(page);
    assert.equal(reveal.word, roundCards[2].word);
    assert.equal(reveal.zh, roundCards[2].zh);
    assert.match(await page.locator(".reveal-kicker").textContent(), /SAFE/);
    // 翻牌弹窗打开后，Tab 焦点应被锁在弹窗内（不能被 SVG 图标或背景抢走）
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement.closest("#revealModal"))),
      true,
      "Tab 键焦点应留在翻牌弹窗中"
    );
    await shot(page, "06-reveal-1440.png");
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "阿明");
    assert.equal(await page.locator("#guessProgress").textContent(), "1");
    assert.equal(await page.locator('#guessGrid [data-card-id="2"]').getAttribute("disabled"), "");
    assert.match(await page.locator('#guessGrid [data-card-id="2"] .card-zh').textContent(), new RegExp(roundCards[2].zh));

    // 阿明点到自己的毒药：先取消，再换 3 号安全词
    await pickCard(page, 1);
    await visible(page.locator("#ownModal"));
    assert.match(await page.locator("#ownWord").innerText(), new RegExp(roundCards[1].word));
    await page.locator('[data-action="own-cancel"]').click();
    await gone(page.locator("#ownModal"));
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "阿明", "取消后仍应轮到阿明");
    assert.equal(await page.locator('#guessGrid [data-action="pick-card"][data-card-id="1"]').count(), 1);

    await pickCard(page, 3);
    reveal = await awaitReveal(page);
    assert.equal(reveal.word, roundCards[3].word);
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "<b>小魔女</b>");
    assert.equal(await page.locator("#guessProgress").textContent(), "2");

    // 小魔女点到阿明的毒药（1 号）→ 阿明获胜
    await pickCard(page, 1);
    await visible(page.locator("#resultScreen"), 6000);
    await gone(page.locator("#revealModal"));
    assert.equal((await page.locator("#resultTitle").textContent()).trim(), "阿明 获胜！");
    assert.match(await page.locator("#resultSub").textContent(), /<b>小魔女<\/b> 猜中了 阿明 的毒药/);
    assert.equal(await page.locator("#resultScores .rs-card").count(), 2);
    const scoreTexts = await page.locator("#resultScores .rs-card").allInnerTexts();
    assert.match(scoreTexts[0], /小魔女[\s\S]*本局中毒[\s\S]*0[\s\S]*1/);
    assert.match(scoreTexts[1], /阿明[\s\S]*毒药生效[\s\S]*1[\s\S]*0/);
    assert.equal(await page.locator("#resultScores strong b").count(), 0, "玩家名字中的 HTML 必须被转义");
    assert.equal((await page.locator("#resultScores strong").first().innerText()).trim(), "<b>小魔女</b>");
    assert.match(await page.locator(".result-word").innerText(), new RegExp(roundCards[1].word));
    assert.equal(await page.locator("#reviewGrid .vocab-card").count(), 12);
    assert.equal(await page.locator("#reviewGrid .vocab-card.is-poison").count(), 1);
    assert.match(await page.locator("#reviewGrid .vocab-card.is-poison").innerText(), /毒药 · 阿明/);
    assert.match(await page.locator("#reviewSub").textContent(), /3 个已翻开，9 个没来得及翻/);
    await shot(page, "07-result-1440.png");

    // 结算页打开词库：应有“本局词表”和“全部词库”两个标签
    await page.locator("#wordbookBtn").click();
    await visible(page.locator("#wordbookModal"));
    assert.equal(await page.locator("#wbTabs .wb-tab").count(), 2);
    await page.locator('#wbTabs [data-tab="round"]').click();
    assert.equal(await page.locator("#wbList .wb-row").count(), 12);
    assert.match(await page.locator("#wbList").innerText(), /毒药/);
    await page.keyboard.press("Escape");
    await gone(page.locator("#wordbookModal"));

    // ── 第 2 局：换新词、先手轮换、双方化解自己的毒药、翻完平局 ──
    await page.locator("#resultHero [data-action='next-round']").click();
    await visible(page.locator("#previewScreen"));
    assert.equal(await page.locator("#previewRound").textContent(), "2");
    const secondRoundCards = await readPreviewCards(page);
    assert.equal(secondRoundCards.length, 12);
    const firstWords = new Set(roundCards.map((card) => card.word));
    assert.equal(secondRoundCards.filter((card) => firstWords.has(card.word)).length, 0, "第 2 局应换一批没有出现过的词");

    await page.locator('[data-action="start-poison"]').click();
    await choosePoisonFor(page, "小魔女", 5);
    await choosePoisonFor(page, "阿明", 6);
    await visible(page.locator("#coverLayer"));
    assert.match(await page.locator("#coverLayer").innerText(), /本局由 阿明 先猜词/);
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));

    // 第 2 局先手是阿明
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "阿明");
    await pickCard(page, 6);
    await visible(page.locator("#ownModal"));
    await shot(page, "08-own-confirm-1440.png");
    await page.locator('[data-action="own-confirm"]').click();
    let ownReveal = await awaitReveal(page);
    assert.equal(ownReveal.word, secondRoundCards[6].word);
    assert.match(await page.locator(".reveal-kicker").textContent(), /OWN POISON/);
    assert.ok(await page.locator("#revealCard").evaluate((el) => el.classList.contains("is-own")));
    await shot(page, "09-own-reveal-1440.png");
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "<b>小魔女</b>");
    assert.ok(await page.locator('#guessGrid [data-card-id="6"]').evaluate((el) => el.classList.contains("is-own") && el.classList.contains("is-safe")));

    // 小魔女也化解自己的 5 号毒药
    await pickCard(page, 5);
    await visible(page.locator("#ownModal"));
    await page.locator('[data-action="own-confirm"]').click();
    ownReveal = await awaitReveal(page);
    assert.equal(ownReveal.word, secondRoundCards[5].word);
    assert.match(await page.locator(".reveal-kicker").textContent(), /OWN POISON/);
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "阿明");

    // 剩下 10 张全是安全卡，全部翻完 → 平局
    const safeIds = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11];
    for (let index = 0; index < safeIds.length; index += 1) {
      const id = safeIds[index];
      await pickCard(page, id);
      const info = await awaitReveal(page);
      const expected = index % 2 === 0 ? "阿明" : "<b>小魔女</b>";
      assert.equal((await page.locator("#guessTurnName").textContent()).trim(), expected, `第 ${index + 1} 张安全卡的行动玩家`);
      assert.ok(info.word.length > 0);
      if (index === safeIds.length - 1) {
        assert.match(await page.locator("#revealContinueBtn").innerText(), /所有卡片翻完，查看结果/);
        await page.locator("#revealContinueBtn").click();
        await gone(page.locator("#revealModal"));
      } else {
        await continueReveal(page);
      }
    }

    await visible(page.locator("#resultScreen"));
    assert.equal((await page.locator("#resultTitle").textContent()).trim(), "平局！");
    assert.match(await page.locator("#reviewSub").textContent(), /12 个已翻开，0 个没来得及翻/);
    assert.equal(await page.locator("#reviewGrid .vocab-card.is-poison").count(), 0);
    assert.equal(await page.locator("#reviewGrid .vocab-card.is-own").count(), 2);
    const drawScores = await page.locator("#resultScores .rs-card").allInnerTexts();
    assert.match(drawScores[0], /小魔女[\s\S]*本局平局[\s\S]*0[\s\S]*1/);
    assert.match(drawScores[1], /阿明[\s\S]*本局平局[\s\S]*1[\s\S]*0/);
    await shot(page, "10-draw-1440.png");

    // 调整设置：分数重置，名字保留
    await page.locator("#resultHero [data-action='goto-setup']").click();
    await visible(page.locator("#setupScreen"));
    assert.equal(await page.locator("#playerName0").inputValue(), "<b>小魔女</b>");
    assert.equal(await page.locator("#playerName1").inputValue(), "阿明");

    assert.deepEqual(errors, []);
    console.log("✓ 双人完整流程：下毒 → 偷看 → 翻牌 → 自己的毒药 → 中毒结算 → 换新词 → 平局 → 设置重置");
  } finally {
    await context.close();
  }
}

async function testThreePlayersAndSharedPoison(browser) {
  const { context, page, errors } = await createPage(browser, { width: 1440, height: 900 });
  try {
    // ── 3 人局：5–6 年级词库，甲猜中乙的毒药 ──
    await page.locator('#countControl [data-count="3"]').click();
    await page.locator("#playerName0").fill("甲");
    await page.locator("#playerName1").fill("乙");
    await page.locator("#playerName2").fill("丙");
    await page.locator('#bandControl [data-band="56"]').click();
    await page.locator('#cardControl [data-cards="12"]').click();
    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));

    const cards = await readPreviewCards(page);
    assert.equal(cards.length, 12);
    assert.ok(cards.every((card) => card.grade === "五年级" || card.grade === "六年级"), "5–6 年级模式只能出现五六年级词");

    await page.locator('[data-action="start-poison"]').click();
    await choosePoisonFor(page, "甲", 0);
    await choosePoisonFor(page, "乙", 1);
    await choosePoisonFor(page, "丙", 2);
    await visible(page.locator("#coverLayer"));
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));

    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "甲");
    assert.equal(await page.locator("#scoreList .score-row").count(), 3);
    await pickCard(page, 1); // 乙的毒药
    await visible(page.locator("#resultScreen"), 6000);

    assert.equal((await page.locator("#resultTitle").textContent()).trim(), "甲 中毒出局！");
    assert.match(await page.locator("#resultSub").textContent(), /甲 猜中了 乙 的毒药。乙 和 丙 成为本局赢家！/);
    const scores = await page.locator("#resultScores .rs-card").allInnerTexts();
    assert.equal(scores.length, 3);
    assert.match(scores[0], /甲[\s\S]*本局中毒[\s\S]*0[\s\S]*1/);
    assert.match(scores[1], /乙[\s\S]*毒药生效[\s\S]*1[\s\S]*0/);
    assert.match(scores[2], /丙[\s\S]*本局胜者[\s\S]*1[\s\S]*0/);
    await shot(page, "11-three-players-1440.png");

    // 从结算页直接返回首页
    await page.locator('[data-action="goto-setup"]').first().click();
    await visible(page.locator("#setupScreen"));
    assert.equal(await page.locator('#countControl .seg-btn.is-active').getAttribute("data-count"), "3");
    assert.equal(await page.locator('#bandControl .band-btn.is-active').getAttribute("data-band"), "56");

    // ── 3 人撞车：甲和乙都选 0 号，丙翻到 0 号应同时踩中两个人的毒药 ──
    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));
    await page.locator('[data-action="start-poison"]').click();
    await choosePoisonFor(page, "甲", 0);
    await choosePoisonFor(page, "乙", 0);
    await choosePoisonFor(page, "丙", 1);
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));

    await pickCard(page, 2); // 甲翻安全牌
    await awaitReveal(page);
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "乙");
    await pickCard(page, 3); // 乙翻安全牌
    await awaitReveal(page);
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "丙");

    await pickCard(page, 0); // 丙踩中甲和乙共同的毒药
    await visible(page.locator("#resultScreen"), 6000);
    assert.equal((await page.locator("#resultTitle").textContent()).trim(), "丙 中毒出局！");
    assert.match(await page.locator("#resultSub").textContent(), /丙 猜中了 甲 和 乙 的毒药。甲 和 乙 成为本局赢家！/);
    assert.match(await page.locator("#reviewGrid .vocab-card.is-poison").innerText(), /毒药 · 甲 和 乙/);
    await shot(page, "12-shared-poison-1440.png");

    assert.deepEqual(errors, []);
    console.log("✓ 三人局、5–6 年级筛选、多人撞车毒药与结算");
  } finally {
    await context.close();
  }
}

async function testMobileFlow(browser) {
  const { context, page, errors } = await createPage(browser, { width: 390, height: 844 }, { mobile: true });
  try {
    const assertNoOverflow = async (label) => {
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
      }));
      assert.ok(metrics.scrollWidth <= metrics.clientWidth, `${label} 出现横向溢出：${JSON.stringify(metrics)}`);
    };

    await assertNoOverflow("首页");
    await shot(page, "20-home-390.png");
    await page.locator('#cardControl [data-cards="12"]').click();
    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));
    await assertNoOverflow("预习页");
    await shot(page, "21-preview-390.png");

    await page.locator('[data-action="start-poison"]').click();
    await visible(page.locator("#coverLayer"));
    await shot(page, "22-cover-390.png");
    await choosePoisonFor(page, "玩家 1", 0);
    await choosePoisonFor(page, "玩家 2", 1);
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));
    await visible(page.locator("#guessScreen"));
    await assertNoOverflow("猜词页");

    // 移动端 HUD：偷看按钮可见，玩家条不换行溢出页面
    await visible(page.locator("#mobileHud [data-peek]"));
    const hud = await page.locator("#mobileHud").boundingBox();
    assert.ok(hud && hud.width <= 362, "mobile HUD should fit inside viewport");
    const chips = await page.locator("#mobileHud .mobile-player").all();
    assert.equal(chips.length, 2);
    const secondChip = await chips[1].boundingBox();
    assert.ok(secondChip && secondChip.x + secondChip.width <= 390, "两位玩家时第二个玩家条应完整显示在首屏内");
    await shot(page, "23-guess-390.png");

    // 移动端按住偷看：用真实触摸事件（CDP touchStart / touchEnd）
    const peek = page.locator("#mobileHud [data-peek]");
    const peekBox = await peek.boundingBox();
    assert.ok(peekBox);
    const cdp = await context.newCDPSession(page);
    const touchPoint = { x: peekBox.x + peekBox.width / 2, y: peekBox.y + peekBox.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchPoint] });
    await visible(page.locator("#peekOverlay"), 1500);
    assert.equal(await page.locator("#peekOverlay").getAttribute("aria-hidden"), "false");
    await shot(page, "24-peek-390.png");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await gone(page.locator("#peekOverlay"), 1500);

    // 安全翻牌
    await pickCard(page, 2);
    await awaitReveal(page);
    await assertNoOverflow("翻牌弹窗");
    await shot(page, "25-reveal-390.png");
    await continueReveal(page);
    assert.equal((await page.locator("#guessTurnName").textContent()).trim(), "玩家 2");

    // 中途点击品牌 → 确认返回 → 取消 → 再确认返回首页
    await page.locator("#brandBtn").click();
    await visible(page.locator("#confirmModal"));
    assert.match(await page.locator("#confirmModal").innerText(), /结束本局/);
    await page.locator('[data-action="confirm-cancel"]').click();
    await gone(page.locator("#confirmModal"));
    assert.equal(await page.locator("#guessScreen").isVisible(), true);

    await page.locator("#brandBtn").click();
    await visible(page.locator("#confirmModal"));
    await page.locator('[data-action="confirm-home"]').click();
    await visible(page.locator("#setupScreen"));
    assert.equal(await page.locator("#guessScreen").isVisible(), false);
    await assertNoOverflow("返回首页后");

    // 再快速走一局到结算页，检查移动端结果页不溢出
    await page.locator("#setupForm button[type=submit]").click();
    await visible(page.locator("#previewScreen"));
    await page.locator('[data-action="start-poison"]').click();
    await choosePoisonFor(page, "玩家 1", 0);
    await choosePoisonFor(page, "玩家 2", 1);
    await page.locator("#coverBtn").click();
    await gone(page.locator("#coverLayer"));
    await pickCard(page, 1); // 玩家 1 直接踩中玩家 2 的毒药
    await visible(page.locator("#resultScreen"), 6000);
    await assertNoOverflow("结算页");
    assert.equal((await page.locator("#resultTitle").textContent()).trim(), "玩家 2 获胜！");
    await shot(page, "26-result-390.png");

    assert.deepEqual(errors, []);
    console.log("✓ 移动端 390×844：布局、偷看、翻牌、返回确认与结算页无横向溢出");
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await launchBrowser();
  try {
    await testSetupAndWordbook(browser);
    await testTwoPlayerSeries(browser);
    await testThreePlayersAndSharedPoison(browser);
    await testMobileFlow(browser);
    console.log("\n全部端到端测试通过 ✅");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error("\n端到端测试失败 ❌");
  console.error(error);
  process.exitCode = 1;
});
