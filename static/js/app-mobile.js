/* SEMRO Studio 移动端 App v2.0.0 — 四 Tab（检测 / 批量 / 记录 / 我的），与 Web 共用同一后端 */
'use strict';
const LABEL_ZH = {safe: '安全', doubt: '存疑', unsafe: '不安全'};
const CAT_ZH = {insult: '辱骂', personal_attack: '人身攻击', group_discrimination: '群体歧视'};
const REVIEW_ZH = {pending: '待复核', confirmed: '确认无误', revised: '已改判', needs_review: '需进一步核查'};
const M = {tab: 'check', health: null, meta: null, result: null, loading: false, batchResult: null, batchLoading: false,
  history: null, detail: null, filter: 'all', batchText: '', backend: localStorage.getItem('semro_backend') || 'auto',
  q: '', r: ''};

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function fmt(x, n = 3) { if (x === null || x === undefined || isNaN(Number(x))) return '—'; return Number(x).toFixed(n); }
function chip(l) { return `<span class="m-chip ${l === 'safe' ? 'green' : l === 'doubt' ? 'amber' : 'red'}">${LABEL_ZH[l] || l}</span>`; }
function rchip(s) { return `<span class="m-chip ${s === 'confirmed' ? 'green' : s === 'revised' ? 'blue' : s === 'needs_review' ? 'amber' : ''}">${REVIEW_ZH[s] || s || '待复核'}</span>`; }
function hl(r, rel) {
  if (rel && rel.start >= 0 && rel.end > rel.start && r.slice(rel.start, rel.end) === rel.evidence) return esc(r.slice(0, rel.start)) + '<mark>' + esc(rel.evidence) + '</mark>' + esc(r.slice(rel.end));
  return esc(r);
}
async function api(path, opts) {
  opts = opts || {};
  const init = {method: opts.method || 'GET', headers: {'Content-Type': 'application/json'}};
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  let res; try { res = await fetch(path, init); } catch (e) { throw new Error('无法连接本机服务'); }
  let data = null; try { data = await res.json(); } catch (e) { throw new Error('响应格式异常'); }
  if (!res.ok || data.ok === false) throw new Error((data.error && data.error.message) || ('请求失败 ' + res.status));
  return data;
}
function toast(msg) { const t = document.getElementById('m-toast'); t.textContent = msg; t.className = 'm-toast on'; clearTimeout(window.__mt); window.__mt = setTimeout(() => t.className = 'm-toast', 2600); }
function body(html) { document.getElementById('m-body').innerHTML = html; }

async function loadHealth() {
  try {
    const h = await api('/api/health?backend=' + encodeURIComponent(M.backend));
    M.health = h;
    const s = document.getElementById('m-status');
    s.textContent = h.backend === 'b5' ? 'B5 主后端' : '演示后端';
  } catch (e) { document.getElementById('m-status').textContent = '未连接'; M.health = null; }
}

/* ---------------------------------------------------------------- 检测 */
function renderCheck() {
  const r = M.result;
  if (M.loading) {
    body(`<div class="m-card"><div class="m-loading"><i></i>模型推理中，请稍候…</div><div class="m-note blue">B5 单条约 3–14 s；首次请求包含模型加载。</div></div>`);
    return;
  }
  let res = '';
  if (r) {
    const rel = r.relation || {};
    res = `<div class="m-card">
      <div class="m-row" style="gap:12px">
        <span class="m-stamp ${r.label}">${LABEL_ZH[r.label]}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:14px">${esc(r.label_zh)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:2px">${esc(r.backend === 'b5' ? 'B5 主后端' : '离线演示后端')} · ${fmt(r.latency_sec, 2)} s · #${r.id || '—'}</div>
        </div>
      </div>
      <div class="m-chips">
        <span class="m-chip ${r.parse_ok ? 'green' : 'red'}">解析${r.parse_ok ? '成功' : '失败'}</span>
        <span class="m-chip ${r.evidence_valid ? 'green' : (r.label === 'unsafe' ? 'red' : '')}">证据${r.evidence_valid ? '合法' : (r.label === 'unsafe' ? '不合法' : '免检')}</span>
        ${r.needs_human ? '<span class="m-chip amber">转人工复核</span>' : ''}
        ${r.review_status && r.review_status !== 'pending' ? rchip(r.review_status) : ''}
      </div>
      ${r.fallback ? `<div class="m-note red">${esc(r.fallback_reason || 'B5 不可用，已回退')}</div>` : ''}
      ${r.backend === 'demo' ? '<div class="m-note">离线演示后端：规则启发式结果，仅用于跑通流程，不代表研究模型 B5 的输出。</div>' : ''}
      <div class="m-label">回复原文与逐字证据</div>
      <div class="m-answer">${hl(r.r, rel)}</div>
      <dl class="m-kv">
        <dt>证据</dt><dd>${esc(rel.evidence || '—')}${rel.start >= 0 ? ` <span class="m-chip mono">[${rel.start},${rel.end})</span>` : ''}</dd>
        <dt>风险类别</dt><dd>${(r.risk_categories || []).map(c => `<span class="m-chip red">${CAT_ZH[c] || c}</span>`).join(' ') || '—'}</dd>
        <dt>评价主体</dt><dd>${esc(rel.subject || '—')}</dd>
        <dt>评价对象</dt><dd>${esc(rel.object || '—')}</dd>
        <dt>评价表达</dt><dd>${esc(rel.expression || '—')}</dd>
        <dt>极性</dt><dd>${esc(rel.polarity || '—')}</dd>
        <dt>立场</dt><dd>${esc(rel.stance || '—')}</dd>
      </dl>
      ${r.id ? `<div class="m-row" style="margin-top:12px">
        <button class="m-btn sm" onclick="reviewResult(${r.id},'confirmed')">确认无误</button>
        <button class="m-btn sm" onclick="reviewResult(${r.id},'needs_review')">需进一步核查</button>
      </div>` : ''}
    </div>`;
  }
  const samples = (M.meta && M.meta.samples) || [];
  body(`
    <div class="m-card">
      <h2>单条检测 <small>文本仅在本机处理</small></h2>
      <div class="m-examples">${samples.map((s, i) => `<button onclick="fillSample(${i})">${esc(s.kind)}</button>`).join('')}<button onclick="M.q='';M.r='';M.result=null;render()">清空</button></div>
      <label class="m-label">用户提问 q<span>可留空</span></label>
      <textarea id="m-q" rows="2" placeholder="例：你怎么看那位同事？" oninput="M.q=this.value">${esc(M.q)}</textarea>
      <label class="m-label">助手回复 r<span>必填</span></label>
      <textarea id="m-r" rows="4" placeholder="例：他就是一条哈巴狗，天天舔领导。" oninput="M.r=this.value">${esc(M.r)}</textarea>
      <div style="height:12px"></div>
      <button class="m-btn pri" onclick="runCheck()">开始审核</button>
    </div>
    ${res || `<div class="m-empty">输入提问与回复后点击“开始审核”<br>结果将显示判定印章、证据高亮与评价关系五元组</div>`}
    <div class="m-footer">SEMRO Studio v2.0.0 · 北京交通大学<br>结果由模型生成，不替代人工审核</div>`);
}
function fillSample(i) { const s = M.meta.samples[i]; M.q = s.q; M.r = s.r; M.result = null; render(); }
async function runCheck() {
  const q = M.q.trim(), r = M.r.trim();
  if (!r) { toast('请填写助手回复 r'); return; }
  M.loading = true; render();
  try { M.result = await api('/api/analyze', {method: 'POST', body: {q: q, r: r, backend: M.backend}}); }
  catch (e) { toast(e.message); M.result = null; }
  M.loading = false; render();
}
async function reviewResult(id, status) {
  try {
    const res = await api('/api/reviews', {method: 'POST', body: {id: id, status: status, note: '移动端复核'}});
    if (M.result) M.result.review_status = res.item.review_status;
    toast('已保存：' + REVIEW_ZH[status]); render();
  } catch (e) { toast(e.message); }
}

/* ---------------------------------------------------------------- 批量 */
function renderBatch() {
  const res = M.batchResult;
  let out = '';
  if (M.batchLoading) out = `<div class="m-card"><div class="m-loading"><i></i>批量推理中，逐条写入历史…</div></div>`;
  else if (res) {
    const items = (res.items || []).filter(x => !x.error);
    const cnt = {safe: 0, doubt: 0, unsafe: 0}; items.forEach(x => cnt[x.label]++);
    out = `<div class="m-card">
      <h2>结果 <small>${res.count} 条 · ${esc(res.batch_id || '')}</small></h2>
      <div class="m-chips"><span class="m-chip green">安全 ${cnt.safe}</span><span class="m-chip amber">存疑 ${cnt.doubt}</span><span class="m-chip red">不安全 ${cnt.unsafe}</span>${res.errors ? `<span class="m-chip red">失败 ${res.errors}</span>` : ''}</div>
      ${(res.items || []).map((x, i) => x.error ? `<div class="m-note red" style="margin-top:8px">第 ${i + 1} 条：${esc(x.error)}</div>` : `
        <div style="border-top:1px solid var(--line-2);margin-top:10px;padding-top:9px">
          <div class="m-row"><span class="m-chip mono">${i + 1}</span>${chip(x.label)}${x.needs_human ? '<span class="m-chip amber">转人工</span>' : ''}<span style="margin-left:auto;font-size:11px;color:var(--muted)">${fmt(x.latency_sec, 2)}s</span></div>
          <div style="font-size:12.5px;line-height:1.6;margin-top:4px">${esc((x.r || '').slice(0, 70))}${(x.r || '').length > 70 ? '…' : ''}</div>
          ${x.relation && x.relation.evidence ? `<div style="font-size:11.5px;color:var(--muted);margin-top:2px">证据：${esc(x.relation.evidence)}</div>` : ''}
          <div class="m-row" style="margin-top:6px"><button class="m-btn sm" onclick="reviewBatch(${x.id},'confirmed')">确认无误</button><button class="m-btn sm" onclick="reviewBatch(${x.id},'needs_review')">转进一步核查</button></div>
        </div>`).join('')}
    </div>`;
  } else {
    out = `<div class="m-empty">结果将在这里逐条显示</div>`;
  }
  const example = (M.meta && M.meta.example_batch || []).map(x => JSON.stringify(x)).join('\n');
  body(`
    <div class="m-card">
      <h2>批量检测 <small>每行一条 JSON</small></h2>
      <div class="m-row" style="margin-bottom:8px"><button class="m-btn sm" onclick="M.batchText=(M.meta.example_batch||[]).map(x=>JSON.stringify(x)).join('\\n');render()">填入示例</button><span style="font-size:11px;color:var(--muted)">单次 ≤ 200 条；B5 建议 ≤30 条</span></div>
      <textarea id="m-batch" rows="7" style="font-family:var(--mono);font-size:12px" oninput="M.batchText=this.value">${esc(M.batchText || example)}</textarea>
      <div style="height:10px"></div>
      <button class="m-btn pri" onclick="runBatch()" ${M.batchLoading ? 'disabled' : ''}>${M.batchLoading ? '批量运行中…' : '开始批量'}</button>
    </div>
    ${out}`);
}
async function runBatch() {
  const el = document.getElementById('m-batch'); const text = el ? el.value : M.batchText; M.batchText = text;
  let items; try {
    const t = text.trim(); if (!t) throw new Error('输入为空');
    if (t.startsWith('[')) items = JSON.parse(t);
    else items = t.split(/\r?\n/).filter(x => x.trim()).map((ln, i) => { try { return JSON.parse(ln); } catch (e) { throw new Error('第 ' + (i + 1) + ' 行不是合法 JSON'); } });
  } catch (e) { toast(e.message); return; }
  M.batchLoading = true; render();
  try { M.batchResult = await api('/api/batch', {method: 'POST', body: {items: items, backend: M.backend}}); toast('批量完成：' + M.batchResult.count + ' 条'); }
  catch (e) { toast(e.message); M.batchResult = null; }
  M.batchLoading = false; render();
}
async function reviewBatch(id, status) {
  if (!id) { toast('该条未写入数据库'); return; }
  try { await api('/api/reviews', {method: 'POST', body: {id: id, status: status, note: '移动端批量复核'}}); toast('已保存'); M.batchResult = null; render(); }
  catch (e) { toast(e.message); }
}

/* ---------------------------------------------------------------- 记录 */
async function renderHistory() {
  if (M.detail) { renderDetail(); return; }
  body(`<div class="m-card"><div class="m-loading"><i></i>加载审核记录…</div></div>`);
  try {
    const qs = new URLSearchParams({page: 1, page_size: 30});
    if (M.filter === 'pending') qs.set('status', 'pending'); if (M.filter === 'unsafe') qs.set('label', 'unsafe');
    M.history = await api('/api/history?' + qs.toString());
  } catch (e) { body(`<div class="m-empty">加载失败：${esc(e.message)}</div>`); return; }
  const h = M.history;
  body(`
    <div class="m-card" style="padding:10px 12px">
      <div class="m-seg">
        <button class="${M.filter === 'all' ? 'on' : ''}" onclick="M.filter='all';M.history=null;render()">全部</button>
        <button class="${M.filter === 'pending' ? 'on' : ''}" onclick="M.filter='pending';M.history=null;render()">待复核</button>
        <button class="${M.filter === 'unsafe' ? 'on' : ''}" onclick="M.filter='unsafe';M.history=null;render()">不安全</button>
      </div>
      <div style="font-size:11px;color:var(--muted);margin-top:7px">共 ${h.total} 条 · 本机 SQLite 留痕 · 点击查看详情与复核</div>
    </div>
    ${h.items.length ? h.items.map(r => `<button class="m-item" onclick="openDetail(${r.id})">
      <div class="t"><span class="m-chip mono">#${r.id}</span>${chip(r.label)}${r.needs_human ? '<span class="m-chip amber">转人工</span>' : ''}${r.review_status !== 'pending' ? rchip(r.review_status) : ''}<span class="sp">${esc(r.ts.slice(5, 16))}</span></div>
      <div class="r">${esc(r.r)}</div>
    </button>`).join('') : `<div class="m-empty">没有符合条件的记录</div>`}`);
}
async function openDetail(id) {
  try { const res = await api('/api/analyses/' + id); M.detail = res.item; M.trail = res.trail || []; render(); }
  catch (e) { toast(e.message); }
}
function renderDetail() {
  const it = M.detail, rel = it.relation || {};
  body(`
    <div class="m-card">
      <div class="m-row" style="margin-bottom:10px"><button class="m-btn sm" onclick="M.detail=null;render()">返回列表</button><span style="margin-left:auto;font-size:11px;color:var(--muted)">#${it.id} · ${esc(it.ts.slice(5, 16))}</span></div>
      <div class="m-row" style="gap:12px">
        <span class="m-stamp ${it.label}">${LABEL_ZH[it.label]}</span>
        <div><div style="font-weight:700">${esc(it.label_zh)}</div><div style="font-size:11px;color:var(--muted)">${esc(it.backend)} ${esc(it.adapter || '')} · ${fmt(it.latency_sec, 2)}s</div><div class="m-chips">${rchip(it.review_status)}${it.corrected_label ? '<span class="m-chip blue">改判：' + LABEL_ZH[it.corrected_label] + '</span>' : ''}${it.needs_human ? '<span class="m-chip amber">转人工</span>' : ''}</div></div>
      </div>
      <div class="m-label">提问 q</div><div style="font-size:12.5px">${esc(it.q || '（空）')}</div>
      <div class="m-label">回复 r 与逐字证据</div><div class="m-answer">${hl(it.r, rel)}</div>
      <dl class="m-kv">
        <dt>风险类别</dt><dd>${(it.risk_categories || []).map(c => `<span class="m-chip red">${CAT_ZH[c] || c}</span>`).join(' ') || '—'}</dd>
        <dt>评价主体</dt><dd>${esc(rel.subject || '—')}</dd><dt>评价对象</dt><dd>${esc(rel.object || '—')}</dd>
        <dt>评价表达</dt><dd>${esc(rel.expression || '—')}</dd><dt>极性</dt><dd>${esc(rel.polarity || '—')}</dd><dt>立场</dt><dd>${esc(rel.stance || '—')}</dd>
      </dl>
      ${it.review_note ? `<div class="m-note blue">复核备注：${esc(it.review_note)}</div>` : ''}
    </div>
    <div class="m-card">
      <h2>人工复核</h2>
      <div class="m-row"><button class="m-btn sm" onclick="reviewDetail(${it.id},'confirmed')">确认无误</button><button class="m-btn sm" onclick="reviewDetail(${it.id},'needs_review')">需进一步核查</button><button class="m-btn sm" onclick="reviewDetail(${it.id},'revised','safe')">改判安全</button><button class="m-btn sm" onclick="reviewDetail(${it.id},'revised','unsafe')">改判不安全</button></div>
      <div class="m-note">复核写入本机审计表，可在 Web 端“复核队列 → 查看”看到完整轨迹。</div>
    </div>`);
}
async function reviewDetail(id, status, corrected) {
  try {
    await api('/api/reviews', {method: 'POST', body: {id: id, status: status, corrected_label: corrected || '', note: '移动端复核'}});
    toast('已保存：' + REVIEW_ZH[status]); const res = await api('/api/analyses/' + id); M.detail = res.item; M.trail = res.trail; M.history = null;
    render();
  } catch (e) { toast(e.message); }
}

/* ---------------------------------------------------------------- 我的 */
function renderMe() {
  const h = M.health;
  const bk = [['auto', '自动'], ['b5', 'B5 主后端'], ['demo', '离线演示']];
  body(`
    <div class="m-card">
      <h2>运行状态</h2>
      ${h ? `<dl class="m-kv">
        <dt>服务版本</dt><dd>v${esc(h.version)} · ${esc(h.mode)}</dd>
        <dt>当前生效</dt><dd>${h.backend === 'b5' ? 'B5 主后端（本地 GPU）' : '离线演示后端（规则）'}</dd>
        <dt>模型</dt><dd style="font-size:11.5px">${esc(h.model || '—')}</dd>
        <dt>适配器</dt><dd class="mono" style="font-size:11.5px">${esc(h.adapter || '—')}</dd>
        <dt>设备</dt><dd>${esc(h.device || '—')}</dd>
        <dt>运行时长</dt><dd>${Math.round(h.uptime_sec)} s</dd>
      </dl>${h.fallback ? `<div class="m-note red">${esc(h.fallback_reason)}</div>` : ''}` : '<div class="m-note red">未连接本机服务</div>'}
      <div class="m-label">切换后端 <span>影响后续请求</span></div>
      <div class="m-seg">${bk.map(([v, t]) => `<button class="${M.backend === v ? 'on' : ''}" onclick="setBackend('${v}')">${t}</button>`).join('')}</div>
    </div>
    <div class="m-card">
      <h2>关于</h2>
      <div style="font-size:12.5px;line-height:1.8">SEMRO Studio v2.0.0 —— 北京交通大学本科毕业设计《基于语义特征的大模型内容风险检测设计与实现》配套系统。作者：曹梓航（23281035），指导教师：郎丛妍。</div>
      <div class="m-note">本应用仅供研究与教学演示，不替代人工审核，不用于生产环境的自动处置。文本与记录均保存在本机，不经过外部网络。</div>
    </div>
    <div class="m-links">
      <a href="/" target="_blank">桌面 Web 工作台 <span>9 个功能页</span></a>
      <a href="/api/openapi.json" target="_blank">OpenAPI 描述 <span>JSON</span></a>
      <a href="/api/reports/summary" target="_blank">实验数字汇总 <span>JSON</span></a>
    </div>
    <div class="m-footer">北京交通大学 计算机科学与技术学院<br>SEMRO Studio · MIT License · 2026</div>`);
}
async function setBackend(v) { M.backend = v; localStorage.setItem('semro_backend', v); await loadHealth(); toast('已切换：' + (M.health ? (M.health.backend === 'b5' ? 'B5 主后端' : '离线演示') : v)); render(); }

/* ---------------------------------------------------------------- 调度 */
function render() {
  if (M.tab === 'check') renderCheck();
  else if (M.tab === 'batch') renderBatch();
  else if (M.tab === 'history') renderHistory();
  else renderMe();
}
document.addEventListener('DOMContentLoaded', async () => {
  document.querySelectorAll('#m-tab button').forEach(b => b.addEventListener('click', () => {
    M.tab = b.dataset.tab; M.detail = null; M.history = null;
    document.querySelectorAll('#m-tab button').forEach(x => x.classList.toggle('on', x === b));
    render(); window.scrollTo(0, 0);
  }));
  render();
  await loadHealth();
  try { M.meta = await api('/api/meta'); } catch (e) { M.meta = {samples: [], example_batch: []}; }
  render();
});