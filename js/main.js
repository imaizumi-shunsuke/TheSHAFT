/* ============================================================
   竪穴 / THE SHAFT ── scroll engine
   ============================================================ */
(() => {
  'use strict';

  const TOTAL_KM = 12742;
  const CENTER_KM = 6371;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scenes = Array.from(document.querySelectorAll('.scene'));
  const bg = document.getElementById('bg');
  const gauge = document.getElementById('gauge');
  const gaugeTrack = document.getElementById('gaugeTrack');
  const gaugeDot = document.getElementById('gaugeDot');
  const gaugeGlow = document.getElementById('gaugeGlow');
  const gaugeDir = document.getElementById('gaugeDir');
  const gaugeLabel = document.getElementById('gaugeLabel');
  const gaugeValue = document.getElementById('gaugeValue');
  const nextBtn = document.getElementById('nextBtn');

  /* ----------------------------------------------------------
     シーンごとのアンカー
     km   : シーン上端がビューポート上端に達した時点の旅程距離
     bg   : そのシーンの支配背景色
     ---------------------------------------------------------- */
  const SCENE_DATA = [
    { km: 0,     bg: '#0B0D12' }, // S01 地表
    { km: 0,     bg: '#0B0D12' }, // S02 出現
    { km: 0,     bg: '#05070A' }, // S03 報告
    { km: 0,     bg: '#0B0D12' }, // S04 チーム
    { km: 0,     bg: '#0A0C12' }, // S05 降下 0→2km
    { km: 120,   bg: '#060A14' }, // S06 廃墟
    { km: 800,   bg: '#04060C' }, // S07 遭遇
    { km: 1500,  bg: '#070A12' }, // S08 対話
    { km: 2600,  bg: '#060A14' }, // S09 同行
    { km: 3900,  bg: '#161A20' }, // S10 終末（bleak）
    { km: 5200,  bg: '#1C070A' }, // S11 襲撃（赤）
    { km: 5900,  bg: '#100A0C' }, // S12 犠牲
    { km: 6200,  bg: '#030304' }, // S13 喪失
    { km: 6371,  bg: '#E9D6A4' }, // S14 中心（金）
    { km: 8742,  bg: '#3A2718' }, // S15 上昇（暖の薄暮）
    { km: 12742, bg: '#F2B97E' }, // S16 夜明け
  ];

  /* ---------------------------------------------------------- utils */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const hexToRgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const bgColors = SCENE_DATA.map((d) => hexToRgb(d.bg));

  /* ----------------------------------------------------------
     メトリクス計測（リサイズ・フォント読込で再計算）
     ---------------------------------------------------------- */
  let vh = innerHeight;
  let maxScroll = 1;
  let kmStops = [];  // [scrollY, km] 単調増加
  let bgStops = [];  // [scrollY, rgb] シーン色を保持→境界0.4vhでクロスフェード

  function measure() {
    vh = innerHeight;
    maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);

    kmStops = [];
    bgStops = [];
    scenes.forEach((el, i) => {
      const top = el.offsetTop;
      const h = el.offsetHeight;
      kmStops.push([top, SCENE_DATA[i].km]);
      bgStops.push([top - vh * 0.7, bgColors[i]]); // シーンが70%入ったら完全遷移
      bgStops.push([top + h - vh, bgColors[i]]);   // 末尾まで保持
    });
    kmStops.push([maxScroll, TOTAL_KM]);
  }

  function sampleStops(stops, x, lerpFn) {
    if (x <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (x <= stops[i][0]) {
        const [x0, v0] = stops[i - 1];
        const [x1, v1] = stops[i];
        const t = x1 === x0 ? 1 : (x - x0) / (x1 - x0);
        return lerpFn(v0, v1, t);
      }
    }
    return stops[stops.length - 1][1];
  }
  const lerpNum = (a, b, t) => lerp(a, b, t);
  const lerpRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  /* ----------------------------------------------------------
     深度ゲージの目盛（地層の断面風）
     ---------------------------------------------------------- */
  function buildTicks() {
    const frag = document.createDocumentFragment();
    for (let km = 0; km <= TOTAL_KM; km += 500) {
      const tick = document.createElement('div');
      tick.className = 'tick' + (km % 2000 === 0 ? ' major' : '');
      tick.style.top = (km / TOTAL_KM) * 100 + '%';
      frag.appendChild(tick);
    }
    const center = document.createElement('div');
    center.className = 'tick center';
    center.style.top = (CENTER_KM / TOTAL_KM) * 100 + '%';
    frag.appendChild(center);

    [[0, '0'], [CENTER_KM, '6,371 ─ 中心'], [TOTAL_KM, '12,742']].forEach(([km, text]) => {
      const label = document.createElement('span');
      label.className = 'tick-label' + (km === CENTER_KM ? ' center' : '');
      label.style.top = (km / TOTAL_KM) * 100 + '%';
      label.textContent = text;
      frag.appendChild(label);
    });
    gaugeTrack.appendChild(frag);
  }

  /* ----------------------------------------------------------
     メインループ：背景補間・ゲージ・シーン内進捗
     ---------------------------------------------------------- */
  let displayedKm = 0;
  let flipped = false;
  let ticking = false;

  function update() {
    ticking = false;
    const y = clamp(scrollY, 0, maxScroll);

    // 背景色の補間
    const [r, g, b] = sampleStops(bgStops, y, lerpRgb);
    bg.style.background = `rgb(${r | 0}, ${g | 0}, ${b | 0})`;

    // 旅程距離（単調増加）→ ドット位置・山型の深度値
    const journey = sampleStops(kmStops, y, lerpNum);
    const targetKm = journey <= CENTER_KM ? journey : TOTAL_KM - journey;

    if (reduced) {
      displayedKm = targetKm; // 離散更新
    } else {
      displayedKm = lerp(displayedKm, targetKm, 0.35);
      if (Math.abs(displayedKm - targetKm) < 0.05) displayedKm = targetKm;
    }

    const pos = (journey / TOTAL_KM) * 100;
    gaugeDot.style.top = pos + '%';
    gaugeGlow.style.top = pos + '%';
    gaugeValue.textContent = displayedKm.toLocaleString('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });

    // 中心通過：ラベル切替・▼→▲・金のハイライト
    const past = journey > CENTER_KM;
    if (past !== flipped) {
      flipped = past;
      gaugeLabel.textContent = past ? '到達まで' : '深度';
      gaugeDir.textContent = past ? '▲' : '▼';
      gauge.classList.toggle('flip', past);
      if (!reduced) {
        gauge.classList.remove('center-hit');
        void gauge.offsetWidth; // アニメ再始動
        gauge.classList.add('center-hit');
      }
    }

    // 可視シーンの --p（シーンがビューポートを横切る進捗 0→1）
    scenes.forEach((el) => {
      const top = el.offsetTop;
      const h = el.offsetHeight;
      if (y + vh < top || y > top + h) return;
      const p = clamp((y - top + vh) / (h + vh), 0, 1);
      el.style.setProperty('--p', p.toFixed(4));
    });

    // 末尾で「次へ」ボタンを隠す
    nextBtn.classList.toggle('hidden', y > maxScroll - vh * 0.5);

    if (!reduced && displayedKm !== targetKm) requestTick();
  }

  function requestTick() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }

  /* ----------------------------------------------------------
     テキスト出現（IntersectionObserver）
     ---------------------------------------------------------- */
  const revealIO = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          revealIO.unobserve(e.target);
        }
      });
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.01 }
  );
  document.querySelectorAll('.reveal').forEach((el) => revealIO.observe(el));

  /* ----------------------------------------------------------
     シーンのアクティブ化（画面外はアニメ停止）＋固有トリガー
     ---------------------------------------------------------- */
  const triggered = new Set();

  const sceneIO = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        const el = e.target;
        el.classList.toggle('active', e.isIntersecting);
        if (!e.isIntersecting || triggered.has(el.id)) return;

        if (el.id === 's03') { triggered.add('s03'); typeTerminal(); }
        if (el.id === 's11') { triggered.add('s11'); el.classList.add('quake'); }
        if (el.id === 's12') { triggered.add('s12'); el.classList.add('sacrifice'); }
      });
    },
    { threshold: 0.35 }
  );
  scenes.forEach((el) => sceneIO.observe(el));

  // S08：命名の行が見えたら、暖色の一拍
  const naming = document.getElementById('naming');
  if (naming) {
    const namingIO = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            document.getElementById('s08').classList.add('lit');
            namingIO.disconnect();
          }
        });
      },
      { threshold: 0.6 }
    );
    namingIO.observe(naming);
  }

  /* ----------------------------------------------------------
     S03 端末ログ（タイプライタ）
     ---------------------------------------------------------- */
  const LOG_LINES = [
    { text: '＞ 統合深部探査司令部 ── 受信記録 04/17' },
    { text: '＞ 先遣無人機〈アケロンII〉、降下を継続。' },
    { text: '＞ 深度 8,000 m 通過。坑内気温 14.2°C。' },
    { text: '＞ 注記：地温勾配（約25°C/km）と矛盾。' },
    { text: '＞ 当深度の推定岩盤温度 220°C。' },
    { text: '＞ 計器を点検し再送せよ。' },
    { text: '＞ ──再送。値に変化なし。' },
    { blank: true },
    { text: '＞ 深度 10,000 m 到達。坑内気圧 1.03 atm。' },
    { text: '＞ 繰り返す。計器故障ではない。' },
    { text: '＞ 底面、検出されず。' },
    { text: '＞ さらに、奥がある。' },
    { blank: true },
    { text: '＞ 深部に、規則的な発光を確認。', glow: '規則的な発光' },
    { text: '＞ 発光周期 11.3 秒。標準偏差 0.2 秒未満。' },
    { text: '＞ スペクトル解析：狭帯域。中心波長 591 nm。' },
    { text: '＞ 自然現象に非ず。' },
    { text: '＞ ──知性の、痕跡。' },
    { blank: true },
    { text: '＞ 信号強度、低下。' },
    { text: '＞ 通信、ここで途絶。', pause: 1100, last: true },
  ];

  function typeTerminal() {
    const terminal = document.getElementById('terminal');
    const s03 = document.getElementById('s03');
    terminal.textContent = '';

    const finishLine = (div, line) => {
      if (line.glow) {
        div.innerHTML = line.text.replace(
          line.glow,
          `<span class="glow-word">${line.glow}</span>`
        );
      }
      if (line.last) setTimeout(() => s03.classList.add('lost'), 700);
    };

    if (reduced) {
      LOG_LINES.forEach((line) => {
        const div = document.createElement('div');
        div.className = 'line' + (line.blank ? ' blank' : '');
        div.textContent = line.text || '';
        terminal.appendChild(div);
        if (line.text) finishLine(div, line);
      });
      return;
    }

    let li = 0;
    const caret = document.createElement('span');
    caret.className = 'caret';

    function nextLine() {
      if (li >= LOG_LINES.length) { caret.remove(); return; }
      const line = LOG_LINES[li++];
      const div = document.createElement('div');
      div.className = 'line' + (line.blank ? ' blank' : '');
      terminal.appendChild(div);
      if (line.blank) { setTimeout(nextLine, 350); return; }

      div.appendChild(caret);
      let ci = 0;
      (function typeChar() {
        if (ci < line.text.length) {
          caret.before(document.createTextNode(line.text[ci++]));
          setTimeout(typeChar, 30);
        } else {
          finishLine(div, line);
          if (line.glow) div.appendChild(caret);
          setTimeout(nextLine, line.pause || 380);
        }
      })();
    }
    setTimeout(nextLine, 400);
  }

  /* ----------------------------------------------------------
     ナビゲーション：タップ／矢印キーで次のシーンへ
     ---------------------------------------------------------- */
  function goToScene(dir) {
    const y = scrollY;
    const step = vh * 0.85;
    const tops = scenes.map((el) => el.offsetTop);
    let target;
    if (dir > 0) {
      // 1画面弱進む。途中にシーン境界があればそこで止める
      const nextTop = tops.find((t) => t > y + 10);
      target = y + step;
      if (nextTop !== undefined && nextTop < target + vh * 0.3) target = nextTop;
      target = Math.min(target, maxScroll);
    } else {
      const prevTop = [...tops].reverse().find((t) => t < y - 10);
      target = y - step;
      if (prevTop !== undefined && prevTop > target - vh * 0.3) target = prevTop;
      target = Math.max(target, 0);
    }
    window.scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
  }

  nextBtn.addEventListener('click', () => goToScene(1));
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); goToScene(1); }
    if (e.key === 'ArrowUp' || e.key === 'PageUp')     { e.preventDefault(); goToScene(-1); }
  });

  /* ---------------------------------------------------------- boot */
  buildTicks();
  measure();
  update();

  addEventListener('scroll', requestTick, { passive: true });
  addEventListener('resize', () => { measure(); requestTick(); });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { measure(); requestTick(); });
  }
  addEventListener('load', () => { measure(); requestTick(); });
})();
