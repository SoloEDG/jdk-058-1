import { useMemo, useState } from 'react';
import { Download, RotateCcw, Waves, Ship, CheckCircle2, AlertTriangle } from 'lucide-react';
import { buildSurveyData, REF_SITE } from '../model/survey';
import type { SupplementId } from '../model/survey';
import type { Point } from '../../../shared/geometry';
import { solveAnalysis, compareSupplements, DEFAULT_CONFIG, type AnalysisConfig } from '../model/solver';
import { createSeedRecords, makeRecord, buildArchive, downloadArchive, type VolumeRecord } from '../model/records';
import { VolumeChart } from './VolumeChart';
import { CalibrationCard } from './CalibrationCard';
import { SupplementCard } from './SupplementCard';
import { InterpretationCard } from './InterpretationCard';
import { LedgerCard } from './LedgerCard';
import { CrossingTrace } from './CrossingTrace';
import '../volume.css';

const DATA = buildSurveyData();

function nowLabel() {
  const d = new Date();
  return `D3 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function VolumeWorkbench({ onSwitchDive }: { onSwitchDive?: () => void }) {
  const [config, setConfig] = useState<AnalysisConfig>({ ...DEFAULT_CONFIG });
  const [records, setRecords] = useState<VolumeRecord[]>(() => createSeedRecords(DATA));
  const [currentId, setCurrentId] = useState<string | null>('vr04');
  const [trace, setTrace] = useState<VolumeRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const result = useMemo(() => solveAnalysis(config, DATA), [config]);
  // 比较表在同一校准条件下给出四种剖面；校准条件变化时重算
  const compareRows = useMemo(() => compareSupplements(config, DATA), [
    config.roundIds, config.reference, config.drift, config.tide,
  ]);

  function patch(p: Partial<AnalysisConfig>) {
    setConfig(c => ({ ...c, ...p }));
    setCurrentId(null);
  }
  function establishReference() {
    setConfig(c => ({ ...c, reference: true }));
    setCurrentId(null);
    showToast('参考点 R 已在西脊岩脊架设，逐轮比对读数已纳入解算');
  }
  function clearReference() {
    setConfig(c => ({ ...c, reference: false }));
    setCurrentId(null);
    showToast('参考点已撤除：零漂与潮压共模项回到保守设界，多解解释重新成立');
  }
  function onChartClick(p: Point) {
    if (!config.reference && Math.hypot(p.x - REF_SITE.x, p.y - REF_SITE.y) < 34) establishReference();
  }
  function showToast(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(t => (t === text ? null : t)), 3600);
  }
  function loadRecord(r: VolumeRecord) {
    setConfig({ ...r.config });
    setCurrentId(r.id);
    setTrace(null);
    showToast(`已载入 ${r.code}「${r.title}」的轮次/参考/设界配置`);
  }
  function recordCurrent() {
    const n = records.filter(r => r.manual).length + 1;
    const code = `V-${String(records.length + 1).padStart(2, '0')}`;
    const title = config.supplement === 'none'
      ? `当前解算 · ${config.roundIds.join('+')} 交叉体积界`
      : `当前解算 · 含补测 ${config.supplement}`;
    const rec = makeRecord(`manual-${Date.now()}`, code, title, '玩家记录', nowLabel(), config, DATA,
      '玩家在当前参考点与 δ/τ 设界下记录的共同允许体积界，可随时回溯原始交叉测线。', true);
    setRecords(rs => [...rs, rec]);
    setCurrentId(rec.id);
    showToast(`已保存体积记录点 ${code}`);
  }
  function resetAll() {
    setConfig({ ...DEFAULT_CONFIG });
    setRecords(createSeedRecords(DATA));
    setCurrentId('vr04');
    setTrace(null);
    showToast('测算台已重置为 V-04 基线状态');
  }
  function doDownload() {
    const archive = buildArchive({ data: DATA, config, result, records, compare: compareRows });
    const name = downloadArchive(archive);
    const viable = result.interpretations.filter(i => i.status === 'viable' || i.status === 'confirmed').length;
    showToast(`已下载 ${name} · 含参考点坐标/比对读数与 ${viable} 条仍可成立的解释`);
  }

  const v = result.volume;
  const lowWan = (v.lowM3 / 10000).toFixed(1);
  const highWan = (v.highM3 / 10000).toFixed(1);
  const areaWan = (a: number) => (a / 10000).toFixed(2);

  return <main className="vm-app">
    <header className="vm-mast">
      <div className="vm-brand">
        <div className="brand-mark"><Waves size={24} /></div>
        <div>
          <span className="vm-kicker">TIDE MARK · MOUND VOLUME WORKSTATION</span>
          <h1>潮痕 <small>喷口下隆起体积测算 · 重复下潜高度测线</small></h1>
        </div>
      </div>
      <div className="vm-actions">
        {onSwitchDive && <button className="action ghost" onClick={onSwitchDive}><Ship size={15} /> ROV 潜航模式</button>}
        <button className="action primary" onClick={doDownload}><Download size={15} /> 下载分析档案</button>
        <button className="icon-btn" title="重置测算" aria-label="重置测算" onClick={resetAll}><RotateCcw size={16} /></button>
      </div>
    </header>

    <div className="vm-deck">
      <section className="panel chart-panel">
        <header className="panel-head chart-head">
          <div><Waves size={17} /><h2>北沟热泉区 · 海图判定</h2></div>
          <div className="chart-legend" aria-label="图例">
            <span><i className="sw sw-conf" />观测证实隆起</span>
            <span><i className="sw sw-excl" />只能排除区域</span>
            <span><i className="sw sw-amb" />多种解释区域</span>
          </div>
        </header>
        <VolumeChart data={DATA} result={result} onChartClick={onChartClick} />
        <div className="chart-legend-line">
          <span><i className="ln" style={{ background: '#67e8f9' }} />L1 第1轮</span>
          <span><i className="ln" style={{ background: '#fbbf24' }} />L2 第2轮</span>
          <span><i className="ln" style={{ background: '#5eead4' }} />P3-A 东隙</span>
          <span><i className="ln" style={{ background: '#c4b5fd' }} />P4-B 北翼</span>
          <span><i className="mk-ref" />参考点 R</span>
          <span><i className="gap-sw" />岩壁遮挡空区</span>
          <span className="chart-hint">悬停单元查看允许高程区间；点击岩脊上的参考标记可架设/确认参考点</span>
        </div>
        <div className={`volume-readout ${v.feasible ? '' : 'infeasible'}`}>
          <div className="vr-main">
            <span className="vr-label">不同轮次共同允许的隆起体积{config.supplement !== 'none' ? `（含 ${config.supplement}）` : ''}</span>
            {v.feasible
              ? <strong className="vr-numbers">{lowWan} <em>–</em> {highWan} <small>万 m³</small></strong>
              : <strong className="vr-numbers warn-text">界内无共同解</strong>}
            <span className="vr-m3">{v.feasible ? `${v.lowM3.toLocaleString()} – ${v.highM3.toLocaleString()} m³` : '请调整 δ / τ 界限或参考点'}</span>
          </div>
          <div className="vr-stats">
            <div><span className="dot dot-conf" /><strong>{v.confirmedCells}</strong><small>证实单元 · {areaWan(v.confirmedArea)} 万m²</small></div>
            <div><span className="dot dot-excl" /><strong>{v.excludedCells}</strong><small>排除单元 · {areaWan(v.excludedArea)} 万m²</small></div>
            <div><span className="dot dot-amb" /><strong>{v.ambiguousCells}</strong><small>多解单元 · {areaWan(v.ambiguousArea)} 万m²</small></div>
            <div><span className="dot dot-gap" /><strong>{v.gapCells}</strong><small>测线空区单元</small></div>
          </div>
        </div>
        {!v.feasible && (
          <div className="readout-warn"><AlertTriangle size={14} /> 当前设界与交叉/参考观测不相容，下方界限仅为投影值；请在左侧放宽界限。</div>
        )}
        {v.feasible && result.interpretations[0]?.status === 'rejected' && (
          <div className="readout-ok"><CheckCircle2 size={14} /> 交叉核部在最不利零漂＋潮压取向下仍高于检出阈：核心隆起可由观测证实。</div>
        )}
      </section>

      <aside className="vm-right">
        <CalibrationCard config={config} data={DATA} feasible={v.feasible}
          onChange={patch} onEstablishReference={establishReference} onClearReference={clearReference}
          onRelax={() => patch({ drift: 2.2, tide: 1.3 })} />
        <SupplementCard rows={compareRows} selected={config.supplement}
          onSelect={(s: SupplementId) => patch({ supplement: s })} />
        <InterpretationCard interpretations={result.interpretations} />
        <LedgerCard records={records} currentId={currentId}
          onOpenTrace={setTrace} onLoad={loadRecord} onRecordCurrent={recordCurrent} />
      </aside>
    </div>

    <footer className="vm-foot">
      <span>潮痕 TIDE MARK · 北沟热泉调查航次 · 网格 12 m · 比例尺 100 px = 100 m</span>
      <span>下载档案保留参考点坐标/比对读数、全部原始测线与仍可成立的解释</span>
    </footer>

    {trace && <CrossingTrace record={trace} data={DATA} onClose={() => setTrace(null)} onLoad={loadRecord} />}
    {toast && <div className="vm-toast" role="status"><CheckCircle2 size={15} /> {toast}</div>}
  </main>;
}
