import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WORDS = require("../words.js");
const Engine = require("../engine.js");

function seededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("词库：480 个小学单词，1–6 年级各 80 个，无重复", () => {
  assert.equal(WORDS.length, 480);
  const counts = {};
  const seen = new Map();

  WORDS.forEach((item, index) => {
    counts[item.g] = (counts[item.g] || 0) + 1;
    assert.ok(item.w && typeof item.w === "string", `word #${index} missing`);
    assert.ok(item.zh && typeof item.zh === "string", `${item.w} missing zh`);
    assert.match(item.ipa, /^\/.+\/$/, `${item.w} has invalid IPA`);
    assert.ok([1, 2, 3, 4, 5, 6].includes(item.g), `${item.w} has invalid grade`);

    const key = item.w.trim().toLowerCase();
    assert.ok(!seen.has(key), `duplicate word: ${item.w} (${seen.get(key)} & ${index})`);
    seen.set(key, index);
  });

  assert.deepEqual(counts, { 1: 80, 2: 80, 3: 80, 4: 80, 5: 80, 6: 80 });
});

test("词库：每个年级都覆盖多种词性与主题，且没有空释义", () => {
  for (let grade = 1; grade <= 6; grade += 1) {
    const words = WORDS.filter((item) => item.g === grade);
    assert.equal(words.length, 80);
    assert.ok(words.some((item) => item.w.length >= 9), `grade ${grade} should include some longer words`);
    assert.ok(words.every((item) => item.zh.trim().length >= 1));
  }
  // 抽查几个关键词，确认覆盖到小学常见主题
  for (const word of ["apple", "elephant", "Monday", "weather", "supermarket", "environment"]) {
    assert.ok(WORDS.some((item) => item.w === word), `missing common word: ${word}`);
  }
});

test("抽词：数量正确、同局不重复、只抽指定年级", () => {
  const rng = seededRng(2024);
  const picked = Engine.pickWords(WORDS, [3, 4], 16, new Set(), rng);

  assert.equal(picked.length, 16);
  const keys = new Set(picked.map((item) => item.w.toLowerCase()));
  assert.equal(keys.size, 16);
  assert.ok(picked.every((item) => item.g === 3 || item.g === 4));
  assert.equal(picked.filter((item) => item.g === 3).length, 8);
  assert.equal(picked.filter((item) => item.g === 4).length, 8);
});

test("抽词：混合年级时各年级均衡出现", () => {
  const rng = seededRng(7);
  const picked = Engine.pickWords(WORDS, [1, 2, 3, 4, 5, 6], 20, new Set(), rng);
  const counts = {};
  picked.forEach((item) => {
    counts[item.g] = (counts[item.g] || 0) + 1;
  });

  assert.equal(picked.length, 20);
  assert.equal(Object.keys(counts).length, 6);
  const values = Object.values(counts);
  assert.ok(Math.max(...values) - Math.min(...values) <= 1, `unbalanced grades: ${JSON.stringify(counts)}`);
  assert.equal(new Set(picked.map((item) => item.w.toLowerCase())).size, 20);
});

test("抽词：优先避开最近几局用过的词", () => {
  const recent = WORDS.filter((item) => item.g === 1 || item.g === 2)
    .slice(0, 60)
    .map((item) => item.w.toLowerCase());
  const recentSet = new Set(recent);
  const picked = Engine.pickWords(WORDS, [1, 2], 12, recentSet, seededRng(11));

  assert.equal(picked.length, 12);
  assert.ok(picked.every((item) => !recentSet.has(item.w.toLowerCase())));
  assert.equal(new Set(picked.map((item) => item.w.toLowerCase())).size, 12);
});

test("抽词：最近词覆盖全部词库时仍能回退到旧词补齐，不重复", () => {
  const allRecent = new Set(WORDS.filter((item) => item.g === 1).map((item) => item.w.toLowerCase()));
  const picked = Engine.pickWords(WORDS, [1], 16, allRecent, seededRng(3));

  assert.equal(picked.length, 16);
  assert.equal(new Set(picked.map((item) => item.w.toLowerCase())).size, 16);
  assert.ok(picked.every((item) => item.g === 1));
});

test("抽词：词库不足时最多返回可用数量", () => {
  const picked = Engine.pickWords(WORDS, [1], 200, new Set(), seededRng(5));
  assert.equal(picked.length, 80);
  assert.equal(new Set(picked.map((item) => item.w.toLowerCase())).size, 80);
});

test("抽词：传入 Set 或数组作为 recentWords 均可", () => {
  const recent = new Set(["apple", "banana"]);
  const fromSet = Engine.pickWords(WORDS, [1], 10, recent, seededRng(9));
  const fromArray = Engine.pickWords(WORDS, [1], 10, ["APPLE", "Banana"], seededRng(9));
  assert.ok(fromSet.every((item) => item.w !== "apple" && item.w !== "banana"));
  assert.deepEqual(fromSet.map((item) => item.w), fromArray.map((item) => item.w));
});

test("翻开判定：普通安全卡、别人的毒药、自己的毒药", () => {
  const players = [
    { id: 0, poisonCardId: 3 },
    { id: 1, poisonCardId: 7 }
  ];

  assert.deepEqual(Engine.resolvePick(0, players, 0), { kind: "safe", owners: [] });
  assert.deepEqual(Engine.resolvePick(3, players, 0), { kind: "own", owners: [] });
  assert.deepEqual(Engine.resolvePick(7, players, 0), { kind: "poison", owners: [1] });
  assert.deepEqual(Engine.resolvePick(3, players, 1), { kind: "poison", owners: [0] });
  assert.deepEqual(Engine.resolvePick(7, players, 1), { kind: "own", owners: [] });
});

test("翻开判定：毒药卡 id 为 0 时不会被当成空值", () => {
  const players = [
    { id: 0, poisonCardId: 0 },
    { id: 1, poisonCardId: 5 }
  ];
  assert.deepEqual(Engine.resolvePick(0, players, 0), { kind: "own", owners: [] });
  assert.deepEqual(Engine.resolvePick(0, players, 1), { kind: "poison", owners: [0] });
});

test("翻开判定：多人撞车选到同一张毒药时，对选它的人安全，对其他人仍是毒药", () => {
  const players = [
    { id: 0, poisonCardId: 2 },
    { id: 1, poisonCardId: 2 },
    { id: 2, poisonCardId: 9 }
  ];

  assert.deepEqual(Engine.resolvePick(2, players, 0), { kind: "own", owners: [1] });
  assert.deepEqual(Engine.resolvePick(2, players, 1), { kind: "own", owners: [0] });
  assert.deepEqual(Engine.resolvePick(2, players, 2), { kind: "poison", owners: [0, 1] });
  assert.deepEqual(Engine.resolvePick(9, players, 0), { kind: "poison", owners: [2] });
});

test("翻开判定：其他人都没选这张卡时是安全的", () => {
  const players = [
    { id: 0, poisonCardId: 1 },
    { id: 1, poisonCardId: 2 },
    { id: 2, poisonCardId: null }
  ];
  assert.deepEqual(Engine.resolvePick(4, players, 2), { kind: "safe", owners: [] });
});

test("行动顺序：先手按局数轮换", () => {
  assert.deepEqual(Engine.buildTurnOrder(2, 1), [0, 1]);
  assert.deepEqual(Engine.buildTurnOrder(2, 2), [1, 0]);
  assert.deepEqual(Engine.buildTurnOrder(2, 3), [0, 1]);
  assert.deepEqual(Engine.buildTurnOrder(3, 1), [0, 1, 2]);
  assert.deepEqual(Engine.buildTurnOrder(3, 2), [1, 2, 0]);
  assert.deepEqual(Engine.buildTurnOrder(3, 4), [0, 1, 2]);
  assert.deepEqual(Engine.buildTurnOrder(4, 2), [1, 2, 3, 0]);
  assert.deepEqual(Engine.buildTurnOrder(4, 5), [0, 1, 2, 3]);
  assert.deepEqual(Engine.buildTurnOrder(0, 1), []);
});

test("计分：中毒者记 1 次中毒，其余玩家各记 1 个胜场，且不修改原数组", () => {
  const players = [
    { id: 0, name: "A", wins: 2, poisons: 0, draws: 0 },
    { id: 1, name: "B", wins: 1, poisons: 1, draws: 0 },
    { id: 2, name: "C", wins: 0, poisons: 0, draws: 1 }
  ];
  const snapshot = JSON.stringify(players);
  const next = Engine.applyPoisonScore(players, 1);

  assert.deepEqual(next.map((p) => ({ id: p.id, wins: p.wins, poisons: p.poisons, draws: p.draws })), [
    { id: 0, wins: 3, poisons: 0, draws: 0 },
    { id: 1, wins: 1, poisons: 2, draws: 0 },
    { id: 2, wins: 1, poisons: 0, draws: 1 }
  ]);
  assert.equal(JSON.stringify(players), snapshot);
  assert.notEqual(next[0], players[0]);
});

test("计分：平局时所有玩家各记 1 次平局", () => {
  const players = [
    { id: 0, wins: 1, poisons: 0, draws: 0 },
    { id: 1, wins: 0, poisons: 1, draws: 2 }
  ];
  const next = Engine.applyDrawScore(players);
  assert.deepEqual(next.map((p) => p.draws), [1, 3]);
  assert.deepEqual(players.map((p) => p.draws), [0, 2]);
});

test("毒药主人：不包含中毒者本人；多人撞车时返回所有其他主人", () => {
  const players = [
    { id: 0, poisonCardId: 4 },
    { id: 1, poisonCardId: 4 },
    { id: 2, poisonCardId: 4 }
  ];
  assert.deepEqual(Engine.poisonOwnersFor(players, 4, 2), [0, 1]);
  assert.deepEqual(Engine.poisonOwnersFor(players, 4, 0), [1, 2]);
});

test("牌面清理判定：所有卡片都离开 hidden 才算结束", () => {
  assert.equal(Engine.isBoardCleared([{ state: "hidden" }, { state: "safe" }]), false);
  assert.equal(Engine.isBoardCleared([{ state: "safe" }, { state: "own" }]), true);
  assert.equal(Engine.isBoardCleared([{ state: "poison" }, { state: "hidden" }]), false);
  assert.equal(Engine.isBoardCleared([]), true);
});

test("洗牌：返回原数组的排列且不修改原数组", () => {
  const source = [1, 2, 3, 4, 5, 6, 7, 8];
  const copy = source.slice();
  const result = Engine.shuffle(source, seededRng(42));
  assert.deepEqual(source, copy);
  assert.deepEqual(result.slice().sort((a, b) => a - b), source);
});
