const KEY_LEAGUES = 'fq_leagues_v21';
const KEY_TEAMS = 'fq_teams_v21';

const DEFAULT_LEAGUES = [
  { name: '英超', avgGoals: 1.46, rho: -0.09 },
  { name: '西甲', avgGoals: 1.32, rho: -0.11 },
  { name: '德甲', avgGoals: 1.56, rho: -0.07 },
  { name: '意甲', avgGoals: 1.31, rho: -0.12 },
  { name: '法甲', avgGoals: 1.38, rho: -0.10 }
];

const DEFAULT_TEAMS = [
  { name: '阿森纳', league: '英超', season: '2025-26', hxg: 2.18, hxga: 0.78, axg: 1.74, axga: 1.02 },
  { name: '利物浦', league: '英超', season: '2025-26', hxg: 2.26, hxga: 0.92, axg: 1.88, axga: 1.12 },
  { name: '曼城', league: '英超', season: '2025-26', hxg: 2.22, hxga: 0.95, axg: 1.82, axga: 1.18 },
  { name: '切尔西', league: '英超', season: '2025-26', hxg: 1.94, hxga: 1.12, axg: 1.56, axga: 1.32 },
  { name: '皇家马德里', league: '西甲', season: '2025-26', hxg: 2.28, hxga: 0.88, axg: 1.84, axga: 1.12 },
  { name: '巴塞罗那', league: '西甲', season: '2025-26', hxg: 2.38, hxga: 1.02, axg: 1.96, axga: 1.24 },
  { name: '拜仁慕尼黑', league: '德甲', season: '2025-26', hxg: 2.62, hxga: 0.86, axg: 2.16, axga: 1.14 },
  { name: '勒沃库森', league: '德甲', season: '2025-26', hxg: 2.12, hxga: 1.04, axg: 1.78, axga: 1.24 },
  { name: '国际米兰', league: '意甲', season: '2025-26', hxg: 2.14, hxga: 0.82, axg: 1.76, axga: 1.04 },
  { name: '那不勒斯', league: '意甲', season: '2025-26', hxg: 1.82, hxga: 0.86, axg: 1.48, axga: 1.06 },
  { name: '巴黎圣日耳曼', league: '法甲', season: '2025-26', hxg: 2.48, hxga: 0.88, axg: 2.08, axga: 1.08 },
  { name: '摩纳哥', league: '法甲', season: '2025-26', hxg: 1.92, hxga: 1.12, axg: 1.54, axga: 1.32 }
];

function getLeagues() {
  const data = wx.getStorageSync(KEY_LEAGUES);
  if (Array.isArray(data) && data.length > 0) return data;
  wx.setStorageSync(KEY_LEAGUES, DEFAULT_LEAGUES);
  return JSON.parse(JSON.stringify(DEFAULT_LEAGUES));
}

function saveLeagues(list) {
  wx.setStorageSync(KEY_LEAGUES, list);
}

function upsertLeague(leagueObj) {
  const list = getLeagues();
  const idx = list.findIndex(x => x.name === leagueObj.name);
  if (idx >= 0) list[idx] = leagueObj;
  else list.unshift(leagueObj);
  saveLeagues(list);
  return list;
}

function getTeams() {
  const data = wx.getStorageSync(KEY_TEAMS);
  if (Array.isArray(data) && data.length > 0) return data;
  wx.setStorageSync(KEY_TEAMS, DEFAULT_TEAMS);
  return JSON.parse(JSON.stringify(DEFAULT_TEAMS));
}

function saveTeams(list) {
  wx.setStorageSync(KEY_TEAMS, list);
}

function upsertTeams(newItems) {
  const list = getTeams();
  newItems.forEach(nt => {
    const idx = list.findIndex(t => t.name === nt.name && t.season === nt.season);
    if (idx >= 0) list[idx] = nt;
    else list.unshift(nt);
  });
  saveTeams(list);
  return list;
}

function exportAllJSON() {
  return JSON.stringify({
    version: '2.1',
    exportedAt: new Date().toISOString(),
    leagues: getLeagues(),
    teams: getTeams()
  }, null, 2);
}

function importAllJSON(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  if (Array.isArray(parsed.leagues) && parsed.leagues.length) saveLeagues(parsed.leagues);
  if (Array.isArray(parsed.teams) && parsed.teams.length) saveTeams(parsed.teams);
  return { leagues: getLeagues(), teams: getTeams() };
}

module.exports = {
  getLeagues,
  upsertLeague,
  getTeams,
  upsertTeams,
  exportAllJSON,
  importAllJSON
};
