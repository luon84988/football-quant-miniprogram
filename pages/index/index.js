const engine = require('../../utils/engine');
const storage = require('../../utils/storage');

const MARKETS = [
  { key: 'ah_home', label: '亚盘 · 主队' },
  { key: 'ah_away', label: '亚盘 · 客队' },
  { key: 'ou_over', label: '大小球 · 大球' },
  { key: 'ou_under', label: '大小球 · 小球' },
  { key: '1x2_h', label: '胜平负 · 主胜' },
  { key: '1x2_d', label: '胜平负 · 平局' },
  { key: '1x2_a', label: '胜平负 · 客胜' }
];

const AH_LINES = [
  { v: 1.5, l: '+1.5 (受球半)' }, { v: 1.25, l: '+1.25 (受一/球半)' }, { v: 1.0, l: '+1.0 (受一球)' },
  { v: 0.75, l: '+0.75 (受半/一)' }, { v: 0.5, l: '+0.5 (受半球)' }, { v: 0.25, l: '+0.25 (受平/半)' },
  { v: 0, l: '0 (平手盘)' }, { v: -0.25, l: '-0.25 (让平/半)' }, { v: -0.5, l: '-0.5 (让半球)' },
  { v: -0.75, l: '-0.75 (让半/一)' }, { v: -1.0, l: '-1.0 (让一球)' }, { v: -1.25, l: '-1.25 (让一/球半)' },
  { v: -1.5, l: '-1.5 (让球半)' }
];

const OU_LINES = [1.75, 2.0, 2.25, 2.5, 2.75, 3.0, 3.25, 3.5].map(v => ({ v, l: `${v} 球` }));
const FRACS = [
  { v: 0.25, l: '1/4 凯利' },
  { v: 0.5, l: '1/2 凯利' },
  { v: 1.0, l: '全凯利' }
];

Page({
  data: {
    leagues: [],
    leagueNames: ['全部'],
    pureLeagueNames: [],
    leagueIdx: 0,
    filteredTeams: [],
    teamLabels: [],
    homeIdx: 0,
    awayIdx: 1,
    homeName: '主队',
    awayName: '客队',
    hXG: '2.18', hXGA: '0.78', aXG: '1.88', aXGA: '1.12',
    leagueAvg: '1.46', rho: '-0.09',

    oddsMode: 'hk',
    marketLabels: MARKETS.map(m => m.label),
    marketIdx: 0,
    lineList: AH_LINES,
    lineLabels: AH_LINES.map(x => x.l),
    lineIdx: 8,
    rawOdds: '0.92',
    initBankroll: 1000,
    currBankroll: '1000',
    fracLabels: FRACS.map(f => f.l),
    fracIdx: 0,

    res: {},
    kelly: {},
    simText: '',

    modalType: '',
    fLeagueName: '', fLeagueAvg: '1.35', fLeagueRho: '-0.10',
    fTeamName: '', fTeamLeagueIdx: 0, fHxg: '1.50', fHxga: '1.20', fAxg: '1.20', fAxga: '1.45',
    fCsvLeague: '英超', fCsvSeason: '2025-26真实xG', fCsvText: ''
  },

  onLoad() {
    this.refreshDB();
  },

  refreshDB() {
    const leagues = storage.getLeagues();
    const pureLeagueNames = leagues.map(l => l.name);
    this.setData({
      leagues,
      pureLeagueNames,
      leagueNames: ['全部', ...pureLeagueNames]
    }, () => this.applyLeagueFilter());
  },

  applyLeagueFilter() {
    const allTeams = storage.getTeams();
    const selName = this.data.leagueNames[this.data.leagueIdx];
    let filtered = selName === '全部' ? allTeams : allTeams.filter(t => t.league === selName);
    if (filtered.length < 2) filtered = allTeams;

    const matchedLeague = this.data.leagues.find(l => l.name === selName);
    const patch = {
      filteredTeams: filtered,
      teamLabels: filtered.map(t => `${t.name} (${t.league})`),
      homeIdx: 0,
      awayIdx: Math.min(1, filtered.length - 1)
    };
    if (matchedLeague) {
      patch.leagueAvg = String(matchedLeague.avgGoals);
      patch.rho = String(matchedLeague.rho);
    }
    this.setData(patch, () => this.syncSelectedTeams());
  },

  syncSelectedTeams() {
    const h = this.data.filteredTeams[this.data.homeIdx];
    const a = this.data.filteredTeams[this.data.awayIdx];
    if (!h || !a) return;
    this.setData({
      homeName: h.name, awayName: a.name,
      hXG: String(h.hxg), hXGA: String(h.hxga),
      aXG: String(a.axg), aXGA: String(a.axga)
    }, () => this.recalcAll());
  },

  onLeagueChange(e) {
    this.setData({ leagueIdx: Number(e.detail.value) }, () => this.applyLeagueFilter());
  },
  onHomeTeamChange(e) {
    this.setData({ homeIdx: Number(e.detail.value) }, () => this.syncSelectedTeams());
  },
  onAwayTeamChange(e) {
    this.setData({ awayIdx: Number(e.detail.value) }, () => this.syncSelectedTeams());
  },
  swapTeams() {
    this.setData({ homeIdx: this.data.awayIdx, awayIdx: this.data.homeIdx }, () => this.syncSelectedTeams());
  },

  onNumInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value }, () => this.recalcAll());
  },
  onKellyInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value }, () => this.recalcKelly());
  },

  toggleOddsMode() {
    const next = this.data.oddsMode === 'hk' ? 'dec' : 'hk';
    const v = parseFloat(this.data.rawOdds) || 0.92;
    const newOdds = (next === 'dec' ? v + 1 : Math.max(0.05, v - 1)).toFixed(2);
    this.setData({ oddsMode: next, rawOdds: newOdds }, () => this.recalcKelly());
  },

  onMarketChange(e) {
    const idx = Number(e.detail.value);
    const key = MARKETS[idx].key;
    let lineList = AH_LINES, lineIdx = 8;
    if (key.startsWith('ou_')) { lineList = OU_LINES; lineIdx = 3; }
    else if (key.startsWith('1x2_')) { lineList = [{ v: 0, l: '标准胜平负' }]; lineIdx = 0; }
    this.setData({
      marketIdx: idx,
      lineList,
      lineLabels: lineList.map(x => x.l),
      lineIdx
    }, () => this.recalcKelly());
  },

  onLineChange(e) {
    this.setData({ lineIdx: Number(e.detail.value) }, () => this.recalcKelly());
  },
  onFracChange(e) {
    this.setData({ fracIdx: Number(e.detail.value) }, () => this.recalcKelly());
  },

  recalcAll() {
    const out = engine.calculateMatch({
      hXG: Math.max(0.1, parseFloat(this.data.hXG) || 1.35),
      hXGA: Math.max(0.1, parseFloat(this.data.hXGA) || 1.20),
      aXG: Math.max(0.1, parseFloat(this.data.aXG) || 1.20),
      aXGA: Math.max(0.1, parseFloat(this.data.aXGA) || 1.35),
      leagueAvg: Math.max(0.5, parseFloat(this.data.leagueAvg) || 1.38),
      rho: parseFloat(this.data.rho) || -0.10
    });
    this._matrix = out.matrix;
    this.setData({
      simText: '',
      res: {
        lambdaHText: out.lambdaH.toFixed(2),
        lambdaAText: out.lambdaA.toFixed(2),
        pHText: (out.pH * 100).toFixed(1) + '%',
        pDText: (out.pD * 100).toFixed(1) + '%',
        pAText: (out.pA * 100).toFixed(1) + '%',
        fairHText: out.fairH.toFixed(2),
        fairDText: out.fairD.toFixed(2),
        fairAText: out.fairA.toFixed(2),
        o25Text: `${(out.pO25 * 100).toFixed(1)}%`,
        bttsText: `${(out.pBTTS * 100).toFixed(1)}%`,
        heatmap: out.heatmap,
        topScores: out.topScores
      }
    }, () => this.recalcKelly());
  },

  recalcKelly() {
    if (!this._matrix) return;
    const k = engine.evaluateKelly(this._matrix, {
      market: MARKETS[this.data.marketIdx].key,
      line: this.data.lineList[this.data.lineIdx].v,
      oddsMode: this.data.oddsMode,
      rawOdds: parseFloat(this.data.rawOdds) || 0,
      kellyFrac: FRACS[this.data.fracIdx].v,
      initBankroll: this.data.initBankroll,
      currBankroll: parseFloat(this.data.currBankroll) || 0,
      minSpThreshold: 1.75,
      maxStakePct: 15
    });
    this.setData({
      kelly: {
        fairText: `${k.fairHK.toFixed(2)} / SP ${k.fairDec.toFixed(2)}`,
        ev: k.ev,
        evText: (k.ev >= 0 ? '+' : '') + (k.ev * 100).toFixed(2) + '%',
        pctText: (k.adjF * 100).toFixed(2) + '%',
        stake: k.stake,
        estProfit: k.estProfit,
        fwText: (k.pFW * 100).toFixed(1) + '%',
        hwText: (k.pHW * 100).toFixed(1) + '%',
        pushText: (k.pPush * 100).toFixed(1) + '%',
        hlText: (k.pHL * 100).toFixed(1) + '%',
        flText: (k.pFL * 100).toFixed(1) + '%',
        riskLevel: k.riskLevel,
        riskMsg: k.riskMsg
      }
    });
  },

  runSim() {
    if (!this._matrix) return;
    const s = engine.runMonteCarlo(this._matrix, 1000);
    this.setData({
      simText: `1000场模拟结果 → 主胜 ${s.wPct}% · 平 ${s.dPct}% · 客胜 ${s.lPct}% · 场均总球 ${s.avgTotalGoals}`
    });
  },

  openModal(e) { this.setData({ modalType: e.currentTarget.dataset.type }); },
  closeModal() { this.setData({ modalType: '' }); },
  noop() {},
  onFormInput(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  onFormLeaguePick(e) { this.setData({ fTeamLeagueIdx: Number(e.detail.value) }); },

  saveManualLeague() {
    const name = this.data.fLeagueName.trim();
    if (!name) return wx.showToast({ title: '请输入联赛名', icon: 'none' });
    storage.upsertLeague({
      name,
      avgGoals: parseFloat(this.data.fLeagueAvg) || 1.35,
      rho: parseFloat(this.data.fLeagueRho) || -0.10
    });
    this.setData({ fLeagueName: '', modalType: '' });
    this.refreshDB();
    wx.showToast({ title: '联赛已保存', icon: 'success' });
  },

  saveManualTeam() {
    const name = this.data.fTeamName.trim();
    if (!name) return wx.showToast({ title: '请输入队名', icon: 'none' });
    const league = this.data.pureLeagueNames[this.data.fTeamLeagueIdx] || '自定义联赛';
    storage.upsertTeams([{
      name, league, season: '手工录入',
      hxg: parseFloat(this.data.fHxg) || 1.4,
      hxga: parseFloat(this.data.fHxga) || 1.2,
      axg: parseFloat(this.data.fAxg) || 1.1,
      axga: parseFloat(this.data.fAxga) || 1.4
    }]);
    this.setData({ fTeamName: '', modalType: '' });
    this.refreshDB();
    wx.showToast({ title: '球队已保存', icon: 'success' });
  },

  confirmCsvImport() {
    const items = engine.parseXGTable(this.data.fCsvText, this.data.fCsvLeague, this.data.fCsvSeason);
    if (!items.length) return wx.showToast({ title: '未解析到有效数据', icon: 'none' });
    storage.upsertTeams(items);
    this.setData({ fCsvText: '', modalType: '' });
    this.refreshDB();
    wx.showToast({ title: `成功导入 ${items.length} 支球队`, icon: 'success' });
  },

  copyBackupJSON() {
    wx.setClipboardData({
      data: storage.exportAllJSON(),
      success: () => wx.showToast({ title: 'JSON备份已复制', icon: 'success' })
    });
  }
});
