/**
 * 足球双边量化核心引擎 (Poisson + Dixon-Coles + 精确五态凯利 + CSV 解析)
 */
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800];

function poissonPMF(k, lam) {
  if (lam <= 0) return k === 0 ? 1 : 0;
  return Math.exp(-lam) * Math.pow(lam, k) / FACT[k];
}

function dcTau(h, a, lh, la, rho) {
  if (h === 0 && a === 0) return Math.max(0.01, 1 - lh * la * rho);
  if (h === 0 && a === 1) return Math.max(0.01, 1 + lh * rho);
  if (h === 1 && a === 0) return Math.max(0.01, 1 + la * rho);
  if (h === 1 && a === 1) return Math.max(0.01, 1 - rho);
  return 1;
}

function calculateMatch(params) {
  const {
    hXG, hXGA, aXG, aXGA,
    leagueAvg = 1.38,
    homeAdjPct = 0,
    awayAdjPct = 0,
    rho = -0.10
  } = params;

  const lambdaH = Math.max(0.08, (hXG * aXGA / leagueAvg) * (1 + homeAdjPct / 100));
  const lambdaA = Math.max(0.08, (aXG * hXGA / leagueAvg) * (1 + awayAdjPct / 100));

  const MAXG = 10;
  const matrix = Array.from({ length: MAXG + 1 }, () => Array(MAXG + 1).fill(0));
  let sum = 0;

  for (let h = 0; h <= MAXG; h++) {
    const ph = poissonPMF(h, lambdaH);
    for (let a = 0; a <= MAXG; a++) {
      const p = ph * poissonPMF(a, lambdaA) * dcTau(h, a, lambdaH, lambdaA, rho);
      matrix[h][a] = p;
      sum += p;
    }
  }

  let pH = 0, pD = 0, pA = 0, pO25 = 0, pBTTS = 0;
  const flatScores = [];

  for (let h = 0; h <= MAXG; h++) {
    for (let a = 0; a <= MAXG; a++) {
      matrix[h][a] /= sum;
      const p = matrix[h][a];
      if (h > a) pH += p;
      else if (h === a) pD += p;
      else pA += p;
      if (h + a >= 3) pO25 += p;
      if (h >= 1 && a >= 1) pBTTS += p;
      flatScores.push({ h, a, p });
    }
  }

  flatScores.sort((x, y) => y.p - x.p);

  let maxCellP = 0;
  for (let h = 0; h <= 4; h++) {
    for (let a = 0; a <= 4; a++) {
      if (matrix[h][a] > maxCellP) maxCellP = matrix[h][a];
    }
  }
  const heatmap = [];
  for (let h = 0; h <= 4; h++) {
    const row = [];
    for (let a = 0; a <= 4; a++) {
      const p = matrix[h][a];
      const alpha = Math.min(0.85, (p / maxCellP) * 0.75 + 0.06);
      row.push({
        text: (p * 100).toFixed(1) + '%',
        bg: `rgba(52, 211, 153, ${alpha.toFixed(2)})`,
        color: alpha > 0.45 ? '#06281e' : '#e5e7eb'
      });
    }
    heatmap.push(row);
  }

  return {
    lambdaH, lambdaA, matrix,
    pH, pD, pA,
    fairH: 1 / pH, fairD: 1 / pD, fairA: 1 / pA,
    pO25, pBTTS, heatmap,
    topScores: flatScores.slice(0, 6).map(s => ({
      score: `${s.h}-${s.a}`,
      probText: (s.p * 100).toFixed(1) + '%',
      spText: (1 / s.p).toFixed(1)
    }))
  };
}

function solveExactKelly(pFW, pHW, pHL, pFL, w) {
  const ev = pFW * w + 0.5 * pHW * w - 0.5 * pHL - pFL;
  if (ev <= 0 || w <= 0) return { f: 0, ev };

  const deriv = (f) => {
    return (pFW * w) / (1 + f * w)
      + (pHW * 0.5 * w) / (1 + 0.5 * f * w)
      - (pHL * 0.5) / (1 - 0.5 * f)
      - pFL / (1 - f);
  };

  let lo = 0, hi = 0.995;
  for (let i = 0; i < 45; i++) {
    const mid = (lo + hi) / 2;
    if (deriv(mid) > 0) lo = mid;
    else hi = mid;
  }
  return { f: (lo + hi) / 2, ev };
}

function evaluateKelly(matrix, opts) {
  const {
    market,
    line = -0.5,
    oddsMode = 'hk',
    rawOdds = 0.92,
    kellyFrac = 0.25,
    initBankroll = 1000,
    currBankroll = 1000,
    minSpThreshold = 1.75,
    maxStakePct = 15
  } = opts;

  const w = oddsMode === 'hk' ? rawOdds : rawOdds - 1;
  const decOdds = w + 1;

  let pFW = 0, pHW = 0, pPush = 0, pHL = 0, pFL = 0;
  for (let h = 0; h <= 10; h++) {
    for (let a = 0; a <= 10; a++) {
      const p = matrix[h][a];
      let diff = 0;
      if (market === 'ah_home') diff = (h - a) + line;
      else if (market === 'ah_away') diff = (a - h) + line;
      else if (market === 'ou_over') diff = (h + a) - line;
      else if (market === 'ou_under') diff = line - (h + a);
      else if (market === '1x2_h') diff = h > a ? 1 : -1;
      else if (market === '1x2_d') diff = h === a ? 1 : -1;
      else if (market === '1x2_a') diff = a > h ? 1 : -1;

      if (diff >= 0.49) pFW += p;
      else if (Math.abs(diff - 0.25) < 0.05) pHW += p;
      else if (Math.abs(diff) < 0.05) pPush += p;
      else if (Math.abs(diff + 0.25) < 0.05) pHL += p;
      else pFL += p;
    }
  }

  const winDenom = pFW + 0.5 * pHW;
  const lossNum = pFL + 0.5 * pHL;
  const fairHK = winDenom > 0 ? lossNum / winDenom : 99;
  const fairDec = fairHK + 1;
  const effWinRate = (winDenom / (winDenom + lossNum)) * 100;

  const { f, ev } = solveExactKelly(pFW, pHW, pHL, pFL, w);
  const isCircuitBroken = currBankroll <= initBankroll * 0.5;
  const isLowSp = decOdds < minSpThreshold;

  let adjF = Math.min(f * kellyFrac, maxStakePct / 100);
  if (isCircuitBroken) adjF = 0;

  let riskLevel = 'ok';
  let riskMsg = '';
  if (isCircuitBroken) {
    riskLevel = 'danger';
    riskMsg = `触发 50% 刚性回撤熔断（当前 ¥${currBankroll} ≤ 初始 50%），仓位已锁死为 ¥0，请立即停止策略复盘。`;
  } else if (isLowSp) {
    riskLevel = 'warn';
    riskMsg = `低赔提醒：当前欧赔 SP ${decOdds.toFixed(2)} 低于过滤线 ${minSpThreshold.toFixed(2)}，建议放弃或换盘口替代。`;
  } else if (ev <= 0) {
    riskLevel = 'neutral';
    riskMsg = `当前盘口期望收益为负（EV ${(ev * 100).toFixed(2)}%），无数学正价值，建议观望。`;
  }

  const stake = Math.round(currBankroll * adjF);

  return {
    pFW, pHW, pPush, pHL, pFL,
    fairHK, fairDec, effWinRate,
    ev, fullF: f, adjF, stake,
    estProfit: Math.round(stake * w),
    riskLevel, riskMsg
  };
}

function runMonteCarlo(matrix, count = 1000) {
  let w = 0, d = 0, l = 0, totalGoalsSum = 0;
  for (let i = 0; i < count; i++) {
    let r = Math.random();
    let hitH = 0, hitA = 0;
    outer: for (let h = 0; h <= 10; h++) {
      for (let a = 0; a <= 10; a++) {
        r -= matrix[h][a];
        if (r <= 0) {
          hitH = h;
          hitA = a;
          break outer;
        }
      }
    }
    if (hitH > hitA) w++;
    else if (hitH === hitA) d++;
    else l++;
    totalGoalsSum += (hitH + hitA);
  }
  return {
    count,
    wPct: ((w / count) * 100).toFixed(1),
    dPct: ((d / count) * 100).toFixed(1),
    lPct: ((l / count) * 100).toFixed(1),
    avgTotalGoals: (totalGoalsSum / count).toFixed(2)
  };
}

function parseXGTable(rawText, defaultLeague = '自定义联赛', defaultSeason = '2025-26') {
  const lines = (rawText || '').trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const sep = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') ? ';' : ',');
  const headers = lines[0].split(sep).map(h => h.trim().toLowerCase());

  const findCol = (keys) => headers.findIndex(h => keys.some(k => h === k || h.includes(k)));
  const idxTeam = findCol(['team', 'squad', '球队', '队名', 'name']);
  const idxLeague = findCol(['league', '联赛', 'comp']);
  const idxMP = findCol(['mp', 'played', '场次', 'matches']);
  const idxHXG = findCol(['home_xg', 'hxg', '主xg']);
  const idxHXGA = findCol(['home_xga', 'hxga', '主xga']);
  const idxAXG = findCol(['away_xg', 'axg', '客xg']);
  const idxAXGA = findCol(['away_xga', 'axga', '客xga']);
  const idxXG = findCol(['xg', '进球']);
  const idxXGA = findCol(['xga', '失球']);

  const parsed = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(sep).map(c => c.trim());
    const name = cols[idxTeam >= 0 ? idxTeam : 0];
    if (!name) continue;
    const league = idxLeague >= 0 && cols[idxLeague] ? cols[idxLeague] : defaultLeague;
    const mp = idxMP >= 0 ? (parseFloat(cols[idxMP]) || 0) : 0;

    let hxg, hxga, axg, axga;
    if (idxHXG >= 0 && idxHXGA >= 0 && idxAXG >= 0 && idxAXGA >= 0) {
      hxg = parseFloat(cols[idxHXG]);
      hxga = parseFloat(cols[idxHXGA]);
      axg = parseFloat(cols[idxAXG]);
      axga = parseFloat(cols[idxAXGA]);
    } else {
      let xg = parseFloat(cols[idxXG >= 0 ? idxXG : 1]);
      let xga = parseFloat(cols[idxXGA >= 0 ? idxXGA : 2]);
      if (isNaN(xg) || isNaN(xga)) continue;
      if (mp > 1 || xg > 6) {
        if (mp > 0) { xg /= mp; xga /= mp; }
      }
      hxg = xg * 1.08; hxga = xga * 0.92;
      axg = xg * 0.92; axga = xga * 1.08;
    }
    if ([hxg, hxga, axg, axga].some(v => isNaN(v) || v <= 0)) continue;
    parsed.push({
      name, league, season: defaultSeason,
      hxg: +hxg.toFixed(2), hxga: +hxga.toFixed(2),
      axg: +axg.toFixed(2), axga: +axga.toFixed(2)
    });
  }
  return parsed;
}

module.exports = {
  calculateMatch,
  evaluateKelly,
  runMonteCarlo,
  parseXGTable
};
