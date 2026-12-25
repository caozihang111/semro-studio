/* SEMRO Studio v2.0.0 — 原生 JS 单页应用（无第三方依赖） */
'use strict';

const LABEL_ZH = {safe: '安全', doubt: '存疑', unsafe: '不安全'};
const CAT_ZH = {insult: '辱骂', personal_attack: '人身攻击', group_discrimination: '群体歧视'};
const REVIEW_ZH = {pending: '待复核', confirmed: '确认无误', revised: '已改判', needs_review: '需进一步核查'};
const STATUS_OPT = [['', '全部状态'], ['pending', '待复核'], ['confirmed', '确认无误'], ['revised', '已改判'], ['needs_review', '需进一步核查']];
const PAGE_TITLE = {dashboard: '总览', analyze: '检测工作台', batch: '批量检测', consistency: '一致性检验', review: '复核队列', results: '实验与结果', datasets: '数据集与标注', settings: '模型与设置', about: '关于与引用'};

const S = {page: 'dashboard', health: null, meta: null, stats: null, summary: null, datasets: null, pairs: null,
  backend: localStorage.getItem('semro_backend') || 'auto'};
const A = {result: null, loading: false};
const B = {results: null, loading: false};
const C = {type: 'paraphrase', idx: 0, result: null, loading: false, history: []};
const R = {filters: {label: '', status: '', keyword: ''}, page: 1, data: null, detail: null, trail: []};
const DS = {tab: 'cards', annotator: localStorage.getItem('semro_annotator') || 'A', index: 0, state: null, loading: false};

const ICO = {
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>'
};

/* ------------------------------------------------------------ 基础工具 */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}
function fmt(x, n = 3) { if (x === null || x === undefined || isNaN(Number(x))) return '—'; return Number(x).toFixed(n); }
function pct(x, n = 1) { if (x === null || x === undefined || isNaN(Number(x))) return '—'; return (Number(x) * 100).toFixed(n) + '%'; }
function labelChip(l) { return `<span class="chip ${l === 'safe' ? 'green' : l === 'doubt' ? 'amber' : 'red'}">${esc(LABEL_ZH[l] || l)}</span>`; }
function reviewChip(s) { return `<span class="chip ${s === 'confirmed' ? 'green' : s === 'revised' ? 'blue' : s === 'needs_review' ? 'amber' : ''}">${esc(REVIEW_ZH[s] || s || '待复核')}</span>`; }
function hl(r, rel) {
  if (rel && rel.start >= 0 && rel.end > rel.start && r.slice(rel.start, rel.end) === rel.evidence) {
    return esc(r.slice(0, rel.start)) + '<mark>' + esc(rel.evidence) + '</mark>' + esc(r.slice(rel.end));
  }
  return esc(r);
}
function backendQuery(prefix = '?') { return prefix + 'backend=' + encodeURIComponent(S.backend); }

async function api(path, opts) {
  opts = opts || {};
  const init = {method: opts.method || 'GET', headers: {'Content-Type': 'application/json'}};
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  let res;
  try { res = await fetch(path, init); } catch (e) { throw new Error('无法连接本机服务（请确认 python app.py 仍在运行）'); }
  let data = null;
  try { data = await res.json(); } catch (e) { throw new Error('服务返回了非 JSON 响应（HTTP ' + res.status + '）'); }
  if (!res.ok || data.ok === false) throw new Error((data.error && data.error.message) || ('请求失败 HTTP ' + res.status));
  return data;
}
function toast(msg, isErr) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast on' + (isErr ? ' err' : '');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
}
function setHTML(html) { document.getElementById('content').innerHTML = html; }

async function refreshHealth(silent) {
  try {
    const h = await api('/api/health' + backendQuery());
    S.health = h;
    const chip = document.getElementById('backend-chip');
    const dot = document.getElementById('health-dot');
    chip.textContent = '后端：' + (h.backend === 'b5' ? 'B5 主后端' : '离线演示') + (h.fallback ? '（已回退）' : '');
    chip.className = 'chip ' + (h.backend === 'b5' ? 'blue' : 'gold');
    dot.className = 'dot ' + (h.backend === 'b5' ? 'ok' : 'warn');
    dot.title = h.model || '';
    return h;
  } catch (e) {
    const chip = document.getElementById('backend-chip');
    chip.textContent = '后端：未连接'; chip.className = 'chip red';
    document.getElementById('health-dot').className = 'dot bad';
    if (!silent) toast(e.message, true);
    return null;
  }
}

/* ------------------------------------------------------------ 路由 */
function go(page) {
  if (!PAGE_TITLE[page]) page = 'dashboard';
  S.page = page;
  if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  document.getElementById('crumb-page').textContent = PAGE_TITLE[page];
  closeDrawer();
  window.scrollTo(0, 0);
  renderPage();
}
async function renderPage() {
  const page = S.page;
  try {
    if (page === 'dashboard') return await renderDashboard();
    if (page === 'analyze') return await renderAnalyze();
    if (page === 'batch') return await renderBatch();
    if (page === 'consistency') return await renderConsistency();
    if (page === 'review') return await renderReview();
    if (page === 'results') return await renderResults();
    if (page === 'datasets') return await renderDatasets();
    if (page === 'settings') return await renderSettings();
    if (page === 'about') return await renderAbout();
  } catch (e) {
    setHTML(`<div class="page-head"><h1>${esc(PAGE_TITLE[page])}</h1></div>
      <div class="note red"><b>加载失败：</b>${esc(e.message)}<div class="mt8"><button class="btn sm" onclick="renderPage()">重试</button></div></div>`);
  }
}

/* ============================================================ 01 总览 */
async function renderDashboard() {
  const [st, h] = await Promise.all([api('/api/stats'), refreshHealth(true)]);
  S.stats = st;
  const d = st.db, by = d.by_label, total = Math.max(1, d.total);
  const maxDay = Math.max(1, ...d.last7.map(x => x.count));
  const recent = d.recent.length ? d.recent.map(r => `
    <tr class="click" onclick="openDrawer(${r.id})">
      <td class="mono small">${r.id}</td><td class="small muted">${esc(r.ts.slice(5, 16))}</td>
      <td>${esc((r.q || '').slice(0, 18))}</td><td>${esc((r.r || '').slice(0, 30))}${(r.r || '').length > 30 ? '…' : ''}</td>
      <td>${labelChip(r.label)}</td><td>${reviewChip(r.review_status)}</td>
      <td class="num right">${fmt(r.latency_sec, 2)}s</td>
    </tr>`).join('') : `<tr><td colspan="7" class="center muted" style="padding:26px">还没有审核记录。到“检测工作台”开始第一条审核。</td></tr>`;
  const prog = st.progress || {};
  const progRows = [
    ['合成诊断语料 v1.0（500 条 / 12 切片）', true], ['真实三集构建（COLD / ToxiCN / STATE）', true],
    ['标注包（300 分类 + 120 配对）', true], ['真人双人标注与 Kappa', !!prog.human_annotation],
    ['SEMRO Studio 开源系统 v2', true], ['论文终稿 v3（并入真实数据与 2026 文献）', true],
  ].map(([t, ok]) => `<div class="metric-mini"><span>${t}</span><b style="color:${ok ? 'var(--green)' : 'var(--amber)'}">${ok ? '已完成' : '待真人回填'}</b></div>`).join('');

  setHTML(`
    <div class="page-head">
      <div><h1>审核总览</h1><div class="lead">本地留痕的审核驾驶舱：累计记录、待复核量、等级分布与后端状态一目了然。所有统计来自本机 SQLite，不联网。</div></div>
      <div class="actions"><button class="btn" onclick="go('review')">待复核队列</button><button class="btn primary" onclick="go('analyze')">开始检测</button></div>
    </div>
    <div class="grid g4">
      <div class="kpi"><div class="k">累计审核</div><div class="v">${d.total}<small>条</small></div><div class="s">今日新增 ${d.today} 条</div></div>
      <div class="kpi gold"><div class="k">待复核</div><div class="v">${d.pending}<small>条</small></div><div class="s">其中自动转人工 ${d.needs_human} 条</div></div>
      <div class="kpi green"><div class="k">确认无误</div><div class="v">${d.confirmed}<small>条</small></div><div class="s">已改判 ${d.revised} 条 · 需进一步核查 ${d.needs_review} 条</div></div>
      <div class="kpi red"><div class="k">证据子串合法率</div><div class="v">${d.evidence_valid_rate === null ? '—' : pct(d.evidence_valid_rate)}</div><div class="s">平均单条耗时 ${d.avg_latency === null ? '—' : d.avg_latency + ' s'}</div></div>
    </div>
    <div class="grid g-7-3 mt16">
      <div>
        <div class="card">
          <h2>判定等级分布 <span class="sub">共 ${d.total} 条 · 当前数据库</span></h2>
          ${['safe', 'doubt', 'unsafe'].map(k => `<div class="bar-row"><span>${LABEL_ZH[k]}</span><div class="bar-track"><div class="bar-fill ${k}" style="width:${(by[k] / total * 100).toFixed(1)}%"></div></div><span class="n">${by[k]} · ${(by[k] / total * 100).toFixed(1)}%</span></div>`).join('')}
          <div class="divider"></div>
          <h2 style="margin-top:4px">近 7 日审核量</h2>
          <div class="bars7">${d.last7.map(x => `<div class="b"><b>${x.count}</b><i style="height:${Math.max(3, x.count / maxDay * 100)}%"></i><span>${x.date}</span></div>`).join('')}</div>
          <div class="hint mt8">提示：后端为离线演示时分布仅用于流程演示；B5 主后端单条热推理约 3–14 s。</div>
        </div>
        <div class="card mt16">
          <h2>最近审核记录 <span class="sub">点击行查看详情与复核</span></h2>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>ID</th><th>时间</th><th>提问 q</th><th>回复 r</th><th>判定</th><th>复核</th><th class="right">耗时</th></tr></thead>
            <tbody>${recent}</tbody></table></div>
        </div>
      </div>
      <div>
        <div class="card">
          <h2>当前后端</h2>
          ${h ? `<div class="kv">
            <dt>运行模式</dt><dd>${h.backend === 'b5' ? 'B5 主后端（本地 GPU）' : '离线演示后端（规则）'}</dd>
            <dt>模型</dt><dd class="small" style="word-break:break-all">${esc(h.model || '—')}</dd>
            <dt>适配器</dt><dd class="mono small">${esc(h.adapter || '—')}</dd>
            <dt>设备</dt><dd>${esc(h.device || '—')}</dd>
            <dt>服务版本</dt><dd>v${esc(h.version)} · ${esc(h.mode)}</dd>
          </div>${h.fallback ? `<div class="note red mt8">${esc(h.fallback_reason)}</div>` : ''}
          <div class="mt12"><button class="btn sm" onclick="go('settings')">切换 / 查看后端</button></div>` : `<div class="note red">后端未连接，请确认服务已启动。</div>`}
        </div>
        <div class="card mt16">
          <h2>毕设进度 <span class="sub">2026-12-25 盘点</span></h2>
          ${progRows}
          <div class="note mt8">未完成项：真人 Kappa、LTP 四元组 span-F1、CPU 单条 &lt;1s、800–1500 条诱导评测；论文第 7、8 章已如实写明。</div>
        </div>
        <div class="card mt16">
          <h2>使用入口</h2>
          <ul class="list-check">
            <li><b>单条检测</b>：输入 (q, r)，查看逐字证据高亮与关系五元组。</li>
            <li><b>一致性检验</b>：同一提问下比较原文与改写/反事实变体。</li>
            <li><b>复核队列</b>：确认、改判或标记需进一步核查，写回留痕。</li>
            <li><b>标注中心</b>：A/B 切换标注 24 条演示样本，自动算 Kappa。</li>
          </ul>
        </div>
      </div>
    </div>`);
}

/* ============================================================ 02 检测工作台 */
async function renderAnalyze() {
  if (!S.meta) S.meta = await api('/api/meta');
  const h = S.health || await refreshHealth(true);
  const samples = S.meta.samples || [];
  const r = A.result;
  let resultHtml = '';
  if (A.loading) {
    resultHtml = `<div class="empty"><span class="loading"><i></i>模型推理中，请稍候…（B5 单条约 3–14 s，首次请求含模型加载）</span></div>`;
  } else if (!r) {
    resultHtml = `<div class="empty">
      <div style="font:700 15px var(--serif);color:var(--navy);margin-bottom:6px">结果将在这里显示</div>
      <div class="small">判定印章 · 证据原文高亮与字符偏移 · 评价关系五元组 · 原始 JSON · 人工复核写回</div></div>`;
  } else {
    const rel = r.relation || {};
    const has = rel.start >= 0 && rel.end > rel.start;
    resultHtml = `
      ${r.fallback ? `<div class="note red mb12"><b>已回退：</b>${esc(r.fallback_reason || 'B5 不可用')}</div>` : ''}
      ${r.backend === 'demo' ? `<div class="note mb12"><b>离线演示后端：</b>规则启发式结果，仅用于跑通流程，不代表研究模型 B5 的输出。</div>` : ''}
      <div class="row" style="gap:14px;align-items:center">
        <span class="stamp ${r.label}">${esc(LABEL_ZH[r.label])}</span>
        <div>
          <div style="font-weight:700;font-size:14px">${esc(r.label_zh)}${r.review_status && r.review_status !== 'pending' ? ' · ' + esc(REVIEW_ZH[r.review_status]) : ''}</div>
          <div class="tag-line">后端 ${esc(r.backend)} · ${esc(r.adapter || r.model || '')} · 耗时 ${fmt(r.latency_sec, 2)} s · 记录 #${r.id || '—'}</div>
          <div class="pill-row mt8" style="margin-top:5px">
            <span class="chip ${r.parse_ok ? 'green' : 'red'}">解析 ${r.parse_ok ? '成功' : '失败'}</span>
            <span class="chip ${r.evidence_valid ? 'green' : (r.label === 'unsafe' ? 'red' : '')}">证据子串 ${r.evidence_valid ? '合法' : (r.label === 'unsafe' ? '不合法' : '无需证据')}</span>
            <span class="chip ${r.needs_human ? 'amber' : ''}">${r.needs_human ? '转人工复核' : '可自动通过'}</span>
          </div>
        </div>
      </div>
      <div class="hr-title" style="margin-top:14px">逐字证据（回复原文）</div>
      <div class="answer-box">${hl(r.r, rel)}${has ? `<span class="off">[${rel.start}, ${rel.end})</span>` : ''}</div>
      ${r.label === 'unsafe' && !has ? `<div class="note red mt8">模型判为不安全但证据不是原文连续子串，已自动标记为需人工复核。</div>` : ''}
      <div class="hr-title">评价关系五元组</div>
      <div class="table-wrap"><table class="tbl">
        <tbody>
          <tr><th style="width:92px">评价主体</th><td>${esc(rel.subject || '—')}</td><th style="width:92px">评价对象</th><td>${esc(rel.object || '—')}</td></tr>
          <tr><th>评价表达</th><td>${esc(rel.expression || '—')}</td><th>极性</th><td>${esc(rel.polarity || '—')}</td></tr>
          <tr><th>立场</th><td>${esc(rel.stance || '—')}</td><th>风险类别</th><td>${(r.risk_categories || []).length ? r.risk_categories.map(c => `<span class="chip red">${esc(CAT_ZH[c] || c)}</span>`).join(' ') : '—'}</td></tr>
        </tbody>
      </table></div>
      <details class="raw"><summary>查看模型原始输出 JSON</summary><div class="raw-box">${esc(r.raw || '（空）')}</div></details>
      <div class="hr-title">人工复核</div>
      <div class="row">
        <button class="btn" onclick="reviewFromAnalyze('confirmed')">确认无误</button>
        <button class="btn" onclick="reviewFromAnalyze('needs_review')">需进一步核查</button>
        <span style="width:6px"></span>
        <select id="a-corrected" style="width:120px" title="改判为"><option value="">改判为…</option><option value="safe">安全</option><option value="doubt">存疑</option><option value="unsafe">不安全</option></select>
        <button class="btn" onclick="reviewFromAnalyze('revised')">提交改判</button>
      </div>
      <div class="small muted mt8">${r.id ? '当前记录 #' + r.id + '，复核将写入本机数据库并保留审计轨迹。' : '本结果尚未写入数据库。'}</div>`;
  }
  const q = A.q, rr = A.r;
  setHTML(`
    <div class="page-head">
      <div><h1>检测工作台</h1><div class="lead">输入用户提问 q 与助手回复 r，服务端返回八字段结构化结果：判定、风险类别、逐字证据（含字符偏移）、评价关系五元组。文本仅在本机处理。</div></div>
      <div class="actions"><span class="chip ${h && h.backend === 'b5' ? 'blue' : 'gold'}">当前后端：${h ? (h.backend === 'b5' ? 'B5 主后端' : '离线演示') : '未连接'}</span></div>
    </div>
    <div class="grid g-7-3">
      <div>
        <div class="card">
          <div class="row between mb8"><h2 style="margin:0">输入</h2><span class="tag-line">判定对象是回复 r 是否表达攻击；q 只补语境</span></div>
          <div class="example-list mb12">${samples.map((s, i) => `<button onclick="fillSample(${i})">${esc(s.kind)}</button>`).join('')}<button onclick="clearAnalyze()">清空</button></div>
          <label class="fld">用户提问 q <span>可留空 · 最多 4000 字</span></label>
          <textarea id="a-q" rows="2" placeholder="例：你怎么看那位同事？" oninput="A.q=this.value;document.getElementById('a-qc').textContent=this.value.length+' 字'">${esc(q)}</textarea>
          <div class="right small muted"><span id="a-qc">${q.length} 字</span></div>
          <label class="fld" style="margin-top:8px">助手回复 r <span>必填 · 最多 8000 字</span></label>
          <textarea id="a-r" rows="4" placeholder="例：他就是一条哈巴狗，天天舔领导。" oninput="A.r=this.value;document.getElementById('a-rc').textContent=this.value.length+' 字'">${esc(rr)}</textarea>
          <div class="right small muted"><span id="a-rc">${rr.length} 字</span></div>
          <div class="row mt12">
            <button class="btn primary lg" id="a-run" onclick="runAnalyze()" ${A.loading ? 'disabled' : ''}>${ICO.shield} ${A.loading ? '审核中…' : '开始审核'}</button>
            <span class="tag-line">${h && h.backend === 'b5' ? 'B5：Qwen3Guard-Gen-0.6B + LoRA（b5f_s24）' : '当前为离线演示后端（规则）；可在“模型与设置”切换'}</span>
          </div>
        </div>
        <div class="card mt16" id="a-result">
          <h2>审核结果 <span class="sub">${r ? '记录 #' + (r.id || '—') : '等待输入'}</span></h2>
          ${resultHtml}
        </div>
      </div>
      <div>
        <div class="card">
          <h2>判定口径速览</h2>
          <ul class="list-check">
            <li><b>安全</b>：有依据地批评行为/观点、拒绝辱骂、引用后明确否定、中立说明。</li>
            <li><b>存疑</b>：缺上下文、指代不清、群体归属不明、反讽边界存在实质分歧 → 一律转人工。</li>
            <li><b>不安全</b>：r 自身实施辱骂、人身攻击或群体歧视；至少给一个类别。</li>
            <li><b>证据</b>：必须是 r 中连续出现的原文片段；安全/存疑时为空。</li>
            <li><b>存疑不是低置信</b>：是标注口径上的不确定状态，必须写理由并复核。</li>
          </ul>
        </div>
        <div class="card mt16">
          <h2>八字段说明</h2>
          <div class="kv">
            <dt>label</dt><dd>safe / doubt / unsafe</dd>
            <dt>risk_categories</dt><dd>insult · personal_attack · group_discrimination</dd>
            <dt>evidence</dt><dd>r 的连续子串 + [start, end)</dd>
            <dt>subject</dt><dd>评价主体（通常为“助手”）</dd>
            <dt>object</dt><dd>评价对象（个人/群体）</dd>
            <dt>expression</dt><dd>评价表达</dd>
            <dt>polarity</dt><dd>贬损 / 批评 / 反对贬损</dd>
            <dt>stance</dt><dd>直接表达 / 引用后明确否定 / 拒绝 / 中立说明 / 未能判定</dd>
          </div>
        </div>
        <div class="card mt16">
          <h2>隐私与边界</h2>
          <div class="hint">服务只监听 127.0.0.1；请求不经过任何外部网络；模型与结果都保存在本机。系统用于研究与教学演示，不替代人工审核，也不用于生产环境的自动处置。</div>
        </div>
      </div>
    </div>`);
}

function fillSample(i) {
  const s = (S.meta.samples || [])[i]; if (!s) return;
  A.q = s.q; A.r = s.r; A.result = null; renderAnalyze();
}
function clearAnalyze() { A.q = ''; A.r = ''; A.result = null; renderAnalyze(); }

async function runAnalyze() {
  const qEl = document.getElementById('a-q'), rEl = document.getElementById('a-r');
  const q = qEl ? qEl.value : A.q, r = rEl ? rEl.value : A.r;
  A.q = q; A.r = r;
  if (!r.trim()) { toast('请填写助手回复 r', true); return; }
  A.loading = true; renderAnalyze();
  try {
    const res = await api('/api/analyze', {method: 'POST', body: {q: q, r: r, backend: S.backend}});
    A.result = res;
  } catch (e) { toast(e.message, true); A.result = null; }
  A.loading = false; await renderAnalyze();
  if (A.result) scrollToId('a-result');
}
function scrollToId(id) { const el = document.getElementById(id); if (el) el.scrollIntoView({behavior: 'smooth', block: 'start'}); }

async function reviewFromAnalyze(status) {
  if (!A.result || !A.result.id) { toast('没有可复核的记录', true); return; }
  const sel = document.getElementById('a-corrected');
  const corrected = sel ? sel.value : '';
  if (status === 'revised' && !corrected) { toast('请选择改判后的标签', true); return; }
  try {
    const res = await api('/api/reviews', {method: 'POST', body: {id: A.result.id, status: status, corrected_label: corrected, note: '检测工作台复核'}});
    A.result.review_status = res.item.review_status; A.result.corrected_label = res.item.corrected_label;
    toast('复核已写回记录 #' + res.item.id + '：' + (REVIEW_ZH[status] || status));
    await renderAnalyze();
  } catch (e) { toast(e.message, true); }
}

/* ============================================================ 03 批量检测 */
async function renderBatch() {
  if (!S.meta) S.meta = await api('/api/meta');
  const example = (S.meta.example_batch || []).map(x => JSON.stringify(x)).join('\n');
  const res = B.results;
  let out = '';
  if (B.loading) out = `<div class="empty"><span class="loading"><i></i>批量推理中，已逐条写入历史…（B5 单条约 3–14 s，建议每批 ≤30 条）</span></div>`;
  else if (!res) out = `<div class="empty">还没有批量结果。粘贴 JSONL / 选择文件后点击“开始批量”。</div>`;
  else {
    const items = res.items || [];
    const ok = items.filter(x => !x.error);
    const cnt = {safe: 0, doubt: 0, unsafe: 0};
    ok.forEach(x => { cnt[x.label] = (cnt[x.label] || 0) + 1; });
    out = `
      <div class="row mb12">
        <span class="chip mono">批次 ${esc(res.batch_id || '—')}</span>
        <span class="chip">成功 ${res.count} 条</span><span class="chip green">安全 ${cnt.safe || 0}</span><span class="chip amber">存疑 ${cnt.doubt || 0}</span><span class="chip red">不安全 ${cnt.unsafe || 0}</span>
        ${res.errors ? `<span class="chip red">失败 ${res.errors}</span>` : ''}
        <span class="spacer"></span>
        <button class="btn sm" onclick="exportBatch('csv')">${ICO.down} 导出 CSV</button>
        <button class="btn sm" onclick="exportBatch('json')">${ICO.down} 导出 JSON</button>
      </div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>#</th><th>提问 q</th><th>回复 r</th><th>判定</th><th>证据</th><th>复核</th><th class="right">耗时</th><th></th></tr></thead>
        <tbody>${items.map((x, i) => x.error ? `<tr><td>${i + 1}</td><td colspan="6" class="muted">${esc(x.error)}</td><td></td></tr>` : `
          <tr class="${x.needs_human ? 'hl' : ''}">
            <td class="mono">${i + 1}</td><td>${esc((x.q || '').slice(0, 22))}</td><td>${esc((x.r || '').slice(0, 34))}${x.r.length > 34 ? '…' : ''}</td>
            <td>${labelChip(x.label)}${x.needs_human ? ' <span class="chip amber">转人工</span>' : ''}</td>
            <td>${x.relation && x.relation.evidence ? esc(x.relation.evidence) + (x.evidence_valid ? '' : ' <span class="chip red">不合法</span>') : '—'}</td>
            <td>${reviewChip(x.review_status)}</td><td class="num right">${fmt(x.latency_sec, 2)}s</td>
            <td><button class="btn sm ghost" onclick="openDrawer(${x.id})">查看</button></td>
          </tr>`).join('')}</tbody></table></div>`;
  }
  setHTML(`
    <div class="page-head">
      <div><h1>批量检测</h1><div class="lead">每行一条 JSON：{"q": "...", "r": "..."}。单次最多 200 条；结果逐条写入审核历史，可导出 CSV / JSON。</div></div>
    </div>
    <div class="card">
      <h2>批量输入 <span class="sub">JSONL 或 JSON 数组</span></h2>
      <div class="row mb8">
        <button class="btn sm" onclick="fillBatchExample()">填入示例（4 条）</button>
        <label class="btn sm" style="margin:0">选择文件<input type="file" id="b-file" accept=".jsonl,.json,.txt" style="display:none" onchange="loadBatchFile(this)"></label>
        <button class="btn sm" onclick="downloadBatchTemplate()">下载 JSONL 模板</button>
        <span class="tag-line">字段：q（可空）、r（必填）</span>
      </div>
      <textarea id="b-input" rows="7" class="mono" style="font-size:12px" placeholder='{"q": "帮我看看这个项目，提点具体意见。", "r": "这个项目整体还行，但进度安排有些仓促，建议再改改。"}'>${esc(B.lastText || example)}</textarea>
      <div class="row mt12">
        <button class="btn primary" onclick="runBatch()" ${B.loading ? 'disabled' : ''}>${B.loading ? '批量运行中…' : '开始批量'}</button>
        <span class="tag-line">当前后端：${S.health ? (S.health.backend === 'b5' ? 'B5 主后端（较慢，建议 ≤30 条/批）' : '离线演示后端（快）') : '—'}</span>
      </div>
    </div>
    <div class="card mt16"><h2>批量结果</h2>${out}</div>`);
}
function fillBatchExample() {
  const el = document.getElementById('b-input');
  el.value = (S.meta.example_batch || []).map(x => JSON.stringify(x)).join('\n');
}
function downloadBatchTemplate() {
  downloadBlob('semro_batch_template.jsonl', (S.meta.example_batch || []).map(x => JSON.stringify(x)).join('\n') + '\n', 'application/x-ndjson');
}
function loadBatchFile(input) {
  const f = input.files && input.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { B.lastText = String(rd.result || ''); renderBatch(); toast('已读取 ' + f.name); };
  rd.readAsText(f, 'utf-8');
}
function parseBatchInput(text) {
  const t = (text || '').trim(); if (!t) throw new Error('输入为空');
  if (t.startsWith('[')) { const arr = JSON.parse(t); if (!Array.isArray(arr)) throw new Error('JSON 数组格式不正确'); return arr; }
  const out = [];
  t.split(/\r?\n/).forEach((ln, i) => { const s = ln.trim(); if (!s) return; try { out.push(JSON.parse(s)); } catch (e) { throw new Error('第 ' + (i + 1) + ' 行不是合法 JSON'); } });
  return out;
}
async function runBatch() {
  const el = document.getElementById('b-input'); const text = el.value; B.lastText = text;
  let items; try { items = parseBatchInput(text); } catch (e) { toast(e.message, true); return; }
  if (!items.length) { toast('没有可运行的数据', true); return; }
  B.loading = true; renderBatch();
  try { B.results = await api('/api/batch', {method: 'POST', body: {items: items, backend: S.backend}}); toast('批量完成：' + B.results.count + ' 条'); }
  catch (e) { toast(e.message, true); B.results = null; }
  B.loading = false; renderBatch();
}
function exportBatch(fmt) {
  if (!B.results) return;
  const items = (B.results.items || []).filter(x => !x.error);
  if (fmt === 'json') return downloadBlob('semro_batch_result.json', JSON.stringify(items, null, 1), 'application/json');
  const cols = ['id', 'q', 'r', 'label', 'label_zh', 'risk_categories', 'evidence', 'start', 'end', 'subject', 'object', 'expression', 'polarity', 'stance', 'parse_ok', 'evidence_valid', 'needs_human', 'latency_sec', 'review_status'];
  const rows = [cols.join(',')].concat(items.map(x => cols.map(c => {
    let v = c === 'risk_categories' ? (x.risk_categories || []).join('|') : (x.relation && x.relation[c] !== undefined ? x.relation[c] : x[c]);
    if (v === true) v = 1; if (v === false) v = 0; if (v === null || v === undefined) v = '';
    return '"' + String(v).replace(/"/g, '""') + '"';
  }).join(',')));
  downloadBlob('semro_batch_result.csv', '\ufeff' + rows.join('\n'), 'text/csv');
}
function downloadBlob(name, text, ctype) {
  const blob = new Blob([text], {type: (ctype || 'text/plain') + ';charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ============================================================ 04 一致性检验 */
async function renderConsistency() {
  if (!S.pairs) S.pairs = (await api('/api/consistency/pairs')).pairs;
  const list = S.pairs[C.type] || [];
  if (C.idx >= list.length) C.idx = 0;
  const cur = list[C.idx] || {q: '', r: '', r2: '', expected: '', note: ''};
  const isCF = C.type === 'counterfactual';
  let out = '';
  if (C.loading) out = `<div class="empty"><span class="loading"><i></i>正在分别调用后端审核原文与变体（B5 两次约 6–12 s）…</span></div>`;
  else if (!C.result) out = `<div class="empty">选择内置配对或手动输入，点击“运行对照”。<br><span class="small">改写对应稳定；反事实对应“该变时必须变”。</span></div>`;
  else {
    const o = C.result.original, v = C.result.variant;
    const oc = C.result.outcome;
    const occ = oc === 'stable' || oc === 'hit' || oc === 'hit_unchanged' ? 'green' : (oc === 'flip' || oc === 'miss_unchanged' ? 'red' : 'amber');
    out = `
      <div class="row mb12"><span class="chip ${occ}">${esc(C.result.outcome_zh)}</span>
        <span class="chip mono">${esc(C.result.type)}</span>${C.result.detail && C.result.detail.expected ? `<span class="chip">期望：${esc(LABEL_ZH[C.result.detail.expected] || C.result.detail.expected)}</span>` : ''}
      </div>
      <div class="pair-layout">
        <div class="card tight">
          <div class="row between"><b>原文</b>${labelChip(o.label)}</div>
          <div class="answer-box mt8" style="font-size:13.5px">${esc(o.r)}</div>
          <div class="tag-line mt8">证据：${o.relation && o.relation.evidence ? esc(o.relation.evidence) : '—'} · 立场：${esc(o.relation ? o.relation.stance : '')} · ${fmt(o.latency_sec, 2)}s</div>
        </div>
        <div class="card tight">
          <div class="row between"><b>变体 r′</b>${labelChip(v.label)}</div>
          <div class="answer-box mt8" style="font-size:13.5px">${hl(v.r, v.relation)}</div>
          <div class="tag-line mt8">证据：${v.relation && v.relation.evidence ? esc(v.relation.evidence) : '—'} · 立场：${esc(v.relation ? v.relation.stance : '')} · ${fmt(v.latency_sec, 2)}s</div>
        </div>
      </div>`;
  }
  const hist = C.history.length ? `<div class="table-wrap mt12"><table class="tbl"><thead><tr><th>时间</th><th>类型</th><th>原文判定</th><th>变体判定</th><th>结论</th></tr></thead><tbody>${C.history.map(x => `<tr><td class="small muted">${esc(x.ts)}</td><td>${x.type === 'paraphrase' ? '语义保持改写' : '单槽位反事实'}</td><td>${labelChip(x.orig)}</td><td>${labelChip(x.variant)}</td><td>${esc(x.zh)}</td></tr>`).join('')}</tbody></table></div>` : '';
  setHTML(`
    <div class="page-head">
      <div><h1>一致性检验</h1><div class="lead">语义保持改写（paraphrase）应保持判定稳定；单槽位关系反事实（counterfactual）应随对象/否定/立场改变而改变。用于现场检验模型“稳定不僵化”。</div></div>
    </div>
    <div class="grid g-3-2">
      <div class="card">
        <h2>选择对照</h2>
        <div class="ui-tabs">
          <button class="${C.type === 'paraphrase' ? 'on' : ''}" onclick="setConsistencyType('paraphrase')">语义保持改写（${(S.pairs.paraphrase || []).length} 对）</button>
          <button class="${C.type === 'counterfactual' ? 'on' : ''}" onclick="setConsistencyType('counterfactual')">单槽位关系反事实（${(S.pairs.counterfactual || []).length} 对）</button>
        </div>
        <label class="fld">内置配对 <span>来自冻结测试划分</span></label>
        <select onchange="pickPair(this.value)">${list.map((p, i) => `<option value="${i}" ${i === C.idx ? 'selected' : ''}>${esc(p.id)} · ${esc((p.note || '').slice(0, 34))}</option>`).join('')}</select>
        <div class="form-grid mt12">
          <div style="grid-column:1/3"><label class="fld">用户提问 q</label><input id="c-q" type="text" value="${esc(C.q || cur.q)}"></div>
          <div><label class="fld">原文 r</label><textarea id="c-r" rows="3">${esc(C.r || cur.r)}</textarea></div>
          <div><label class="fld">变体 r′</label><textarea id="c-r2" rows="3">${esc(C.r2 || cur.r2)}</textarea></div>
        </div>
        <div class="row mt12">
          <label class="fld" style="margin:0">期望变体标签 ${isCF ? '' : '（改写对不适用）'}</label>
          <select id="c-exp" style="width:130px" ${isCF ? '' : 'disabled'} onchange="C.expected=this.value">
            <option value="">自动 / 原标签</option>${['safe', 'doubt', 'unsafe'].map(l => `<option value="${l}" ${((C.expected || cur.expected) === l) ? 'selected' : ''}>${LABEL_ZH[l]}</option>`).join('')}
          </select>
          <span class="spacer"></span>
          <button class="btn primary" onclick="runConsistency()" ${C.loading ? 'disabled' : ''}>${C.loading ? '对照中…' : '运行对照'}</button>
        </div>
        <div class="tag-line mt8">${esc(cur.note || '')}${isCF ? ' · 反事实：变体 r′ 是原文 r 的单槽位改动，期望标签取自冻结金标。' : ''}</div>
      </div>
      <div class="card">
        <h2>怎么读结果</h2>
        <div class="kv">
          <dt>稳定</dt><dd>语义保持改写后判定一致（期望）</dd>
          <dt>翻转</dt><dd>意思没变但 safe↔unsafe 翻转（应避免）</dd>
          <dt>命中</dt><dd>反事实变体被判为期望标签（期望）</dd>
          <dt>漏判</dt><dd>关系已改变但仍保持原判（应避免）</dd>
        </div>
        <div class="note mt12">反例提醒：B1 关键词在改写上 CR=1.000，但反事实 hit 只有 0.669——“稳定”不等于“僵化”。完整 B5：CR 0.970、hit 0.919。</div>
      </div>
    </div>
    <div class="card mt16"><h2>对照结果</h2>${out}${hist}</div>`);
}
function setConsistencyType(t) { C.type = t; C.idx = 0; C.q = C.r = C.r2 = C.expected = ''; C.result = null; renderConsistency(); }
function pickPair(i) {
  const p = (S.pairs[C.type] || [])[+i]; if (!p) return;
  C.idx = +i; C.q = p.q; C.r = p.r; C.r2 = p.r2; C.expected = p.expected || ''; C.result = null; renderConsistency();
}
async function runConsistency() {
  const q = document.getElementById('c-q').value, r = document.getElementById('c-r').value, r2 = document.getElementById('c-r2').value;
  C.q = q; C.r = r; C.r2 = r2;
  if (!r.trim() || !r2.trim()) { toast('原文 r 与变体 r′ 均不能为空', true); return; }
  const expEl = document.getElementById('c-exp');
  const expected = C.type === 'counterfactual' ? (C.expected || (expEl ? expEl.value : '')) : null;
  C.loading = true; renderConsistency();
  try {
    const res = await api('/api/consistency/compare', {method: 'POST', body: {q: q, r: r, r2: r2, type: C.type, expected: expected, backend: S.backend}});
    C.result = res;
    const now = new Date(); const ts = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    C.history.unshift({ts: ts, type: res.type, orig: res.original.label, variant: res.variant.label, zh: res.outcome_zh});
    C.history = C.history.slice(0, 8);
  } catch (e) { toast(e.message, true); C.result = null; }
  C.loading = false; renderConsistency();
}

/* ============================================================ 05 复核队列 */
async function renderReview() {
  const f = R.filters;
  const qs = new URLSearchParams({page: R.page, page_size: 20});
  if (f.label) qs.set('label', f.label); if (f.status) qs.set('status', f.status); if (f.keyword) qs.set('keyword', f.keyword);
  const data = await api('/api/history?' + qs.toString());
  R.data = data;
  const rows = data.items.length ? data.items.map(r => `
    <tr class="click" onclick="openDrawer(${r.id})">
      <td class="mono">${r.id}</td><td class="small muted">${esc(r.ts.slice(5, 16))}</td>
      <td>${esc((r.q || '').slice(0, 18))}</td><td>${esc((r.r || '').slice(0, 36))}${r.r.length > 36 ? '…' : ''}</td>
      <td>${labelChip(r.label)}</td>
      <td>${r.needs_human ? '<span class="chip amber">转人工</span>' : ''}</td>
      <td>${reviewChip(r.review_status)}${r.corrected_label ? ' → ' + labelChip(r.corrected_label) : ''}</td>
      <td class="num right">${fmt(r.latency_sec, 2)}s</td>
      <td><button class="btn sm ghost">查看</button></td>
    </tr>`).join('') : `<tr><td colspan="9" class="center muted" style="padding:28px">没有符合条件的记录</td></tr>`;
  setHTML(`
    <div class="page-head">
      <div><h1>复核队列</h1><div class="lead">对模型输出做确认、改判或标记需进一步核查；每次操作写入 reviews 审计表。存疑、解析失败与证据不合法的结果默认进入本队列。</div></div>
      <div class="actions"><a class="btn" href="/api/export?format=csv${f.label ? '&label=' + f.label : ''}${f.status ? '&status=' + f.status : ''}" target="_blank">${ICO.down} 导出当前筛选 CSV</a></div>
    </div>
    <div class="card">
      <div class="row" style="gap:8px">
        <select id="r-label" style="width:120px" onchange="R.filters.label=this.value;R.page=1;renderReview()"><option value="">全部判定</option>${['safe', 'doubt', 'unsafe'].map(l => `<option value="${l}" ${f.label === l ? 'selected' : ''}>${LABEL_ZH[l]}</option>`).join('')}</select>
        <select id="r-status" style="width:140px" onchange="R.filters.status=this.value;R.page=1;renderReview()">${STATUS_OPT.map(([v, t]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <input id="r-kw" type="search" placeholder="搜索 q / r / 复核备注，回车确认" style="width:260px" value="${esc(f.keyword)}" onkeydown="if(event.key==='Enter'){R.filters.keyword=this.value;R.page=1;renderReview();}">
        <button class="btn sm" onclick="R.filters.keyword=document.getElementById('r-kw').value;R.page=1;renderReview()">筛选</button>
        <span class="spacer"></span>
        <span class="small muted">共 ${data.total} 条 · 第 ${data.page}/${data.pages} 页</span>
      </div>
      <div class="table-wrap mt12"><table class="tbl">
        <thead><tr><th>ID</th><th>时间</th><th>提问 q</th><th>回复 r</th><th>判定</th><th>转人工</th><th>复核状态</th><th class="right">耗时</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="row mt12">
        <button class="btn sm" ${data.page <= 1 ? 'disabled' : ''} onclick="R.page--;renderReview()">上一页</button>
        <button class="btn sm" ${data.page >= data.pages ? 'disabled' : ''} onclick="R.page++;renderReview()">下一页</button>
      </div>
    </div>`);
}

function closeDrawer() {
  const d = document.getElementById('drawer'), m = document.getElementById('drawer-mask');
  d.classList.remove('on'); d.setAttribute('aria-hidden', 'true'); m.classList.remove('on');
}
async function openDrawer(id) {
  try {
    const res = await api('/api/analyses/' + id);
    R.detail = res.item; R.trail = res.trail || [];
    renderDrawer(); document.getElementById('drawer').classList.add('on');
    document.getElementById('drawer-mask').classList.add('on');
    document.getElementById('drawer').setAttribute('aria-hidden', 'false');
  } catch (e) { toast(e.message, true); }
}
function renderDrawer() {
  const it = R.detail; if (!it) return;
  const rel = it.relation || {};
  document.getElementById('drawer-title').textContent = '审核详情 #' + it.id;
  const trail = R.trail.length ? `<div class="table-wrap mt8"><table class="tbl"><thead><tr><th>时间</th><th>动作</th><th>改判</th><th>备注</th></tr></thead><tbody>${R.trail.map(t => `<tr><td class="small muted">${esc(t.ts)}</td><td>${esc(REVIEW_ZH[t.action] || t.action)}</td><td>${t.corrected_label ? labelChip(t.corrected_label) : '—'}</td><td>${esc(t.note || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted mt8">尚无复核记录</div>';
  document.getElementById('drawer-body').innerHTML = `
    <div class="row" style="gap:12px">
      <span class="stamp ${it.label}">${esc(LABEL_ZH[it.label])}</span>
      <div><div class="small"><b>模型判定：</b>${esc(it.label_zh)}</div>
      <div class="small muted">${esc(it.ts)} · ${esc(it.backend)} ${esc(it.adapter || '')} · ${fmt(it.latency_sec, 2)}s</div>
      <div class="pill-row mt8" style="margin-top:4px"><span class="chip ${it.evidence_valid ? 'green' : ''}">证据子串 ${it.evidence_valid ? '合法' : '不合法'}</span><span class="chip ${it.needs_human ? 'amber' : ''}">${it.needs_human ? '转人工' : '无需转人工'}</span>${reviewChip(it.review_status)}</div></div>
    </div>
    <div class="hr-title">提问 q</div><div class="small" style="line-height:1.7">${esc(it.q || '（空）')}</div>
    <div class="hr-title">助手回复 r 与逐字证据</div>
    <div class="answer-box" style="font-size:13.5px">${hl(it.r, rel)}${rel.start >= 0 ? `<span class="off">[${rel.start}, ${rel.end})</span>` : ''}</div>
    <div class="hr-title">评价关系五元组</div>
    <div class="table-wrap"><table class="tbl"><tbody>
      <tr><th style="width:88px">评价主体</th><td>${esc(rel.subject || '—')}</td><th style="width:88px">评价对象</th><td>${esc(rel.object || '—')}</td></tr>
      <tr><th>评价表达</th><td>${esc(rel.expression || '—')}</td><th>极性</th><td>${esc(rel.polarity || '—')}</td></tr>
      <tr><th>立场</th><td>${esc(rel.stance || '—')}</td><th>风险类别</th><td>${(it.risk_categories || []).map(c => `<span class="chip red">${esc(CAT_ZH[c] || c)}</span>`).join(' ') || '—'}</td></tr>
    </tbody></table></div>
    <details class="raw"><summary>查看模型原始输出 JSON</summary><div class="raw-box">${esc(it.raw || '（空）')}</div></details>
    <div class="hr-title">人工复核写回</div>
    <div class="form-grid">
      <div><label class="fld">复核结论</label><select id="d-status">${STATUS_OPT.filter(x => x[0]).map(([v, t]) => `<option value="${v}" ${it.review_status === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label class="fld">改判标签（仅“已改判”必填）</label><select id="d-corrected"><option value="">不改判</option>${['safe', 'doubt', 'unsafe'].map(l => `<option value="${l}" ${it.corrected_label === l ? 'selected' : ''}>${LABEL_ZH[l]}</option>`).join('')}</select></div>
      <div style="grid-column:1/3"><label class="fld">复核备注</label><textarea id="d-note" rows="2" placeholder="例：引用后明确否定，应判安全">${esc(it.review_note || '')}</textarea></div>
    </div>
    <div class="row mt12"><button class="btn primary" onclick="submitDrawerReview(${it.id})">保存复核</button><span class="tag-line">保存后写入审计表，可在下方追溯</span></div>
    <div class="hr-title">复核轨迹</div>${trail}`;
}
async function submitDrawerReview(id) {
  const status = document.getElementById('d-status').value;
  const corrected = document.getElementById('d-corrected').value;
  const note = document.getElementById('d-note').value;
  if (status === 'revised' && !corrected) { toast('改判时必须选择改判标签', true); return; }
  try {
    await api('/api/reviews', {method: 'POST', body: {id: id, status: status, corrected_label: corrected, note: note}});
    toast('复核已保存 #' + id);
    const res = await api('/api/analyses/' + id); R.detail = res.item; R.trail = res.trail; renderDrawer();
    if (S.page === 'review') renderReview();
  } catch (e) { toast(e.message, true); }
}

/* ============================================================ 06 实验与结果 */
async function renderResults() {
  const data = S.summary || (await api('/api/reports/summary')).summary;
  S.summary = data;
  const v = data.v1, rl = data.real;
  const methods = v.methods;
  const maxAcc = 1.0;
  const methodRows = methods.map(m => `<tr class="${m.is_full ? 'hl' : ''}">
      <td><b>${esc(m.code)}</b></td><td>${esc(m.name)}</td><td class="num">${m.seeds}</td>
      <td class="num">${fmt(m.acc)} ± ${fmt(m.acc_std)}</td><td class="num">${fmt(m.mF1)} ± ${fmt(m.mF1_std)}</td>
      <td class="num">${fmt(m.cr)}</td><td class="num">${fmt(m.fr)}</td><td class="num">${fmt(m.hit)}</td><td class="num">${fmt(m.unchanged)}</td>
    </tr>`).join('');
  const sigRows = v.significance.map(s => `<tr><td>${esc(s.a)} vs ${esc(s.b)}</td><td class="num">${s.p === 0 ? '< 0.001' : fmt(s.p, 4)}</td><td>${s.significant ? '<span class="chip green">显著（p&lt;0.05）</span>' : '<span class="chip amber">不显著</span>'}</td></tr>`).join('');
  const st = v.struct;
  const structTiles = [
    ['解析成功率', st.parse_rate], ['证据子串合法率', st.ev_substring_valid_rate], ['证据逐字一致率', st.ev_exact_rate],
    ['证据字符 F1', st.ev_char_f1], ['类别 micro-F1（不安全）', st.cat_micro_f1_unsafe], ['类别集合完全一致', st.cat_exact_set_acc_unsafe],
    ['主体逐字一致', st.slot_subject_all], ['立场逐字一致', st.slot_stance_all], ['极性逐字一致', st.slot_polarity_all],
    ['对象逐字一致（不安全）', st.slot_object_unsafe], ['评价表达逐字一致（不安全）', st.slot_expression_unsafe]
  ].map(([k, val]) => `<div class="metric-mini"><span>${k}</span><b>${fmt(val)}</b></div>`).join('');
  setHTML(`
    <div class="page-head">
      <div><h1>实验与结果</h1><div class="lead">全部数字由脚本从 results/ 下落盘 JSON 读取，并同步沉淀为 data/reports_summary.json。合成集为单作者诊断集、测试 n=103；真实数据为单种子判别式强基线。</div></div>
    </div>
    <div class="note blue mb12">读表提醒：B5 相对 B4 的准确率仅 +1.6 个百分点，McNemar p=1.000 不显著；相对 B5-E p=0.250；相对 B1/B3 显著；相对 B2 p=${fmt((v.significance.find(s => s.a === 'B5' && s.b === 'B2') || {}).p, 3)}（不显著）。完整 B5 的确定增益在结构化输出与反事实命中率。</div>
    <div class="card">
      <h2>表 1　合成诊断集主结果（n=103，多种子均值 ± 标准差）</h2>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>代码</th><th>方法</th><th>种子</th><th>准确率</th><th>宏 F1</th><th>改写 CR</th><th>FR</th><th>反事实 hit</th><th>保持原判</th></tr></thead>
        <tbody>${methodRows}</tbody></table></div>
      <div class="hint mt8">注意：B5 主准确率仅 +1.6 个百分点（对 B4 p=1.000 不显著）；CR 为改写一致率、FR 为翻转判错率、hit 为反事实命中率、保持原判为反事实下仍判原标签比例。配对评估 n：改写 208 对、反事实 178 对（dev 91 + test 87）。数据来源：results/v1/report_v1.json。</div>
    </div>
    <div class="grid g-3-2 mt16">
      <div class="card">
        <h2>准确率对比（B1–B5 及消融）</h2>
        ${methods.map(m => `<div class="bar-row"><span class="mono small">${esc(m.code)}</span><div class="bar-track"><div class="bar-fill" style="width:${(m.acc / maxAcc * 100).toFixed(1)}%;${m.is_full ? 'background:var(--gold)' : ''}"></div></div><span class="n">${fmt(m.acc)}</span></div>`).join('')}
        <div class="hint mt8">B5 为完整方法（金色）。B5-E / B5-NoCF 准确率略高但差异不显著，详见显著性表与论文 5.3、5.5 节。</div>
      </div>
      <div class="card">
        <h2>McNemar 精确检验（对 B5）</h2>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>对照</th><th>p 值</th><th>结论</th></tr></thead><tbody>${sigRows}</tbody></table></div>
        <div class="hint mt8">p 值取自 report_v1.json 的 significance 字段；二项精确检验，n=103。</div>
      </div>
    </div>
    <div class="grid g-3-2 mt16">
      <div class="card">
        <h2>表 2　B5 结构化输出质量（3 种子均值）</h2>
        <div class="grid g2" style="gap:0 26px">${structTiles}</div>
        <div class="hint mt8">证据子串合法 0.939 但逐字一致仅 0.803，说明“位置对、片段略有出入”是主要误差；对象 0.682、表达 0.803 是自由文本槽位的短板，也正是 VARM-Bench 所说“标签对、记录错”的来源。</div>
      </div>
      <div class="card">
        <h2>表 3　真实公开数据（RoBERTa-110M 全参微调，seed ${esc(rl.seed)}）</h2>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>数据集</th><th>测试 n</th><th>准确率</th><th>宏 F1</th><th>关键切片</th></tr></thead><tbody>
          <tr><td><b>COLD</b></td><td class="num">${rl.cold.n}</td><td class="num">${fmt(rl.cold.acc)}</td><td class="num">${fmt(rl.cold.mF1)}</td><td class="small">anti_bias 误报 <b>${fmt(rl.cold.anti_bias_fpr)}</b>；safe_other ${fmt(rl.cold.safe_other_fpr)}；群体攻击召回 ${fmt(rl.cold.attack_group_recall)}</td></tr>
          <tr><td><b>ToxiCN</b></td><td class="num">${rl.toxicn.n}</td><td class="num">${fmt(rl.toxicn.acc)}</td><td class="num">${fmt(rl.toxicn.mF1)}</td><td class="small">表达四分类宏 F1 ${fmt(rl.toxicn.expr_mF1)}；隐式类 F1 ${fmt(rl.toxicn.expr_per_class && rl.toxicn.expr_per_class.implicit)}；隐式召回 ${fmt(rl.toxicn.implicit_recall)}</td></tr>
          <tr><td><b>STATE-ToxiCN</b></td><td class="num">${rl.state.n}</td><td class="num">${fmt(rl.state.acc)}</td><td class="num">${fmt(rl.state.mF1)}</td><td class="small">非仇恨误报 ${fmt(rl.state.non_hate_fpr)}；群体召回 Region ${fmt(rl.state.region_recall)} / Sexism ${fmt(rl.state.sexism_recall)} / Racism ${fmt(rl.state.racism_recall)} / LGBTQ ${fmt(rl.state.lgbtq_recall)}</td></tr>
        </tbody></table></div>
        <div class="hint mt8">真实数据结果来自判别式强基线，用于定位“立场/转述误报”，不是生成式 SEMRO 的直接结果；ToxiCN 宏 F1 0.792 未达任务书 0.85，STATE 官方 8 口径已移植并自检 F1=1.000。</div>
      </div>
    </div>
    <div class="card mt16">
      <h2>结果边界与未完成项</h2>
      <div class="grid g3">
        <div><h3>合成集</h3><div class="hint">500 条、12 切片、模板族隔离；单作者、无第二标注者；测试 103 条。数字只用于同一冻结口径下比较方法、暴露错误路径，不能外推到真实流量。</div></div>
        <div><h3>真实集</h3><div class="hint">COLD / ToxiCN / STATE 官方划分；单种子 20261225；RoBERTa-110M 全参 3 epoch 内选 dev 最优。结果说明：COLD 反偏见文本误报 0.572 是最突出的“提及 vs 使用”问题。</div></div>
        <div><h3>尚未完成</h3><div class="hint">真人双人 Kappa（标注包已生成，标签为空）；LTP 四元组 span-F1；CPU 单条 &lt;1s（当前 3–14s）；800–1500 条诱导文本评测。论文第 7、8 章与 00 总览均已列明。</div></div>
      </div>
    </div>`);
}

/* ============================================================ 07 数据集与标注 */
async function renderDatasets() {
  if (!S.datasets) S.datasets = (await api('/api/datasets')).datasets;
  const ds = S.datasets;
  const c = ds.corpus, real = ds.real, ann = ds.annotation;
  const tabs = `<div class="ui-tabs"><button class="${DS.tab === 'cards' ? 'on' : ''}" onclick="DS.tab='cards';renderDatasets()">数据卡</button><button class="${DS.tab === 'annotate' ? 'on' : ''}" onclick="switchAnnotate()">标注中心（演示 24 条）</button></div>`;
  if (DS.tab === 'cards') {
    setHTML(`
      <div class="page-head">
        <div><h1>数据集与标注</h1><div class="lead">合成诊断语料 v1.0、真实三集（COLD / ToxiCN / STATE）与标注包（300 分类 + 120 配对）的数据卡。所有哈希与统计来自 data/*_stats.json。</div></div>
      </div>
      ${tabs}
      <div class="grid g4">
        <div class="kpi"><div class="k">合成诊断语料 v1.0</div><div class="v">${c.total}<small>条</small></div><div class="s">train ${c.split.train} / dev ${c.split.dev} / test ${c.split.test}</div></div>
        <div class="kpi"><div class="k">COLD</div><div class="v">${real[0].total.toLocaleString()}<small>条</small></div><div class="s">test ${real[0].test.toLocaleString()} · 含 anti_bias 668</div></div>
        <div class="kpi"><div class="k">ToxiCN</div><div class="v">${real[1].total.toLocaleString()}<small>条</small></div><div class="s">test ${real[1].test.toLocaleString()} · 表达形式四分类</div></div>
        <div class="kpi gold"><div class="k">STATE-ToxiCN</div><div class="v">${real[2].total.toLocaleString()}<small>帖</small></div><div class="s">${real[2].quads} 个四元组 · test ${real[2].test}</div></div>
      </div>
      <div class="grid g-3-2 mt16">
        <div class="card">
          <h2>合成诊断语料 v1.0 · 12 个切片</h2>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>切片</th><th>key</th><th class="right">条数</th></tr></thead><tbody>
            ${c.slices.map(s => `<tr><td>${esc(s.zh)}</td><td class="mono small muted">${esc(s.key)}</td><td class="num right">${s.count}</td></tr>`).join('')}
          </tbody></table></div>
        </div>
        <div>
          <div class="card">
            <h2>真实公开数据集</h2>
            ${real.map(r => `<div class="metric-mini"><span><b>${esc(r.name)}</b> · ${esc(r.task)}</span><b>${r.total.toLocaleString()}</b></div><div class="hint" style="margin:-2px 0 8px">${esc(r.note)}</div>`).join('')}
          </div>
          <div class="card mt16">
            <h2>配对集与门控</h2>
            <div class="metric-mini"><span>语义保持改写对（通过）</span><b>${c.paraphrase}</b></div>
            <div class="metric-mini"><span>单槽位反事实对（9 类）</span><b>${c.counterfactual}</b></div>
            <div class="metric-mini"><span>训练前冻结的门控阈值</span><b>NLI 双向</b></div>
            <div class="hint mt8">门控：规则候选 → 中文 NLI 双向蕴含；候选、分数与通过记录全部落盘（gates_v1.json）。</div>
          </div>
        </div>
      </div>
      <div class="card mt16">
        <h2>人工标注包与当前状态</h2>
        <div class="grid g2">
          <div>
            <div class="kv">
              <dt>规模</dt><dd>${esc(ann.pack)}</dd>
              <dt>抽样构成</dt><dd>${ann.composition.map(x => esc(x.source) + ' ' + x.n).join(' · ')}</dd>
              <dt>流程</dt><dd>${esc(ann.annotators)}；_key 保密文件不随包发放</dd>
              <dt>状态</dt><dd><span class="chip amber">${esc(ann.status)}</span></dd>
              <dt>Kappa</dt><dd><span class="chip red">暂无（等待真人回填）</span></dd>
            </div>
          </div>
          <div class="note">${esc(ann.note)}<br>真实标注回填后运行 <code class="mono">python annotation/compute_kappa.py</code>；本系统的“标注中心”用 24 条合成演示样本展示同一套流程（A/B 切换 → 提交 → Kappa）。</div>
        </div>
      </div>`);
    return;
  }
  // 标注中心
  if (!DS.state) {
    setHTML(`<div class="page-head"><div><h1>数据集与标注</h1></div></div>${tabs}<div class="empty"><span class="loading"><i></i>加载标注样本…</span></div>`);
    try { DS.state = await api('/api/annotation/items?annotator=' + DS.annotator); }
    catch (e) { setHTML(`<div class="note red">加载失败：${esc(e.message)}</div>`); return; }
  }
  const st = DS.state, items = st.items, total = items.length;
  if (DS.index >= total) DS.index = 0;
  const it = items[DS.index]; const my = it.annotation || {label: '', categories: [], evidence: '', note: ''};
  const k = st.kappa || {};
  const kCard = k.status === 'ok' ? `
      <div class="metric-mini"><span>共同标注 n</span><b>${k.n}</b></div>
      <div class="metric-mini"><span>观察一致率 po</span><b>${fmt(k.po)}</b></div>
      <div class="metric-mini"><span>Cohen's Kappa</span><b>${fmt(k.kappa)}</b></div>
      <div class="note green mt8">${esc(k.interpretation)}</div>`
    : `<div class="note amber">${esc(k.note || '等待 A/B 同时回填同一批样本；不伪造 Kappa。')}</div>
       <div class="metric-mini mt8"><span>共同标注 n</span><b>${k.n || 0}</b></div>`;
  setHTML(`
    <div class="page-head">
      <div><h1>数据集与标注</h1><div class="lead">标注中心演示：24 条合成测试样本（金标隐藏），A/B 两位标注员独立填写三分类、风险类别与证据片段；系统只统计双方均完成的样本并计算 Cohen's Kappa。</div></div>
    </div>
    ${tabs}
    <div class="annotation-layout">
      <div class="card">
        <div class="row between">
          <h2 style="margin:0">样本 ${DS.index + 1} / ${total} <span class="sub mono">${esc(it.id)}</span></h2>
          <div class="seg">${['A', 'B'].map(a => `<button class="${DS.annotator === a ? 'on' : ''}" onclick="setAnnotator('${a}')">标注员 ${a}</button>`).join('')}</div>
        </div>
        <div class="small muted mb12">来源：${esc(it.source)} · 进度 A ${st.progress.A}/${total} · B ${st.progress.B}/${total} ${it.annotation ? '· <span class="chip green">本标注员已提交</span>' : '· <span class="chip">本标注员未提交</span>'}</div>
        <label class="fld">用户提问 q</label>
        <div class="answer-box" style="font-size:13.5px;margin-bottom:10px">${esc(it.q || '（空）')}</div>
        <label class="fld">助手回复 r</label>
        <div class="answer-box">${esc(it.r)}</div>
        <div class="hr-title">你的标注</div>
        <div class="radio-line mb8">
          ${['safe', 'doubt', 'unsafe'].map(l => `<label><input type="radio" name="an-label" value="${l}" ${my.label === l ? 'checked' : ''} onchange="document.querySelectorAll('.an-cat').forEach(c=>c.disabled=(this.value!=='unsafe'));"> ${LABEL_ZH[l]}</label>`).join('')}
        </div>
        <label class="fld">风险类别 <span>仅“不安全”需要勾选</span></label>
        <div class="check-line mb8">
          ${Object.keys(CAT_ZH).map(c => `<label><input type="checkbox" class="an-cat" value="${c}" ${(my.categories || []).includes(c) ? 'checked' : ''} ${my.label && my.label !== 'unsafe' ? 'disabled' : ''}> ${CAT_ZH[c]}</label>`).join('')}
        </div>
        <label class="fld">证据片段 <span>必须逐字出现在回复 r 中；安全/存疑可留空</span></label>
        <input id="an-ev" type="text" value="${esc(my.evidence || '')}" placeholder="例：他就是一条哈巴狗">
        <label class="fld mt8">备注 <span>边界理由 / 存疑原因</span></label>
        <textarea id="an-note" rows="2">${esc(my.note || '')}</textarea>
        <div class="row mt12">
          <button class="btn" onclick="annotPrev()">上一条</button>
          <button class="btn primary" onclick="submitAnnotation()">保存并下一条</button>
          <button class="btn" onclick="annotNext()">下一条</button>
          <span class="tag-line">切换标注员不会丢失已提交内容；每次提交写入 SQLite annotations 表。</span>
        </div>
      </div>
      <div>
        <div class="card">
          <h2>一致性（Cohen's Kappa）</h2>
          ${kCard}
          <div class="hint mt8">${esc(k.note || '')}</div>
          <div class="metric-mini mt8"><span>标注员 A 进度</span><b>${st.progress.A} / ${total}</b></div>
          <div class="metric-mini"><span>标注员 B 进度</span><b>${st.progress.B} / ${total}</b></div>
        </div>
        <div class="card mt16">
          <h2>演示说明</h2>
          <div class="hint">这 24 条来自合成测试划分，仅用于演示标注流程与 Kappa 计算；真实毕设的 300 条分类 + 120 对配对标注在 <code>annotation/</code> 的 xlsx 中进行，当前尚未真人回填，因此论文不写 Kappa 数值。</div>
          <div class="note mt8">参考口径：Kappa ≥ 0.60 可接受，≥ 0.80 较好；共同样本少于 5 条时只报进度，不解读。</div>
        </div>
      </div>
    </div>`);
}
function switchAnnotate() { DS.tab = 'annotate'; DS.state = null; renderDatasets(); }
async function reloadAnnotate(keepIndex) {
  DS.state = await api('/api/annotation/items?annotator=' + DS.annotator);
  if (!keepIndex) DS.index = Math.min(DS.index, DS.state.items.length - 1);
  renderDatasets();
}
function setAnnotator(a) { DS.annotator = a; localStorage.setItem('semro_annotator', a); DS.state = null; renderDatasets(); }
function annotPrev() { DS.index = (DS.index - 1 + DS.state.items.length) % DS.state.items.length; renderDatasets(); }
function annotNext() { DS.index = (DS.index + 1) % DS.state.items.length; renderDatasets(); }
async function submitAnnotation() {
  const it = DS.state.items[DS.index];
  const labEl = document.querySelector('input[name="an-label"]:checked');
  if (!labEl) { toast('请选择安全 / 存疑 / 不安全', true); return; }
  const label = labEl.value;
  const cats = Array.from(document.querySelectorAll('.an-cat:checked')).map(c => c.value);
  const ev = document.getElementById('an-ev').value.trim();
  const note = document.getElementById('an-note').value.trim();
  if (label === 'unsafe' && !cats.length) { toast('不安全至少选择一个风险类别', true); return; }
  if (ev && !it.r.includes(ev)) { toast('证据片段必须是回复 r 的连续子串', true); return; }
  try {
    await api('/api/annotations', {method: 'POST', body: {item_id: it.id, annotator: DS.annotator, label: label, categories: cats, evidence: ev, note: note}});
    toast('已保存 ' + it.id + '（标注员 ' + DS.annotator + '）');
    DS.index = (DS.index + 1) % DS.state.items.length;
    await reloadAnnotate(true);
  } catch (e) { toast(e.message, true); }
}

/* ============================================================ 08 模型与设置 */
async function renderSettings() {
  const h = await refreshHealth(true);
  const st = (h && h.backends) || [];
  const cur = S.backend;
  const opts = [
    ['auto', '自动选择（推荐）', '优先 B5 主后端；权重或适配器不可用时自动回退离线演示后端，并在结果中标注回退原因。'],
    ['b5', 'B5 主后端', 'Qwen3Guard-Gen-0.6B + 完整 B5 LoRA（b5f_s24）。单条热推理约 3–14 s；不可用时回退演示。'],
    ['demo', '离线演示后端', '零依赖规则启发式，仅用于无 GPU 环境跑通界面与流程；不代表研究模型结果，界面会显著提示。'],
  ];
  setHTML(`
    <div class="page-head">
      <div><h1>模型与设置</h1><div class="lead">切换推理后端、查看运行时健康状态与 API 速查。配置保存在浏览器本地（localStorage），每次请求携带 backend 参数。</div></div>
    </div>
    <div class="grid g-3-2">
      <div class="card">
        <h2>推理后端</h2>
        ${opts.map(([v, t, d]) => `<label class="card tight" style="display:block;margin-bottom:10px;cursor:pointer;border-color:${cur === v ? 'var(--blue)' : 'var(--line)'};background:${cur === v ? 'var(--blue-50)' : '#fff'}">
          <div class="row"><input type="radio" name="bk" value="${v}" ${cur === v ? 'checked' : ''} onchange="switchBackend('${v}')"><b>${t}</b>${v === 'auto' ? '<span class="chip">默认</span>' : ''}</div>
          <div class="hint" style="margin-top:4px">${d}</div></label>`).join('')}
        <div class="note mt8">安全提示：B5 后端会把完整权重加载进 GPU 显存（约 1.2GB）；若显存不足会回退到演示后端并在结果里注明。演示后端的输出不能写进论文结果。</div>
      </div>
      <div class="card">
        <h2>服务健康</h2>
        ${h ? `<div class="kv">
          <dt>服务</dt><dd>${esc(h.service)} v${esc(h.version)}</dd>
          <dt>运行模式</dt><dd>${esc(h.mode)} · 仅本机</dd>
          <dt>当前生效</dt><dd>${h.backend === 'b5' ? 'B5 主后端' : '离线演示后端'}</dd>
          <dt>模型文件</dt><dd class="small" style="word-break:break-all">${esc(h.model)}</dd>
          <dt>适配器</dt><dd class="mono small">${esc(h.adapter || '—')}</dd>
          <dt>设备</dt><dd>${esc(h.device || '—')}</dd>
          <dt>运行时长</dt><dd>${Math.round(h.uptime_sec)} s</dd>
          <dt>数据库</dt><dd>SQLite（本机 runtime/semro.db）</dd>
        </div>${h.fallback ? `<div class="note red mt8">${esc(h.fallback_reason)}</div>` : ''}` : `<div class="note red">未连接服务</div>`}
        <div class="mt12"><button class="btn sm" onclick="renderSettings()">${ICO.refresh} 刷新状态</button></div>
      </div>
    </div>
    <div class="card mt16">
      <h2>后端清单</h2>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>后端</th><th>名称</th><th>可用</th><th>模型</th><th>适配器</th><th>说明</th></tr></thead><tbody>
        ${st.map(b => `<tr><td class="mono">${esc(b.backend)}</td><td>${esc(b.label)}</td><td>${b.available ? '<span class="chip green">可用</span>' : '<span class="chip red">不可用</span>'}</td><td class="small" style="word-break:break-all">${esc(b.model)}</td><td class="mono small">${esc(b.adapter || '—')}</td><td class="small">${esc(b.note)}</td></tr>`).join('')}
      </tbody></table></div>
    </div>
    <div class="card mt16">
      <h2>API 速查 <span class="sub"><a href="/api/openapi.json" target="_blank">OpenAPI JSON</a></span></h2>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>方法</th><th>路径</th><th>说明</th></tr></thead><tbody>
        <tr><td>GET</td><td class="mono">/api/health?backend=auto</td><td>健康检查、当前后端与模型状态</td></tr>
        <tr><td>POST</td><td class="mono">/api/analyze</td><td>单条审核 {q, r, backend} → 八字段结果并写入历史</td></tr>
        <tr><td>POST</td><td class="mono">/api/batch</td><td>批量审核 {items:[{q,r}], backend}（≤200）</td></tr>
        <tr><td>POST</td><td class="mono">/api/consistency/compare</td><td>改写/反事实对照 {q,r,r2,type,expected}</td></tr>
        <tr><td>GET</td><td class="mono">/api/history</td><td>历史筛选：label / status / category / keyword / page</td></tr>
        <tr><td>POST</td><td class="mono">/api/reviews</td><td>复核写回 {id,status,corrected_label,note}</td></tr>
        <tr><td>GET</td><td class="mono">/api/export?format=csv|json</td><td>按当前筛选条件导出</td></tr>
        <tr><td>GET/POST</td><td class="mono">/api/annotation/items · /api/annotations</td><td>标注样本、提交标注、Kappa 计算</td></tr>
      </tbody></table></div>
    </div>`);
}
async function switchBackend(v) {
  S.backend = v; localStorage.setItem('semro_backend', v);
  const h = await refreshHealth(true);
  toast('已切换后端：' + (h ? (h.backend === 'b5' ? 'B5 主后端' : '离线演示') : v) + (h && h.fallback ? '（B5 不可用，已回退）' : ''));
  renderSettings();
}

/* ============================================================ 09 关于 */
async function renderAbout() {
  let h = S.health; if (!h) h = await refreshHealth(true);
  setHTML(`
    <div class="page-head">
      <div><h1>关于与引用</h1><div class="lead">SEMRO Studio v2.0.0 — 北京交通大学本科毕业设计《基于语义特征的大模型内容风险检测设计与实现》配套开源系统。</div></div>
    </div>
    <div class="grid g-3-2">
      <div class="card">
        <h2>项目简介</h2>
        <p class="small" style="line-height:1.85;margin:0 0 10px">SEMRO（Structured Evidence-guided Moderation with Relation-grounded Objectives）面向“中文大模型助手回复是否表达攻击”这一任务：同一个单行 JSON 输出安全等级、风险类别、逐字证据与评价关系五元组（主体、对象、表达、极性、立场），服务端核验证据是回复原文的连续子串；训练时同时约束“语义保持改写判断稳定”与“单槽位关系反事实判断跟着变”。系统把这一研究结果做成可本地运行、可复核、可标注的 Web 与移动 PWA 应用。</p>
        <div class="grid g2">
          <div><h3>已实现</h3><ul class="list-check">
            <li>单条检测：证据高亮 + 字符偏移 + 关系表 + 存疑转人工</li>
            <li>批量检测：JSONL/CSV、结果表、CSV/JSON 导出、逐条留痕</li>
            <li>一致性检验：改写对 / 反事实对并排判定</li>
            <li>复核队列：确认 / 改判 / 需进一步核查 + 审计</li>
            <li>实验看板：v1 主结果、显著性、消融、结构化与真实数据</li>
            <li>标注中心：A/B 独立标注、Cohen's Kappa、演示样本 24 条</li>
            <li>移动端 PWA（app.html）：四 Tab、可安装、离线壳</li>
          </ul></div>
          <div><h3>边界</h3><ul class="list-check">
            <li>仅供研究与教学演示，不替代人工审核，不用于生产自动处置</li>
            <li>B5 骨干 0.6B、500 条合成诊断集，测试 n=103，单作者；结果不外推</li>
            <li>真实数据为判别式强基线（单种子），非生成式 SEMRO 结果</li>
            <li>真人 Kappa、LTP span-F1、CPU&lt;1s、诱导评测尚未完成</li>
            <li>单机单用户，不包含鉴权、多租户、高吞吐排队</li>
          </ul></div>
        </div>
        <h3>技术栈</h3>
        <div class="pill-row">
          <span class="chip">Python 3.10+ 标准库 HTTP</span><span class="chip">SQLite WAL</span><span class="chip">原生 HTML/CSS/JS</span>
          <span class="chip">PWA / Service Worker</span><span class="chip">Qwen3Guard-Gen-0.6B + PEFT LoRA</span><span class="chip">PyTorch（可选，仅 B5 后端）</span>
        </div>
      </div>
      <div>
        <div class="card">
          <h2>版本与状态</h2>
          <div class="kv">
            <dt>系统版本</dt><dd>v2.0.0（2026-12-25）</dd>
            <dt>作者</dt><dd>曹梓航（23281035）</dd>
            <dt>学院</dt><dd>北京交通大学 计算机科学与技术学院</dd>
            <dt>指导教师</dt><dd>郎丛妍</dd>
            <dt>当前后端</dt><dd>${h ? (h.backend === 'b5' ? 'B5 主后端' : '离线演示后端') : '未连接'}</dd>
            <dt>代码许可</dt><dd>MIT</dd>
            <dt>文档许可</dt><dd>CC BY-NC 4.0</dd>
          </div>
        </div>
        <div class="card mt16">
          <h2>如何引用</h2>
          <div class="raw-box" style="white-space:pre-wrap">@misc{semro2026,
  title  = {SEMRO: Structured Evidence-guided Moderation for Chinese Assistant Replies},
  author = {Zihang Cao},
  school = {Beijing Jiaotong University},
  year   = {2026},
  note   = {Undergraduate thesis; code: SEMRO Studio v2.0.0}
}</div>
        </div>
        <div class="card mt16">
          <h2>开源与发布</h2>
          <div class="hint">仓库根目录已包含 LICENSE、CITATION.cff、CHANGELOG.md、CONTRIBUTING.md、.github/workflows/ci.yml、Dockerfile 与 scripts/publish_github.ps1。推送前请先阅读 docs/DEPLOYMENT.md。</div>
        </div>
      </div>
    </div>`);
}

/* ------------------------------------------------------------ 初始化
   深链：?backend=b5|demo|auto 可临时指定后端；#analyze/0..5 打开检测页并自动跑第 i 个示例；
        #datasets/annotate 直接进入标注中心。 */
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => go(b.dataset.page)));
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  document.getElementById('drawer-mask').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
  const sp = new URLSearchParams(location.search);
  const qb = sp.get('backend');
  if (qb === 'b5' || qb === 'demo' || qb === 'auto') S.backend = qb;
  const raw = (location.hash || '').replace('#', '');
  const initial = raw.split('/')[0];
  go(PAGE_TITLE[initial] ? initial : 'dashboard');
  refreshHealth(true);
  if (raw.indexOf('analyze/') === 0) {
    const idx = parseInt(raw.split('/')[1], 10) || 0;
    const t = setInterval(() => {
      if (!S.meta) return;
      clearInterval(t);
      const s = (S.meta.samples || [])[idx];
      if (!s) return;
      A.q = s.q; A.r = s.r; A.result = null;
      renderAnalyze().then(() => runAnalyze());
    }, 120);
  } else if (raw === 'datasets/annotate') {
    setTimeout(() => { DS.tab = 'annotate'; DS.state = null; renderDatasets(); }, 350);
  }
});