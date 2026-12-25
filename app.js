/*
 * 女巫的毒药 · 交互与界面
 * 依赖：words.js（WITCH_WORDS）、engine.js（WitchEngine）
 */
(function () {
  "use strict";

  const WORDS = Array.isArray(window.WITCH_WORDS) ? window.WITCH_WORDS : [];
  const Engine = window.WitchEngine;

  const GRADE_NAMES = { 1: "一年级", 2: "二年级", 3: "三年级", 4: "四年级", 5: "五年级", 6: "六年级" };
  const BAND_GRADES = {
    "12": [1, 2],
    "34": [3, 4],
    "56": [5, 6],
    all: [1, 2, 3, 4, 5, 6]
  };
  const SETTINGS_KEY = "witchPoison.settings.v1";
  const DEFAULT_NAMES = ["玩家 1", "玩家 2", "玩家 3", "玩家 4"];

  const FLIP_SWAP_MS = 200;
  const FLIP_END_MS = 420;
  const POISON_PAUSE_MS = 900;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  /* ───────────── 小工具 ───────────── */
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function icon(name, extraClass) {
    return '<svg class="icon ' + (extraClass || "") + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function wordLengthClass(word) {
    const length = String(word).length;
    if (length >= 11) return "word-xlong";
    if (length >= 9) return "word-long";
    return "";
  }

  /** 默认名字显示序号，自定义名字显示首字符。 */
  function markFor(name, index) {
    const text = String(name == null ? "" : name).trim();
    if (!text || /^玩家\s*\d+$/.test(text)) return String(index + 1);
    const chars = Array.from(text);
    return (chars[0] || String(index + 1)).toUpperCase();
  }

  function playerClass(player) {
    return "p" + (player.id + 1);
  }

  function formatNames(names) {
    const list = names.filter(Boolean);
    if (list.length <= 1) return list.join("");
    return list.slice(0, -1).join("、") + " 和 " + list[list.length - 1];
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /* ───────────── 状态 ───────────── */
  const state = {
    screen: "setup",
    config: {
      count: 2,
      names: DEFAULT_NAMES.slice(),
      band: "all",
      cardCount: 16,
      soundOn: true
    },
    round: 1,
    players: [],
    cards: [],
    recentWords: new Set(),
    chooserIndex: 0,
    selectedPoisonId: null,
    cover: null,
    turnOrder: [],
    turnPos: 0,
    lastReveal: null,
    result: null,
    ownCandidate: null,
    peekActive: false,
    busy: false,
    wb: { open: false, tab: "all", grade: "all", query: "" }
  };

  const layerStack = [];
  const layerFocus = new Map();
  let toastTimer = null;

  /* ───────────── 设置持久化 ───────────── */
  function loadSettings() {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return;
      if ([2, 3, 4].includes(data.count)) state.config.count = data.count;
      if (Array.isArray(data.names)) {
        for (let i = 0; i < 4; i += 1) {
          if (typeof data.names[i] === "string") {
            state.config.names[i] = data.names[i].slice(0, 10);
          }
        }
      }
      if (["12", "34", "56", "all"].includes(data.band)) state.config.band = data.band;
      if ([12, 16, 20].includes(data.cardCount)) state.config.cardCount = data.cardCount;
      if (typeof data.soundOn === "boolean") state.config.soundOn = data.soundOn;
    } catch (error) {
      /* localStorage 不可用时静默使用默认设置 */
    }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.config));
    } catch (error) {
      /* ignore */
    }
  }

  /* ───────────── 音效（Web Audio 合成） ───────────── */
  const Sound = {
    ctx: null,
    ensure() {
      try {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return null;
        if (!this.ctx) this.ctx = new AudioCtor();
        if (this.ctx.state === "suspended") this.ctx.resume();
        return this.ctx;
      } catch (error) {
        return null;
      }
    },
    tone(freq, delay, duration, options) {
      const ctx = this.ctx;
      if (!ctx) return;
      const opts = options || {};
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = opts.type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + duration);
      const peak = opts.gain || 0.045;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.04);
    },
    noise(delay, duration, gainValue) {
      const ctx = this.ctx;
      if (!ctx) return;
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 700;
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + delay;
      gain.gain.setValueAtTime(gainValue || 0.05, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start(t0);
    },
    play(name) {
      if (!state.config.soundOn) return;
      const ctx = this.ensure();
      if (!ctx) return;
      try {
        switch (name) {
          case "click":
            this.tone(660, 0, 0.05, { type: "sine", gain: 0.028, to: 520 });
            break;
          case "select":
            this.tone(420, 0, 0.11, { type: "sine", gain: 0.05, to: 640 });
            this.tone(640, 0.06, 0.1, { type: "sine", gain: 0.028, to: 520 });
            break;
          case "cover":
            this.tone(392, 0, 0.2, { type: "sine", gain: 0.04 });
            this.tone(523.25, 0.1, 0.28, { type: "sine", gain: 0.032 });
            break;
          case "seal":
            this.tone(220, 0, 0.2, { type: "triangle", gain: 0.08, to: 120 });
            this.tone(880, 0.09, 0.12, { type: "sine", gain: 0.032, to: 1320 });
            break;
          case "turn":
            this.tone(587.33, 0, 0.09, { type: "triangle", gain: 0.032, to: 659.25 });
            break;
          case "flip":
            this.noise(0, 0.12, 0.045);
            this.tone(320, 0, 0.08, { type: "sine", gain: 0.025, to: 480 });
            break;
          case "safe":
            [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
              this.tone(freq, i * 0.075, 0.32, { type: "triangle", gain: 0.042 });
            });
            break;
          case "poison":
            this.noise(0, 0.55, 0.085);
            this.tone(196, 0, 0.8, { type: "sawtooth", gain: 0.065, to: 55 });
            this.tone(146.83, 0.08, 0.55, { type: "square", gain: 0.024, to: 49 });
            break;
          case "win":
            [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
              this.tone(freq, i * 0.085, 0.42, { type: "triangle", gain: 0.042 });
            });
            break;
          case "draw":
            [392, 523.25, 659.25].forEach((freq, i) => {
              this.tone(freq, i * 0.11, 0.4, { type: "sine", gain: 0.04 });
            });
            break;
          case "peek":
            this.tone(700, 0, 0.08, { type: "sine", gain: 0.024, to: 900 });
            break;
          case "error":
            this.tone(180, 0, 0.13, { type: "square", gain: 0.032, to: 140 });
            break;
          default:
            break;
        }
      } catch (error) {
        /* 音效失败不影响游戏 */
      }
    }
  };

  /* ───────────── 英语发音（Web Speech API） ───────────── */
  const Speech = {
    supported:
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof window.SpeechSynthesisUtterance !== "undefined",
    voices: [],
    init() {
      if (!this.supported) return;
      this.refresh();
      try {
        window.speechSynthesis.addEventListener("voiceschanged", () => this.refresh());
      } catch (error) {
        /* 某些浏览器只支持 onvoiceschanged */
      }
    },
    refresh() {
      if (!this.supported) return;
      try {
        this.voices = window.speechSynthesis.getVoices() || [];
      } catch (error) {
        this.voices = [];
      }
    },
    pickVoice() {
      const english = this.voices.filter((voice) => /^en([-_]|$)/i.test(voice.lang || ""));
      if (!english.length) return null;
      const score = (voice) => {
        let value = 0;
        const lang = String(voice.lang || "").toLowerCase().replace("_", "-");
        if (lang === "en-gb") value += 6;
        else if (lang === "en-us") value += 4;
        if (/natural|premium|enhanced/i.test(voice.name || "")) value += 3;
        if (/google uk english female|serena|kate|daniel|sonia|libby/i.test(voice.name || "")) value += 2;
        if (voice.localService) value += 1;
        return value;
      };
      return english.slice().sort((a, b) => score(b) - score(a))[0];
    },
    speak(text) {
      if (!this.supported) return false;
      try {
        this.refresh();
        const synth = window.speechSynthesis;
        synth.cancel();
        const utterance = new window.SpeechSynthesisUtterance(String(text));
        const voice = this.pickVoice();
        utterance.lang = voice && voice.lang ? voice.lang : "en-GB";
        if (voice) utterance.voice = voice;
        utterance.rate = 0.82;
        utterance.pitch = 1;
        utterance.volume = 1;
        synth.speak(utterance);
        return true;
      } catch (error) {
        return false;
      }
    }
  };

  function speakWord(word, explicit) {
    if (!Speech.supported) {
      if (explicit) showToast("当前浏览器不支持语音朗读，可以跟着音标读一读。");
      return;
    }
    const ok = Speech.speak(word);
    if (!ok && explicit) showToast("语音朗读暂时不可用，可以跟着音标读一读。");
  }

  /* ───────────── 提示、播报与滚动锁定 ───────────── */
  function showToast(message, duration) {
    const toast = $("#toast");
    if (!toast) return;
    if (toastTimer) window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = true;
    /* 重启动画 */
    void toast.offsetWidth;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => {
      toast.hidden = true;
      toastTimer = null;
    }, duration || 2400);
  }

  function announce(message) {
    const region = $("#srAnnouncer");
    if (!region) return;
    region.textContent = "";
    window.setTimeout(() => {
      region.textContent = message;
    }, 40);
  }

  function isCoverVisible() {
    const cover = $("#coverLayer");
    return state.screen === "choose" && cover && !cover.hidden;
  }

  function syncBodyLock() {
    const locked = layerStack.length > 0 || state.peekActive || isCoverVisible();
    document.body.classList.toggle("no-scroll", Boolean(locked));
  }

  /* ───────────── 弹层管理 ───────────── */
  function getFocusable(root) {
    return $$(
      'button:not([disabled]), a[href], area[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      root
    ).filter((el) => !el.hidden && el.getClientRects().length > 0);
  }

  function openLayer(id, options) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!layerStack.includes(id)) {
      layerStack.push(id);
      layerFocus.set(id, document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }
    el.hidden = false;
    syncBodyLock();
    const opts = options || {};
    window.requestAnimationFrame(() => {
      let target = null;
      if (typeof opts.focus === "string") target = el.querySelector(opts.focus);
      else if (opts.focus instanceof HTMLElement) target = opts.focus;
      if (!target) {
        const card = el.querySelector(".modal-card");
        if (card) {
          if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");
          target = card;
        }
      }
      if (!target) {
        const focusables = getFocusable(el);
        target = focusables[0] || null;
      }
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch (error) {
          target.focus();
        }
      }
    });
  }

  function closeLayer(id) {
    const el = document.getElementById(id);
    if (!el || el.hidden) return;
    el.hidden = true;
    const index = layerStack.indexOf(id);
    if (index !== -1) layerStack.splice(index, 1);
    if (id === "wordbookModal") state.wb.open = false;
    syncBodyLock();
    const previous = layerFocus.get(id);
    layerFocus.delete(id);
    if (previous && previous.isConnected && !previous.disabled && !previous.closest("[hidden]")) {
      try {
        previous.focus({ preventScroll: true });
      } catch (error) {
        /* ignore */
      }
    }
  }

  function closeAllLayers() {
    Array.from(layerStack).reverse().forEach((id) => closeLayer(id));
  }

  function getTopLayerElement() {
    const cover = $("#coverLayer");
    if (state.screen === "choose" && cover && !cover.hidden) return cover;
    if (layerStack.length > 0) return document.getElementById(layerStack[layerStack.length - 1]);
    return null;
  }

  /* ───────────── 屏幕切换 ───────────── */
  function showScreen(name, options) {
    const opts = options || {};
    state.screen = name;
    $$(".screen").forEach((screen) => {
      screen.hidden = true;
    });
    const target = document.getElementById(name + "Screen");
    if (target) target.hidden = false;
    const cover = document.getElementById("coverLayer");
    if (cover && name !== "choose") {
      cover.hidden = true;
      cover.innerHTML = "";
    }
    if (opts.scroll !== false) window.scrollTo(0, 0);
    syncBodyLock();
  }

  /* ───────────── 设置界面 ───────────── */
  function syncSegmented(selector, datasetKey, value) {
    $$(selector).forEach((button) => {
      const active = button.dataset[datasetKey] === String(value);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function renderSetupControls() {
    syncSegmented("#countControl .seg-btn", "count", state.config.count);
    syncSegmented("#bandControl .band-btn", "band", state.config.band);
    syncSegmented("#cardControl .seg-btn", "cards", state.config.cardCount);
  }

  function renderNameInputs() {
    const list = $("#nameList");
    if (!list) return;
    const html = [];
    for (let i = 0; i < state.config.count; i += 1) {
      const name = state.config.names[i] || "";
      html.push(
        '<label class="name-field p' + (i + 1) + '" for="playerName' + i + '">' +
          '<span class="avatar" data-name-avatar="' + i + '">' + escapeHtml(markFor(name, i)) + "</span>" +
          '<input id="playerName' + i + '" data-name-input="' + i + '" type="text" maxlength="10" placeholder="玩家 ' + (i + 1) + '" value="' + escapeHtml(name) + '" aria-label="玩家 ' + (i + 1) + ' 的名字" autocomplete="off" spellcheck="false">' +
        "</label>"
      );
    }
    list.innerHTML = html.join("");
  }

  function renderSetup() {
    renderSetupControls();
    renderNameInputs();
  }

  function updateSoundButton() {
    const button = $("#soundBtn");
    if (!button) return;
    const on = Boolean(state.config.soundOn);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? "关闭音效" : "打开音效");
    button.title = on ? "音效：开" : "音效：关";
  }

  function updateFullscreenButton() {
    const button = $("#fullscreenBtn");
    if (!button) return;
    const active = Boolean(document.fullscreenElement);
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-label", active ? "退出全屏" : "全屏游戏");
    button.title = active ? "退出全屏" : "全屏游戏";
  }

  /* ───────────── 回合与抽词 ───────────── */
  function normalizeNames() {
    for (let i = 0; i < 4; i += 1) {
      const trimmed = String(state.config.names[i] || "").trim().slice(0, 10);
      state.config.names[i] = trimmed || DEFAULT_NAMES[i];
    }
  }

  function startNewGame() {
    if (!Engine || WORDS.length === 0) {
      showToast("词库加载失败，请刷新页面后重试。");
      return;
    }
    normalizeNames();
    saveSettings();
    state.round = 1;
    state.recentWords = new Set();
    state.players = [];
    for (let i = 0; i < state.config.count; i += 1) {
      state.players.push({
        id: i,
        name: state.config.names[i],
        wins: 0,
        poisons: 0,
        draws: 0,
        poisonCardId: null
      });
    }
    Sound.play("click");
    startRound();
  }

  function startRound() {
    state.busy = true;
    hidePeek();
    closeAllLayers();
    state.cover = null;
    state.selectedPoisonId = null;
    state.chooserIndex = 0;
    state.lastReveal = null;
    state.result = null;
    state.ownCandidate = null;

    const picked = Engine.pickWords(
      WORDS,
      BAND_GRADES[state.config.band] || BAND_GRADES.all,
      state.config.cardCount,
      state.recentWords
    );
    picked.forEach((item) => state.recentWords.add(Engine.wordKey(item.w)));

    state.cards = picked.map((item, index) => ({
      id: index,
      w: item.w,
      ipa: item.ipa,
      zh: item.zh,
      g: item.g,
      state: "hidden",
      revealedBy: null,
      ownerIds: []
    }));
    state.players.forEach((player) => {
      player.poisonCardId = null;
    });
    state.turnOrder = [];
    state.turnPos = 0;
    state.busy = false;

    renderPreview();
    announce("第 " + state.round + " 局，共 " + state.cards.length + " 个单词。先预习，再开始秘密下毒。");
  }

  function currentPlayer() {
    if (!state.turnOrder.length || !state.players.length) return null;
    return state.players[state.turnOrder[state.turnPos]];
  }

  /* ───────────── 词汇卡与药水卡模板 ───────────── */
  function vocabCardHtml(card, options) {
    const opts = options || {};
    const status = opts.status;
    const statusHtml = status
      ? '<span class="vocab-status ' + status.cls + '"><span class="status-dot"></span>' + escapeHtml(status.label) + "</span>"
      : "";
    return (
      '<article class="vocab-card g' + card.g + " " + (opts.modifier || "") + '">' +
        '<div class="vocab-top">' +
          '<span class="grade-chip g' + card.g + '">' + GRADE_NAMES[card.g] + "</span>" +
          '<button class="speak-btn" type="button" data-action="speak" data-say="' + escapeHtml(card.w) + '" aria-label="朗读 ' + escapeHtml(card.w) + '" title="听发音">' + icon("speaker") + "</button>" +
        "</div>" +
        '<strong class="vocab-word">' + escapeHtml(card.w) + "</strong>" +
        '<div class="vocab-body">' +
          '<span class="vocab-ipa">' + escapeHtml(card.ipa) + "</span>" +
          '<span class="vocab-zh">' + escapeHtml(card.zh) + "</span>" +
        "</div>" +
        statusHtml +
      "</article>"
    );
  }

  const FLASK_SVG =
    '<svg class="card-watermark" viewBox="0 0 40 40" aria-hidden="true">' +
      '<path d="M15 5h10v6l8 18c1.5 3.5-1 7-4.6 7H11.6C8 36 5.5 32.5 7 29l8-18V5Z" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<rect x="13" y="2.5" width="14" height="4" rx="2" fill="currentColor"/>' +
      '<path d="M11.5 25c4.5 2.5 12.5 2.5 17 0l2 4.5c-6 3-15 3-21 0l2-4.5Z" fill="currentColor" opacity=".8"/>' +
    "</svg>";

  function chooseCardHtml(card) {
    const selected = state.selectedPoisonId === card.id;
    return (
      '<button type="button" class="potion-card' + (selected ? " is-selected" : "") + '" data-action="pick-poison" data-card-id="' + card.id + '" aria-pressed="' + String(selected) + '" aria-label="选择 ' + escapeHtml(card.w) + " 作为毒药，" + escapeHtml(card.ipa) + '">' +
        '<span class="card-rune" aria-hidden="true">✦</span>' +
        '<span class="selected-badge" aria-hidden="true">' + icon("check") + "</span>" +
        FLASK_SVG +
        '<span class="card-word ' + wordLengthClass(card.w) + '">' + escapeHtml(card.w) + "</span>" +
        '<span class="card-ipa">' + escapeHtml(card.ipa) + "</span>" +
      "</button>"
    );
  }

  function revealedCardInner(card) {
    const isPoison = card.state === "poison";
    const isOwn = card.state === "own";
    const flag = isPoison ? "毒药" : isOwn ? "化解" : "安全";
    const mark = isPoison ? "skull" : isOwn ? "shield" : "leaf";
    return (
      '<span class="card-flag">' + flag + "</span>" +
      '<span class="card-mark" aria-hidden="true">' + icon(mark) + "</span>" +
      '<span class="card-word ' + wordLengthClass(card.w) + '">' + escapeHtml(card.w) + "</span>" +
      '<span class="card-ipa">' + escapeHtml(card.ipa) + "</span>" +
      '<span class="card-zh">' + escapeHtml(card.zh) + "</span>"
    );
  }

  function cardStateLabel(card) {
    if (card.state === "poison") return "毒药";
    if (card.state === "own") return "自己的毒药，已安全化解";
    if (card.state === "safe") return "安全";
    return "未翻开";
  }

  function cardAriaLabel(card) {
    return "已翻开：" + card.w + "，" + card.ipa + "，" + card.zh + "，" + cardStateLabel(card);
  }

  function guessCardHtml(card) {
    if (card.state === "hidden") {
      return (
        '<button type="button" class="potion-card" data-action="pick-card" data-card-id="' + card.id + '" aria-label="翻开 ' + escapeHtml(card.w) + "，" + escapeHtml(card.ipa) + '">' +
          '<span class="card-rune" aria-hidden="true">✦</span>' +
          FLASK_SVG +
          '<span class="card-word ' + wordLengthClass(card.w) + '">' + escapeHtml(card.w) + "</span>" +
          '<span class="card-ipa">' + escapeHtml(card.ipa) + "</span>" +
        "</button>"
      );
    }
    const classes = ["is-revealed"];
    if (card.state === "poison") classes.push("is-poison");
    else {
      classes.push("is-safe");
      if (card.state === "own") classes.push("is-own");
    }
    return (
      '<button type="button" class="potion-card ' + classes.join(" ") + '" data-card-id="' + card.id + '" disabled aria-label="' + escapeHtml(cardAriaLabel(card)) + '">' +
        revealedCardInner(card) +
      "</button>"
    );
  }

  /* ───────────── 预习页 ───────────── */
  function renderPreview() {
    $("#previewRound").textContent = String(state.round);
    $("#previewCount").textContent = String(state.cards.length);
    $("#previewGrid").innerHTML = state.cards.map((card) => vocabCardHtml(card)).join("");
    showScreen("preview");
  }

  /* ───────────── 下毒页 ───────────── */
  function coverHtml() {
    if (!state.cover) return "";
    if (state.cover.type === "handoff") {
      const player = state.players[state.chooserIndex];
      const dots = state.players
        .map((_, index) => {
          let cls = "";
          if (index < state.chooserIndex) cls = "is-done";
          else if (index === state.chooserIndex) cls = "is-current";
          return '<span class="cover-dot ' + cls + '"></span>';
        })
        .join("");
      return (
        '<div class="cover-card ' + playerClass(player) + '" role="dialog" aria-modal="true" aria-labelledby="coverTitle">' +
          '<div class="cover-icon" aria-hidden="true">' + icon("eye") + "</div>" +
          '<p class="eyebrow">SECRET MISSION · 秘密任务</p>' +
          '<h2 id="coverTitle">把设备交给 <em>' + escapeHtml(player.name) + "</em></h2>" +
          '<p class="cover-text">其他人请闭上眼睛，不许偷看哦。<br>' + escapeHtml(player.name) + " 要独自选一个单词作为毒药。</p>" +
          '<div class="cover-rule">' + icon("shield") + "<span>自己的毒药不会毒到自己 · 别人翻到它就会出局</span></div>" +
          '<div><button class="primary-btn" id="coverBtn" type="button" data-action="cover-continue">我是' + escapeHtml(player.name) + "，开始下毒" + icon("arrow-right") + "</button></div>" +
          '<div class="cover-steps" aria-hidden="true">' + dots + "</div>" +
        "</div>"
      );
    }
    const starterIndex = (state.round - 1) % state.players.length;
    const starter = state.players[starterIndex];
    return (
      '<div class="cover-card cover-ready ' + playerClass(starter) + '" role="dialog" aria-modal="true" aria-labelledby="coverTitle">' +
        '<div class="cover-icon" aria-hidden="true">' + icon("sparkle") + "</div>" +
        '<p class="eyebrow">ALL SET · 毒药已封存</p>' +
        '<h2 id="coverTitle">毒药都封存好了！</h2>' +
        '<p class="cover-text">' + state.players.length + " 位玩家都选好了自己的毒药。<br>本局由 " + '<b class="player-name ' + playerClass(starter) + '">' + escapeHtml(starter.name) + "</b> 先猜词。</p>" +
        '<div class="cover-rule">' + icon("skull") + "<span>翻到别人的毒药就出局 · 所有卡片翻完则平局</span></div>" +
        '<div><button class="primary-btn" id="coverBtn" type="button" data-action="cover-continue">揭开谜底，开始猜词' + icon("arrow-right") + "</button></div>" +
      "</div>"
    );
  }

  function renderChoose() {
    const chooser = state.players[state.chooserIndex];
    $("#chooseRound").textContent = String(state.round);
    const nameEl = $("#choosePlayerName");
    nameEl.textContent = chooser.name;
    nameEl.className = "player-name " + playerClass(chooser);
    $("#chooseGrid").innerHTML = state.cards.map(chooseCardHtml).join("");
    updateChooseSelection();

    const cover = $("#coverLayer");
    if (state.cover) {
      cover.innerHTML = coverHtml();
      cover.hidden = false;
    } else {
      cover.hidden = true;
      cover.innerHTML = "";
    }
    showScreen("choose");
    if (state.cover) {
      window.requestAnimationFrame(() => {
        const button = $("#coverBtn");
        if (button) button.focus({ preventScroll: true });
      });
    }
  }

  function updateChooseSelection() {
    const selectedId = state.selectedPoisonId;
    $$("#chooseGrid .potion-card").forEach((button) => {
      const id = Number(button.dataset.cardId);
      const selected = id === selectedId;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    const slot = $("#chosenSlot");
    const confirmButton = $("#confirmPoisonBtn");
    const card = state.cards.find((item) => item.id === selectedId);
    if (card) {
      slot.className = "chosen-slot is-filled";
      slot.innerHTML =
        '<strong class="chosen-word">' + escapeHtml(card.w) + "</strong>" +
        '<span class="chosen-meta"><span class="chosen-ipa">' + escapeHtml(card.ipa) + "</span>" +
        '<span class="grade-chip g' + card.g + '">' + GRADE_NAMES[card.g] + "</span></span>";
      confirmButton.disabled = false;
    } else {
      slot.className = "chosen-slot is-empty";
      slot.textContent = "还没有选择";
      confirmButton.disabled = true;
    }
  }

  function onCoverContinue() {
    if (!state.cover) return;
    Sound.play("click");
    if (state.cover.type === "handoff") {
      state.cover = null;
      renderChoose();
      window.requestAnimationFrame(() => {
        const firstCard = $("#chooseGrid .potion-card");
        if (firstCard) firstCard.focus({ preventScroll: true });
      });
      return;
    }
    state.cover = null;
    startGuessing();
  }

  function selectPoison(cardId) {
    if (state.screen !== "choose" || state.cover) return;
    state.selectedPoisonId = state.selectedPoisonId === cardId ? null : cardId;
    Sound.play(state.selectedPoisonId === null ? "click" : "select");
    updateChooseSelection();
  }

  function confirmPoison() {
    if (state.screen !== "choose" || state.cover) return;
    if (state.selectedPoisonId == null) return;
    const current = state.players[state.chooserIndex];
    current.poisonCardId = state.selectedPoisonId;
    Sound.play("seal");

    if (state.chooserIndex < state.players.length - 1) {
      state.chooserIndex += 1;
      state.selectedPoisonId = null;
      state.cover = { type: "handoff" };
      renderChoose();
      announce("毒药已封存。请把设备交给 " + state.players[state.chooserIndex].name + "。");
      return;
    }
    state.selectedPoisonId = null;
    state.cover = { type: "ready" };
    renderChoose();
    announce("所有毒药都封存好了。");
  }

  /* ───────────── 猜词页 ───────────── */
  function startGuessing() {
    state.turnOrder = Engine.buildTurnOrder(state.players.length, state.round);
    state.turnPos = 0;
    state.cover = null;
    state.lastReveal = null;
    state.busy = false;
    renderGuess();
    Sound.play("turn");
    const player = currentPlayer();
    announce("轮到 " + player.name + " 猜词。");
  }

  function renderGuess(options) {
    const opts = options || {};
    const current = currentPlayer();
    if (!current) return;

    $("#guessRound").textContent = String(state.round);
    const turnName = $("#guessTurnName");
    turnName.textContent = current.name;
    turnName.className = "player-name " + playerClass(current);

    const revealedCount = state.cards.filter((card) => card.state !== "hidden").length;
    $("#guessProgress").textContent = String(revealedCount);
    $("#guessTotal").textContent = String(state.cards.length);
    $("#guessGrid").innerHTML = state.cards.map(guessCardHtml).join("");

    const firstPlayer = state.players[state.turnOrder[0]];
    $("#turnCard").className = "panel turn-card " + playerClass(current);
    $("#turnCard").innerHTML =
      '<p class="side-cap">当前回合</p>' +
      '<div class="turn-current">' +
        '<span class="avatar">' + escapeHtml(markFor(current.name, current.id)) + "</span>" +
        "<div><strong>" + escapeHtml(current.name) + "</strong>" +
        "<small>第 " + (state.turnPos + 1) + " 位行动 · 本局先手 " + escapeHtml(firstPlayer.name) + "</small></div>" +
      "</div>" +
      '<button class="peek-btn" type="button" data-peek aria-label="按住偷看你的毒药，松开隐藏">' +
        icon("eye") +
        '<span class="peek-copy"><span>按住偷看我的毒药</span><small>松手即隐藏，别让别人看到</small></span>' +
      "</button>" +
      '<button class="wordlist-btn" type="button" data-action="open-wordbook">' + icon("book") + "查看本局词表</button>";

    $("#scoreList").innerHTML = state.players
      .map((player) => {
        const isCurrent = player.id === current.id;
        return (
          '<li class="score-row ' + playerClass(player) + (isCurrent ? " is-current" : "") + '">' +
            '<span class="avatar">' + escapeHtml(markFor(player.name, player.id)) + "</span>" +
            '<span class="score-name">' + escapeHtml(player.name) + (isCurrent ? '<span class="score-turn-tag">行动中</span>' : "") + "</span>" +
            '<span class="score-stats">' +
              '<span class="stat-win" title="胜场">胜场 <b>' + player.wins + "</b></span>" +
              '<span class="stat-poison" title="中毒次数">中毒 <b>' + player.poisons + "</b></span>" +
            "</span>" +
          "</li>"
        );
      })
      .join("");

    $("#mobileHud").innerHTML =
      '<button class="peek-btn" type="button" data-peek aria-label="按住偷看你的毒药，松开隐藏">' + icon("eye") + "<span>按住看毒药</span></button>" +
      '<div class="mobile-players">' +
        state.players
          .map(
            (player) =>
              '<span class="mobile-player ' + playerClass(player) + (player.id === current.id ? " is-current" : "") + '">' +
                "<span>" + escapeHtml(player.name) + "</span>" +
                "<span>胜<b>" + player.wins + "</b> · 毒<b>" + player.poisons + "</b></span>" +
              "</span>"
          )
          .join("") +
      "</div>";

    showScreen("guess", { scroll: opts.scroll !== false });
  }

  function beginReveal(cardId, outcome) {
    const card = state.cards[cardId];
    const current = currentPlayer();
    const el = $('#guessGrid .potion-card[data-card-id="' + cardId + '"]');
    if (!card || !current || !el) {
      state.busy = false;
      return;
    }

    state.busy = true;
    el.classList.add("is-flipping");
    el.disabled = true;
    Sound.play("flip");

    window.setTimeout(() => {
      /* 翻到一半时替换牌面，形成真正的翻牌效果 */
      card.revealedBy = current.id;
      card.ownerIds = outcome.owners.slice();
      card.state = outcome.kind === "poison" ? "poison" : outcome.kind === "own" ? "own" : "safe";
      if (!el.isConnected) return;
      el.classList.add("is-revealed");
      if (outcome.kind === "poison") {
        el.classList.add("is-poison");
      } else {
        el.classList.add("is-safe");
        if (outcome.kind === "own") el.classList.add("is-own");
      }
      el.innerHTML = revealedCardInner(card);
      el.setAttribute("aria-label", cardAriaLabel(card));
    }, FLIP_SWAP_MS);

    window.setTimeout(() => {
      if (el.isConnected) el.classList.remove("is-flipping");

      if (outcome.kind === "poison") {
        if (el.isConnected) el.classList.add("is-shaking");
        Sound.play("poison");
        window.setTimeout(() => finishPoison(cardId, outcome, current), POISON_PAUSE_MS);
        return;
      }

      Sound.play("safe");
      state.lastReveal = {
        cardId: cardId,
        kind: outcome.kind,
        playerId: current.id,
        allRevealed: Engine.isBoardCleared(state.cards)
      };
      openRevealModal();
      if (state.config.soundOn) speakWord(card.w, false);
    }, FLIP_END_MS);
  }

  function pickGuessCard(cardId) {
    if (state.screen !== "guess" || state.busy) return;
    if (layerStack.length > 0) return;
    const card = state.cards[cardId];
    const current = currentPlayer();
    if (!card || !current || card.state !== "hidden") return;

    const outcome = Engine.resolvePick(cardId, state.players, current.id);
    if (outcome.kind === "own") {
      openOwnModal(card, outcome);
      return;
    }
    beginReveal(cardId, outcome);
  }

  function openOwnModal(card, outcome) {
    state.ownCandidate = { cardId: card.id, outcome: outcome };
    state.busy = true;
    $("#ownWord").innerHTML =
      "<strong>" + escapeHtml(card.w) + "</strong>" +
      "<span>" + escapeHtml(card.ipa) + "</span>" +
      "<b>" + escapeHtml(card.zh) + "</b>";
    openLayer("ownModal", { focus: ".ghost-btn" });
  }

  function cancelOwnModal() {
    state.ownCandidate = null;
    state.busy = false;
    closeLayer("ownModal");
  }

  function confirmOwnPoison() {
    const candidate = state.ownCandidate;
    if (!candidate) return;
    state.ownCandidate = null;
    closeLayer("ownModal");
    beginReveal(candidate.cardId, candidate.outcome);
  }

  function openRevealModal() {
    const info = state.lastReveal;
    if (!info) return;
    const card = state.cards[info.cardId];
    const current = state.players[info.playerId];
    const total = state.cards.length;
    const revealedCount = state.cards.filter((item) => item.state !== "hidden").length;
    const nextPlayer = state.players[state.turnOrder[(state.turnPos + 1) % state.turnOrder.length]];
    const isOwn = info.kind === "own";

    const cardEl = $("#revealCard");
    if (cardEl) cardEl.classList.toggle("is-own", isOwn);

    const badgeIcon = isOwn ? "shield" : "leaf";
    const kicker = isOwn ? "OWN POISON · 自己的毒药" : "SAFE · 安全单词";
    const note = isOwn
      ? "这是你自己的毒药，不会毒到自己。这张卡已经安全化解，别人也错过了它。"
      : "安全！把这个单词和它的意思一起记进魔法书里。";
    const tag = isOwn
      ? '<span class="tag tag-gold">已安全化解</span>'
      : '<span class="tag tag-mint">已收入本局词表</span>';
    const buttonLabel = info.allRevealed ? "所有卡片翻完，查看结果" : "记住了，下一位";
    const progressText = info.allRevealed
      ? "已翻开 " + revealedCount + " / " + total + " · 所有药水都喝完了"
      : "已翻开 " + revealedCount + " / " + total + " · 下一位：" + nextPlayer.name;

    $("#revealContent").innerHTML =
      '<div class="reveal-badge" aria-hidden="true">' + icon(badgeIcon) + "</div>" +
      '<p class="reveal-kicker">' + kicker + "</p>" +
      '<h2 class="reveal-word" id="revealWord">' + escapeHtml(card.w) + "</h2>" +
      '<div class="reveal-ipa-row"><span class="reveal-ipa">' + escapeHtml(card.ipa) + "</span>" +
        '<button class="speak-btn" type="button" data-action="speak" data-say="' + escapeHtml(card.w) + '" aria-label="朗读 ' + escapeHtml(card.w) + '" title="再听一遍">' + icon("speaker") + "</button></div>" +
      '<div class="reveal-zh">' + escapeHtml(card.zh) + "</div>" +
      '<div class="reveal-tags"><span class="grade-chip g' + card.g + '">' + GRADE_NAMES[card.g] + "</span>" + tag + "</div>" +
      '<p class="reveal-note">' + note + "</p>" +
      '<button class="primary-btn" type="button" data-action="reveal-continue" id="revealContinueBtn">' + buttonLabel + " " + icon("arrow-right") + "</button>" +
      '<p class="reveal-progress">' + escapeHtml(progressText) + "</p>";

    openLayer("revealModal", { focus: "#revealContinueBtn" });
    announce(current.name + " 翻开了 " + card.w + "，" + (isOwn ? "这是自己的毒药，安全化解。" : "安全。") + card.zh + "。");
  }

  function continueReveal() {
    const info = state.lastReveal;
    if (!info) return;
    state.lastReveal = null;
    closeLayer("revealModal");
    state.busy = false;
    Sound.play("click");

    if (info.allRevealed) {
      finishDraw();
      return;
    }
    state.turnPos = (state.turnPos + 1) % state.turnOrder.length;
    renderGuess({ scroll: false });
    Sound.play("turn");
    const player = currentPlayer();
    announce("轮到 " + player.name + " 猜词。");
  }

  function finishPoison(cardId, outcome, loser) {
    state.players = Engine.applyPoisonScore(state.players, loser.id);
    state.result = {
      type: "poison",
      loserId: loser.id,
      ownerIds: outcome.owners.slice(),
      cardId: cardId,
      winnerIds: state.players.filter((player) => player.id !== loser.id).map((player) => player.id)
    };
    state.lastReveal = null;
    state.busy = false;
    state.cover = null;
    hidePeek();
    renderResult();
    announce("第 " + state.round + " 局结束。" + loser.name + " 猜中了毒药，本局结束。");
  }

  function finishDraw() {
    state.players = Engine.applyDrawScore(state.players);
    state.result = { type: "draw" };
    state.lastReveal = null;
    state.busy = false;
    hidePeek();
    renderResult();
    Sound.play("draw");
    announce("第 " + state.round + " 局平局！所有卡片都被安全翻开，没有人中毒。");
  }

  /* ───────────── 结算页 ───────────── */
  function renderResult() {
    const result = state.result;
    if (!result) return;
    const hero = $("#resultHero");
    const total = state.cards.length;
    const revealedCount = state.cards.filter((card) => card.state !== "hidden").length;

    if (result.type === "poison") {
      const loser = state.players.find((player) => player.id === result.loserId);
      const owners = result.ownerIds.map((id) => state.players.find((player) => player.id === id)).filter(Boolean);
      const winners = state.players.filter((player) => player.id !== result.loserId);
      const card = state.cards[result.cardId];
      const ownerNames = formatNames(owners.map((player) => player.name));
      const winnerNames = formatNames(winners.map((player) => player.name));
      const isTwo = state.players.length === 2;

      let heroClass = "type-poison";
      let emblem = "skull";
      let titleHtml = "";
      let subHtml = "";

      if (isTwo) {
        const winner = winners[0];
        heroClass = "type-win";
        emblem = "trophy";
        titleHtml = '<span class="player-name ' + playerClass(winner) + '">' + escapeHtml(winner.name) + "</span> 获胜！";
        subHtml = escapeHtml(loser.name) + " 猜中了 " + escapeHtml(winner.name) + " 的毒药。别灰心，记住这个单词，下一局躲开它！";
      } else {
        titleHtml = '<span class="player-name ' + playerClass(loser) + '">' + escapeHtml(loser.name) + "</span> 中毒出局！";
        subHtml = escapeHtml(loser.name) + " 猜中了 " + escapeHtml(ownerNames) + " 的毒药。" + escapeHtml(winnerNames) + " 成为本局赢家！";
      }

      const wordBlock =
        '<div class="result-word" aria-label="本局毒药词">' +
          '<span class="rw-label">毒药词</span>' +
          "<strong>" + escapeHtml(card.w) + "</strong>" +
          '<span class="ripa">' + escapeHtml(card.ipa) + "</span>" +
          '<span class="rzh">' + escapeHtml(card.zh) + "</span>" +
          '<button class="speak-btn" type="button" data-action="speak" data-say="' + escapeHtml(card.w) + '" aria-label="朗读 ' + escapeHtml(card.w) + '" title="听发音">' + icon("speaker") + "</button>" +
        "</div>";

      hero.className = "result-hero " + heroClass;
      hero.innerHTML =
        '<div class="result-emblem" aria-hidden="true">' + icon(emblem) + "</div>" +
        '<p class="eyebrow">ROUND ' + state.round + " · 本局结束</p>" +
        '<h2 id="resultTitle">' + titleHtml + "</h2>" +
        '<p class="result-sub" id="resultSub">' + subHtml + "</p>" +
        wordBlock +
        '<div class="result-actions">' +
          '<button class="primary-btn" type="button" data-action="next-round">再来一局，换一批新词' + icon("refresh") + "</button>" +
          '<button class="ghost-btn" type="button" data-action="goto-setup">调整设置</button>' +
        "</div>";
    } else {
      hero.className = "result-hero type-draw";
      hero.innerHTML =
        '<div class="result-emblem" aria-hidden="true">' + icon("star") + "</div>" +
        '<p class="eyebrow">ROUND ' + state.round + " · 本局结束</p>" +
        '<h2 id="resultTitle">平局！</h2>' +
        '<p class="result-sub" id="resultSub">所有 ' + total + " 张药水卡都被安全翻开了，没有人中毒。大家的运气和记忆力一样好！</p>" +
        '<div class="result-actions">' +
          '<button class="primary-btn" type="button" data-action="next-round">再来一局，换一批新词' + icon("refresh") + "</button>" +
          '<button class="ghost-btn" type="button" data-action="goto-setup">调整设置</button>' +
        "</div>";
    }

    $("#resultScores").innerHTML = state.players
      .map((player) => {
        let cardClass = "";
        let badgeClass = "badge-draw";
        let badgeText = "本局平局";
        if (result.type === "poison") {
          if (player.id === result.loserId) {
            cardClass = "is-loser";
            badgeClass = "badge-loser";
            badgeText = "本局中毒";
          } else if (result.ownerIds.includes(player.id)) {
            cardClass = "is-winner";
            badgeClass = "badge-poison";
            badgeText = "毒药生效";
          } else {
            cardClass = "is-winner";
            badgeClass = "badge-win";
            badgeText = "本局胜者";
          }
        }
        return (
          '<div class="rs-card ' + playerClass(player) + " " + cardClass + '">' +
            '<span class="avatar">' + escapeHtml(markFor(player.name, player.id)) + "</span>" +
            '<div class="rs-info"><strong>' + escapeHtml(player.name) + '</strong><span class="rs-badge ' + badgeClass + '">' + badgeText + "</span></div>" +
            '<div class="rs-stats">' +
              '<div class="rs-stat"><small>胜场</small><b>' + player.wins + "</b></div>" +
              '<div class="rs-stat poison"><small>中毒</small><b>' + player.poisons + "</b></div>" +
            "</div>" +
          "</div>"
        );
      })
      .join("");

    $("#reviewGrid").innerHTML = state.cards
      .map((card) => {
        let status;
        let modifier = "";
        if (card.state === "poison") {
          const ownerNames = card.ownerIds
            .map((id) => state.players.find((player) => player.id === id))
            .filter(Boolean)
            .map((player) => player.name);
          status = {
            label: ownerNames.length ? "毒药 · " + formatNames(ownerNames) : "毒药",
            cls: "st-poison"
          };
          modifier = "is-poison";
        } else if (card.state === "own") {
          status = { label: "自己的毒药 · 已化解", cls: "st-own" };
          modifier = "is-own";
        } else if (card.state === "safe") {
          status = { label: "安全翻开", cls: "st-safe" };
          modifier = "is-safe is-seen";
        } else {
          status = { label: "未翻开", cls: "st-unseen" };
          modifier = "is-unseen";
        }
        return vocabCardHtml(card, { status: status, modifier: modifier });
      })
      .join("");

    const unseenCount = total - revealedCount;
    $("#reviewSub").textContent =
      "这一局共 " + total + " 个单词：" + revealedCount + " 个已翻开，" + unseenCount + " 个没来得及翻。点小喇叭再听一遍，把没记住的词补齐。";

    showScreen("result");

    if (result.type === "poison") {
      window.setTimeout(() => {
        if (state.screen === "result") Sound.play("win");
      }, 420);
    }
  }

  function nextRound() {
    if (state.busy) return;
    Sound.play("click");
    state.round += 1;
    startRound();
  }

  function gotoSetup() {
    closeAllLayers();
    hidePeek();
    state.busy = false;
    state.players = [];
    state.cards = [];
    state.round = 1;
    state.result = null;
    state.lastReveal = null;
    state.ownCandidate = null;
    state.cover = null;
    state.selectedPoisonId = null;
    state.turnOrder = [];
    state.turnPos = 0;
    state.recentWords = new Set();
    renderSetup();
    showScreen("setup");
  }

  function handleBrandHome() {
    if (state.screen === "setup") {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      return;
    }
    if (state.screen === "preview" || state.screen === "result") {
      gotoSetup();
      return;
    }
    if (state.busy) return;
    openLayer("confirmModal", { focus: ".ghost-btn" });
  }

  /* ───────────── 偷看毒药 ───────────── */
  function canPeek() {
    return (
      state.screen === "guess" &&
      !state.busy &&
      !state.lastReveal &&
      layerStack.length === 0 &&
      state.turnOrder.length > 0
    );
  }

  function showPeek() {
    if (!canPeek()) return;
    const current = currentPlayer();
    if (!current) return;
    const card = state.cards[current.poisonCardId];
    if (!card) return;

    $("#peekOwner").textContent = current.name + " 的毒药";
    $("#peekWord").textContent = card.w;
    $("#peekIpa").textContent = card.ipa;
    $("#peekZh").textContent = card.zh;
    const overlay = $("#peekOverlay");
    overlay.hidden = false;
    overlay.setAttribute("aria-hidden", "false");
    state.peekActive = true;
    $$("[data-peek]").forEach((button) => button.classList.add("is-peeking"));
    Sound.play("peek");
    syncBodyLock();
  }

  function hidePeek() {
    if (!state.peekActive) return;
    state.peekActive = false;
    const overlay = $("#peekOverlay");
    if (overlay) {
      overlay.hidden = true;
      overlay.setAttribute("aria-hidden", "true");
    }
    $$("[data-peek]").forEach((button) => button.classList.remove("is-peeking"));
    syncBodyLock();
  }

  /* ───────────── 单词魔法书 ───────────── */
  function openWordbook() {
    state.wb.open = true;
    state.wb.tab = state.screen === "choose" || state.screen === "guess" ? "round" : "all";
    state.wb.grade = "all";
    state.wb.query = "";
    const search = $("#wbSearch");
    if (search) search.value = "";
    renderWordbook();
    openLayer("wordbookModal", { focus: ".wb-tab.is-active" });
  }

  function closeWordbook() {
    closeLayer("wordbookModal");
  }

  function roundWordStatus(card) {
    if (card.state === "poison") return { label: "毒药", cls: "st-poison" };
    if (card.state === "own") return { label: "已化解", cls: "st-own" };
    if (card.state === "safe") return { label: "安全", cls: "st-safe" };
    return { label: "未翻开", cls: "st-unseen" };
  }

  function renderWordbook() {
    const roundAvailable = state.cards.length > 0 && state.screen !== "setup";
    if (!roundAvailable) state.wb.tab = "all";
    if (state.wb.tab === "round" && !roundAvailable) state.wb.tab = "all";

    const tabs = [];
    if (roundAvailable) tabs.push({ id: "round", label: "本局词表 · " + state.cards.length });
    tabs.push({ id: "all", label: "全部词库 · " + WORDS.length });

    $("#wbTabs").innerHTML = tabs
      .map(
        (tab) =>
          '<button class="wb-tab' + (state.wb.tab === tab.id ? " is-active" : "") + '" type="button" role="tab" aria-selected="' + String(state.wb.tab === tab.id) + '" data-action="wb-tab" data-tab="' + tab.id + '">' + tab.label + "</button>"
      )
      .join("");

    const filters = [{ value: "all", label: "全部年级" }].concat(
      [1, 2, 3, 4, 5, 6].map((grade) => ({ value: String(grade), label: GRADE_NAMES[grade] }))
    );
    $("#wbFilters").innerHTML = filters
      .map(
        (filter) =>
          '<button class="wb-filter' + (state.wb.grade === filter.value ? " is-active" : "") + '" type="button" data-action="wb-grade" data-grade="' + filter.value + '" aria-pressed="' + String(state.wb.grade === filter.value) + '">' + filter.label + "</button>"
      )
      .join("");

    const isRound = state.wb.tab === "round" && roundAvailable;
    $("#wbTools").hidden = isRound;
    renderWordbookList();
  }

  function renderWordbookList() {
    const roundAvailable = state.cards.length > 0 && state.screen !== "setup";
    const isRound = state.wb.tab === "round" && roundAvailable;
    const list = $("#wbList");
    const meta = $("#wbMeta");
    if (!list || !meta) return;

    if (isRound) {
      const revealedCount = state.cards.filter((card) => card.state !== "hidden").length;
      meta.textContent = "本局共 " + state.cards.length + " 个单词，已翻开 " + revealedCount + " 个。点小喇叭可以听发音。";
      list.innerHTML = state.cards
        .map((card) => {
          const status = roundWordStatus(card);
          return (
            '<div class="wb-row g' + card.g + (card.state === "poison" ? " is-poison" : "") + '">' +
              '<div class="wb-main"><div class="wb-word-line"><span class="wb-word">' + escapeHtml(card.w) + '</span><span class="wb-ipa">' + escapeHtml(card.ipa) + "</span></div>" +
              '<span class="wb-zh">' + escapeHtml(card.zh) + "</span></div>" +
              '<span class="wb-grade g' + card.g + '">' + GRADE_NAMES[card.g] + "</span>" +
              '<span class="wb-status ' + status.cls + '">' + escapeHtml(status.label) + "</span>" +
              '<button class="speak-btn" type="button" data-action="speak" data-say="' + escapeHtml(card.w) + '" aria-label="朗读 ' + escapeHtml(card.w) + '">' + icon("speaker") + "</button>" +
            "</div>"
          );
        })
        .join("");
      return;
    }

    const query = state.wb.query.trim().toLowerCase();
    const grade = state.wb.grade;
    const filtered = WORDS.filter((item) => {
      if (grade !== "all" && item.g !== Number(grade)) return false;
      if (!query) return true;
      return item.w.toLowerCase().includes(query) || item.zh.toLowerCase().includes(query);
    });

    meta.textContent =
      query || grade !== "all"
        ? "找到 " + filtered.length + " 个单词"
        : "词库共 " + WORDS.length + " 个单词，按 1–6 年级均衡分组。";

    if (!filtered.length) {
      list.innerHTML = '<div class="wb-empty">没有找到匹配的单词。<br>换个关键词，或切换年级试试看。</div>';
      return;
    }

    list.innerHTML = filtered
      .map(
        (item) =>
          '<div class="wb-row g' + item.g + '">' +
            '<div class="wb-main"><div class="wb-word-line"><span class="wb-word">' + escapeHtml(item.w) + '</span><span class="wb-ipa">' + escapeHtml(item.ipa) + "</span></div>" +
            '<span class="wb-zh">' + escapeHtml(item.zh) + "</span></div>" +
            '<span class="wb-grade g' + item.g + '">' + GRADE_NAMES[item.g] + "</span>" +
            '<button class="speak-btn" type="button" data-action="speak" data-say="' + escapeHtml(item.w) + '" aria-label="朗读 ' + escapeHtml(item.w) + '">' + icon("speaker") + "</button>" +
          "</div>"
      )
      .join("");
  }

  function switchWordbookTab(tab, button) {
    state.wb.tab = tab;
    state.wb.query = "";
    const search = $("#wbSearch");
    if (search) search.value = "";
    renderWordbook();
    const next = $('#wbTabs .wb-tab[data-tab="' + tab + '"]');
    if (next) next.focus({ preventScroll: true });
  }

  function switchWordbookGrade(grade, button) {
    state.wb.grade = grade;
    renderWordbook();
    const next = $('#wbFilters .wb-filter[data-grade="' + grade + '"]');
    if (next) next.focus({ preventScroll: true });
  }

  /* ───────────── 动作分发 ───────────── */
  function handleAction(action, target, event) {
    switch (action) {
      case "set-count": {
        const count = Number(target.dataset.count);
        if (![2, 3, 4].includes(count)) return;
        state.config.count = count;
        saveSettings();
        Sound.play("click");
        renderSetupControls();
        renderNameInputs();
        break;
      }
      case "set-band":
        if (!BAND_GRADES[target.dataset.band]) return;
        state.config.band = target.dataset.band;
        saveSettings();
        Sound.play("click");
        renderSetupControls();
        break;
      case "set-cards": {
        const cards = Number(target.dataset.cards);
        if (![12, 16, 20].includes(cards)) return;
        state.config.cardCount = cards;
        saveSettings();
        Sound.play("click");
        renderSetupControls();
        break;
      }
      case "preview-back":
        Sound.play("click");
        gotoSetup();
        break;
      case "start-poison":
        if (state.screen !== "preview") return;
        Sound.play("cover");
        state.chooserIndex = 0;
        state.selectedPoisonId = null;
        state.cover = { type: "handoff" };
        renderChoose();
        announce("秘密下毒开始。请把设备交给 " + state.players[0].name + "。");
        break;
      case "cover-continue":
        onCoverContinue();
        break;
      case "pick-poison":
        selectPoison(Number(target.dataset.cardId));
        break;
      case "confirm-poison":
        confirmPoison();
        break;
      case "pick-card":
        pickGuessCard(Number(target.dataset.cardId));
        break;
      case "own-cancel":
        Sound.play("click");
        cancelOwnModal();
        break;
      case "own-confirm":
        confirmOwnPoison();
        break;
      case "reveal-continue":
        continueReveal();
        break;
      case "speak":
        if (event) event.stopPropagation();
        speakWord(target.dataset.say || "", true);
        break;
      case "open-wordbook":
        if (state.busy) return;
        Sound.play("click");
        openWordbook();
        break;
      case "close-wordbook":
        Sound.play("click");
        closeWordbook();
        break;
      case "wb-tab":
        Sound.play("click");
        switchWordbookTab(target.dataset.tab, target);
        break;
      case "wb-grade":
        Sound.play("click");
        switchWordbookGrade(target.dataset.grade, target);
        break;
      case "open-rules":
        if (state.busy) return;
        Sound.play("click");
        openLayer("rulesModal", { focus: ".sheet-close" });
        break;
      case "close-rules":
        Sound.play("click");
        closeLayer("rulesModal");
        break;
      case "toggle-sound": {
        state.config.soundOn = !state.config.soundOn;
        saveSettings();
        updateSoundButton();
        if (state.config.soundOn) {
          Sound.play("click");
          showToast("音效已开启 · 翻牌时会自动朗读单词");
        } else {
          try {
            if (Speech.supported) window.speechSynthesis.cancel();
          } catch (error) {
            /* ignore */
          }
          showToast("音效已关闭 · 点小喇叭仍可单独听发音");
        }
        break;
      }
      case "toggle-fullscreen":
        toggleFullscreen();
        break;
      case "brand-home":
        if (state.busy) return;
        handleBrandHome();
        break;
      case "confirm-cancel":
        Sound.play("click");
        closeLayer("confirmModal");
        break;
      case "confirm-home":
        Sound.play("click");
        closeLayer("confirmModal");
        state.busy = false;
        gotoSetup();
        break;
      case "next-round":
        nextRound();
        break;
      case "goto-setup":
        gotoSetup();
        break;
      default:
        break;
    }
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else {
        showToast("当前浏览器不支持全屏模式。");
      }
    } catch (error) {
      showToast("当前浏览器不支持全屏模式。");
    }
  }

  /* ───────────── 事件绑定 ───────────── */
  function bindEvents() {
    const setupForm = $("#setupForm");
    if (setupForm) {
      setupForm.addEventListener("submit", (event) => {
        event.preventDefault();
        startNewGame();
      });
    }

    const nameList = $("#nameList");
    if (nameList) {
      nameList.addEventListener("input", (event) => {
        const input = event.target.closest("[data-name-input]");
        if (!input) return;
        const index = Number(input.dataset.nameInput);
        state.config.names[index] = input.value;
        const avatar = nameList.querySelector('[data-name-avatar="' + index + '"]');
        if (avatar) avatar.textContent = markFor(input.value, index);
        saveSettings();
      });
    }

    const search = $("#wbSearch");
    if (search) {
      search.addEventListener("input", () => {
        state.wb.query = search.value;
        if (state.wb.tab !== "all") {
          state.wb.tab = "all";
          state.wb.query = search.value;
          renderWordbook();
          const input = $("#wbSearch");
          if (input) {
            input.focus({ preventScroll: true });
            const length = input.value.length;
            try {
              input.setSelectionRange(length, length);
            } catch (error) {
              /* ignore */
            }
          }
        } else {
          renderWordbookList();
        }
      });
    }

    document.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-action]");
      if (actionEl) {
        handleAction(actionEl.dataset.action, actionEl, event);
        return;
      }
      const layer = event.target.closest(".modal-layer");
      if (layer && event.target === layer) {
        if (layer.id === "wordbookModal") closeWordbook();
        else if (layer.id === "rulesModal") {
          Sound.play("click");
          closeLayer("rulesModal");
        } else if (layer.id === "ownModal") {
          Sound.play("click");
          cancelOwnModal();
        } else if (layer.id === "confirmModal") {
          Sound.play("click");
          closeLayer("confirmModal");
        }
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (state.peekActive) {
          hidePeek();
          return;
        }
        const topId = layerStack[layerStack.length - 1];
        if (!topId) return;
        if (topId === "wordbookModal") {
          closeWordbook();
        } else if (topId === "rulesModal") {
          Sound.play("click");
          closeLayer("rulesModal");
        } else if (topId === "ownModal") {
          Sound.play("click");
          cancelOwnModal();
        } else if (topId === "confirmModal") {
          Sound.play("click");
          closeLayer("confirmModal");
        }
        return;
      }

      if (event.key === "Tab") {
        const top = getTopLayerElement();
        if (!top) return;
        const focusables = getFocusable(top);
        if (!focusables.length) {
          event.preventDefault();
          return;
        }
        const active = document.activeElement;
        const inList = focusables.includes(active);
        if (event.shiftKey) {
          if (!inList || active === focusables[0]) {
            event.preventDefault();
            focusables[focusables.length - 1].focus();
          }
        } else if (!inList || active === focusables[focusables.length - 1]) {
          event.preventDefault();
          focusables[0].focus();
        }
        return;
      }

      if (event.key === " " || event.key === "Enter") {
        const button = event.target.closest && event.target.closest("[data-peek]");
        if (!button) return;
        event.preventDefault();
        if (!event.repeat) showPeek();
      }
    });

    document.addEventListener("keyup", (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      if (!state.peekActive) return;
      event.preventDefault();
      hidePeek();
    });

    document.addEventListener("pointerdown", (event) => {
      const button = event.target.closest && event.target.closest("[data-peek]");
      if (!button) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!canPeek()) return;
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch (error) {
        /* ignore */
      }
      showPeek();
    });

    document.addEventListener("contextmenu", (event) => {
      if (event.target.closest && event.target.closest("[data-peek]")) event.preventDefault();
    });

    window.addEventListener("pointerup", hidePeek);
    window.addEventListener("pointercancel", hidePeek);
    window.addEventListener("blur", hidePeek);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) hidePeek();
    });

    document.addEventListener("fullscreenchange", updateFullscreenButton);
  }

  /* ───────────── 启动 ───────────── */
  function init() {
    loadSettings();
    Speech.init();
    renderSetup();
    updateSoundButton();
    updateFullscreenButton();
    bindEvents();
    showScreen("setup");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
