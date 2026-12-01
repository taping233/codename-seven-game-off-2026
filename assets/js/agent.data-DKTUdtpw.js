import{ey as m,ez as g,eA as y,eh as C,eB as S,h as i,eC as R,e as f}from"./index-WdhXbM4l.js";import"./vendor-runtime-Bplpvbef.js";import"./game-card-catalog-DQItyWti.js";const x=e=>{const t=new Date(e);return`${String(t.getMonth()+1).padStart(2,"0")}-${String(t.getDate()).padStart(2,"0")} ${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")}`},w={clear:"通关撤离",extract:"撤离",death:"死亡",abandon:"放弃"},u={human:{label:"真人",cls:"human"},agent:{label:"Agent",cls:"bot"},mixed:{label:"混合干预",cls:"bot"},unknown:{label:"未记录",cls:""},greedy:{label:"脚本·贪心",cls:"bot"},random:{label:"脚本·随机",cls:"bot"},llm:{label:"LLM",cls:"llm"}},D=e=>{const t=u[e];return t?`<span class="devc-driver sm ${t.cls}">${t.label}</span>`:`<span class="devc-driver sm">${i(e)}</span>`},$=e=>{var t;return((t=u[e])==null?void 0:t.label)||e},L=e=>{var o;const t=e&&e.provenance,a=R(e);if((a==="agent"||a==="mixed")&&t.agentDriver){const n=((o=u[t.agentDriver])==null?void 0:o.label)||t.agentDriver;return`<span class="devc-driver sm bot" title="${f(n)}">${$(a)}·${i(n)}</span>`}return D(a)};function p(e,t,a){const o=new Blob([t],{type:a}),n=URL.createObjectURL(o),r=document.createElement("a");r.href=n,r.download=e,document.body.appendChild(r),r.click(),r.remove(),setTimeout(()=>URL.revokeObjectURL(n),1e4)}function l(e,t,a=""){return`<div class="doom-stat"><span class="ds-k">${e}</span><b class="ds-v ${a}">${t}</b></div>`}function O(){const e=C(),t=S(e),a=t.overall,o=Object.entries(t.deathByLayer).sort((s,d)=>+s[0]-+d[0]).map(([s,d])=>`<div class="dt-bar-row"><span>第 ${s} 层</span><i style="width:${Math.min(100,d*20)}%"></i><b>${d}</b></div>`).join("")||'<p class="ov-note">暂无死亡记录。</p>',n=t.topCards.length?t.topCards.map(s=>`<tr><td>${i(s.name)}</td><td>${i(s.rarity)}</td><td>${s.carriedCount}</td><td>${s.value}</td></tr>`).join(""):'<tr><td colspan="4" class="dim">暂无带出记录</td></tr>',r=(s,d)=>{const v=Object.entries(d).sort((h,c)=>c[1].runs-h[1].runs).map(([h,c])=>`<tr><td>${i($(h))}</td><td>${c.runs}</td><td>${c.clearRate}%</td><td>${c.extractRate}%</td><td>${c.avgCarriedValue}</td></tr>`).join("");return`<section class="hub-card"><h3>${s}</h3>
      <table class="dt-table"><thead><tr><th>分组</th><th>局数</th><th>通关率</th><th>撤离率</th><th>均价值</th></tr></thead><tbody>${v||'<tr><td colspan="5" class="dim">—</td></tr>'}</tbody></table></section>`},b=e.slice(-20).reverse().map(s=>`<tr><td>${x(s.ts)}</td><td>${L(s)}</td><td>${w[s.outcome]||i(s.outcome)}</td><td>${s.maxLayer??"—"}</td><td>${s.turns??"—"}</td><td>${s.carriedValue}</td></tr>`).join("");return`
    <div class="doom-stats" style="margin:8px 0">
      ${l("总局数",t.total)}
      ${l("通关率",a.clearRate+"%","good")}
      ${l("撤离率",a.extractRate+"%","good")}
      ${l("死亡率",a.deathRate+"%","bad")}
      ${l("均带出价值",a.avgCarriedValue,"gold")}
      ${l("战斗胜率",a.battleWinRate+"%")}
    </div>
    <p class="ov-note">样本 ${t.total} 局（本地环形缓冲，最多保留 200 局）${t.total===0?"——当前为空，先跑一局再回来看。":""}真人局与辅助局混记，辅助局胜率不作为自然平衡依据。</p>
    <p class="ov-note">口径：「通关撤离」行记入库卡（savedCards），「撤离」行记带出卡（carriedCards），均为最终确定集合——撤离时未选中的候选不入账。</p>
    <div class="dt-grid">
      <section class="hub-card"><h3>死亡层分布</h3><div class="dt-bars">${o}</div></section>
      <section class="hub-card"><h3>高价值带出卡 Top</h3>
        <table class="dt-table"><thead><tr><th>卡牌</th><th>稀有度</th><th>带出</th><th>单价</th></tr></thead><tbody>${n}</tbody></table></section>
      ${r("按驱动对比",t.byDriver)}
      ${r("按职业对比",t.byClass)}
      ${r("按模式对比",t.byMode)}
      <section class="hub-card"><h3>最近 20 局</h3>
        <table class="dt-table"><thead><tr><th>时间</th><th>驱动</th><th>结局</th><th>层</th><th>行动</th><th>带出价值</th></tr></thead><tbody>${b||'<tr><td colspan="6" class="dim">暂无记录</td></tr>'}</tbody></table></section>
    </div>
    <div class="devc-actions"><div class="ov-btns">
      <button class="ov-btn" data-act="dataExportJSON">导出 JSON</button>
      <button class="ov-btn" data-act="dataExportCSV">导出 CSV</button>
    </div></div>
    <div class="devc-danger-zone">
      <div class="dz-txt"><b>清空本地跑局记录</b>
        <span>将删除本地全部 ${e.length} 局记录（含真人局），清空后不可恢复；如需留档请先用上方导出。</span></div>
      <button class="devc-danger-btn" data-act="dataClear">清空记录</button>
    </div>`}function j(e,t=()=>!0){const a=window.SDT.UI;a.act("dataExportJSON",()=>t()&&p(`sdt-runs-${Date.now()}.json`,m(),"application/json")),a.act("dataExportCSV",()=>t()&&p(`sdt-runs-${Date.now()}.csv`,g(),"text/csv")),a.act("dataClear",o=>{if(!t())return!1;if(o.confirm!=="1"){const n=document.querySelector('#ovBody [data-act="dataClear"]');n&&(n.dataset.confirm="1",n.textContent="确认清空？",n.classList.add("arm"));return}return y(),a.log("[[icon:tools]] 跑局记录已清空","sys"),e()})}function B({onRender:e=a=>{},isCurrent:t=()=>!0}={}){const a=window.SDT.UI;let o=null,n;const r=()=>t()&&!!(o!=null&&o.isConnected)&&a.el.ovBody.querySelector(".pg")===o&&a._overlayRevision===n&&!a.el.overlay.hidden&&!a.el.overlay.classList.contains("closing"),b=()=>{if(!t()||o&&!r())return!1;a.showOverlay("[[icon:chart]] 对局数据",`<div class="pg hub">${O()}</div>`,"page"),o=a.el.ovBody.querySelector(".pg"),n=a._overlayRevision;const s=o,d=n,v=()=>r()&&o===s&&n===d;return j(b,v),e({root:s,revision:n,isCurrent:v}),s};return b()}export{j as bindDataActions,O as dataPanelHTML,p as download,B as openDataPage};
