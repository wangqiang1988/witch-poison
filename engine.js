/*
 * 女巫的毒药 · 纯规则引擎
 * 不依赖 DOM，可在浏览器与 Node.js 中直接使用。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.WitchEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function wordKey(word) {
    return String(word).trim().toLowerCase();
  }

  /** Fisher–Yates 洗牌，返回新数组，不修改入参。 */
  function shuffle(items, rng) {
    const random = typeof rng === "function" ? rng : Math.random;
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /**
   * 从词库中按年级均衡抽词。
   * - 只抽 grades 指定的年级；
   * - 同一局不出现重复单词；
   * - 优先避开 recentWords（之前几局已经用过的词）；
   * - 各年级轮流出词，保证混合难度时不会只抽到某一个年级。
   *
   * @param {Array<{w:string, ipa:string, zh:string, g:number}>} allWords
   * @param {number[]} grades
   * @param {number} count
   * @param {Iterable<string>} [recentWords]
   * @param {() => number} [rng]
   * @returns {Array}
   */
  function pickWords(allWords, grades, count, recentWords, rng) {
    const random = typeof rng === "function" ? rng : Math.random;
    const wanted = Math.max(0, Math.floor(Number(count) || 0));
    const gradeList = Array.from(new Set(grades)).filter((g) => Number.isInteger(g)).sort((a, b) => a - b);
    const recentSet =
      recentWords instanceof Set ? recentWords : new Set(Array.from(recentWords || [], wordKey));

    const queues = new Map();
    let available = 0;

    gradeList.forEach((grade) => {
      const pool = shuffle(
        allWords.filter((word) => word.g === grade),
        random
      );
      const fresh = shuffle(
        pool.filter((word) => !recentSet.has(wordKey(word.w))),
        random
      );
      const stale = shuffle(
        pool.filter((word) => recentSet.has(wordKey(word.w))),
        random
      );
      const queue = fresh.concat(stale);
      queues.set(grade, queue);
      available += queue.length;
    });

    const target = Math.min(wanted, available);
    const picked = [];
    const cursors = new Map(gradeList.map((grade) => [grade, 0]));
    const order = shuffle(gradeList, random);

    while (picked.length < target) {
      let progressed = false;
      for (let i = 0; i < order.length && picked.length < target; i += 1) {
        const grade = order[i];
        const queue = queues.get(grade);
        const cursor = cursors.get(grade);
        if (cursor < queue.length) {
          picked.push(queue[cursor]);
          cursors.set(grade, cursor + 1);
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    return picked;
  }

  /**
   * 判断当前玩家翻开某张卡会发生什么。
   * - own：这是当前玩家自己选的毒药（即使别人也选了同一张，自己仍然免疫）；
   * - poison：这是至少一位其他玩家的毒药；
   * - safe：普通安全卡。
   *
   * @param {number|string} cardId
   * @param {Array<{id:number|string, poisonCardId:number|string|null}>} players
   * @param {number|string} currentPlayerId
   * @returns {{kind:'own'|'poison'|'safe', owners:Array}}
   */
  function resolvePick(cardId, players, currentPlayerId) {
    const own = players.some(
      (player) => player.id === currentPlayerId && player.poisonCardId === cardId
    );
    const others = players
      .filter((player) => player.id !== currentPlayerId && player.poisonCardId === cardId)
      .map((player) => player.id);

    if (own) return { kind: "own", owners: others };
    if (others.length > 0) return { kind: "poison", owners: others };
    return { kind: "safe", owners: [] };
  }

  /**
   * 每局先手轮换：第 1 局 1 号位先手，第 2 局 2 号位先手，以此类推。
   * 返回按行动顺序排列的玩家下标数组。
   */
  function buildTurnOrder(playerCount, round) {
    const n = Math.max(0, Math.floor(Number(playerCount) || 0));
    if (n === 0) return [];
    const safeRound = Math.max(1, Math.floor(Number(round) || 1));
    const starter = (safeRound - 1) % n;
    return Array.from({ length: n }, (_, offset) => (starter + offset) % n);
  }

  /**
   * 有人中毒：中毒者记 1 次中毒，其余在场玩家各记 1 个胜场。
   * 返回新数组，不修改入参。
   */
  function applyPoisonScore(players, loserId) {
    return players.map((player) =>
      player.id === loserId
        ? Object.assign({}, player, { poisons: (player.poisons || 0) + 1 })
        : Object.assign({}, player, { wins: (player.wins || 0) + 1 })
    );
  }

  /** 平局：所有玩家各记 1 次平局。返回新数组。 */
  function applyDrawScore(players) {
    return players.map((player) =>
      Object.assign({}, player, { draws: (player.draws || 0) + 1 })
    );
  }

  /** 所有卡片都被翻开即本局结束（此时只可能是平局）。 */
  function isBoardCleared(cards) {
    return cards.every((card) => card.state && card.state !== "hidden");
  }

  /** 取某一局中，翻到毒药时真正“生效”的毒药主人（不含中毒者本人）。 */
  function poisonOwnersFor(players, cardId, loserId) {
    return players
      .filter((player) => player.id !== loserId && player.poisonCardId === cardId)
      .map((player) => player.id);
  }

  return {
    wordKey,
    shuffle,
    pickWords,
    resolvePick,
    buildTurnOrder,
    applyPoisonScore,
    applyDrawScore,
    isBoardCleared,
    poisonOwnersFor
  };
});
