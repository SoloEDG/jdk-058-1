import { Anchor, Gauge, AlertTriangle, CheckCircle2, MapPin, RefreshCw, Trash2 } from 'lucide-react';
import type { SurveyData } from '../model/survey';
import { REF_SITE } from '../model/survey';
import type { AnalysisConfig } from '../model/solver';

export function CalibrationCard({
  config, data, feasible, onChange, onEstablishReference, onClearReference, onRelax,
}: {
  config: AnalysisConfig;
  data: SurveyData;
  feasible: boolean;
  onChange: (patch: Partial<AnalysisConfig>) => void;
  onEstablishReference: () => void;
  onClearReference: () => void;
  onRelax: () => void;
}) {
  return <section className="panel v-card">
    <header className="panel-head">
      <div><Anchor size={17} /><h2>参考点与系统差设界</h2></div>
      <span className="instrument">δ / τ</span>
    </header>
    <div className="panel-body v-body">
      <div className={`ref-box ${config.reference ? 'on' : 'off'}`}>
        <div className="ref-head">
          <MapPin size={15} />
          <strong>远处不动岩脊参考点 R</strong>
          <span className={`status-pill ${config.reference ? 'ok' : 'wait'}`}>{config.reference ? '已架设' : '未架设'}</span>
        </div>
        <p className="ref-coord">西脊岩脊（西脊岩墙）· E {REF_SITE.x} / N {560 - REF_SITE.y}（距喷口约 290 m，岩体不动、无火山形变）</p>
        {config.reference && (
          <ul className="ref-readings">
            {data.refReadings.map(r => (
              <li key={r.round}>
                <span className="round-tag" style={{ color: r.round === 'R1' ? '#67e8f9' : '#fbbf24' }}>{r.round}</span>
                <span>{r.time} 比对读数</span>
                <strong className="mono">{r.q > 0 ? '+' : ''}{r.q.toFixed(2)} m</strong>
              </li>
            ))}
            <li>
              <span className="round-tag" style={{ color: '#5eead4' }}>R3</span>
              <span>{data.supplementRef.time} 补测窗口比对</span>
              <strong className="mono">+{data.supplementRef.q.toFixed(2)} m</strong>
            </li>
          </ul>
        )}
        {config.reference ? (
          <div className="ref-actions">
            <button className="action primary" onClick={onEstablishReference}><RefreshCw size={14} /> 重新架设 / 确认参考点</button>
            <button className="action ghost" onClick={onClearReference}><Trash2 size={14} /> 撤除参考点</button>
          </div>
        ) : (
          <button className="action primary full" onClick={onEstablishReference}>
            <Anchor size={15} /> 在西脊岩脊架设参考点
          </button>
        )}
      </div>

      <label className="bound-slider">
        <span><Gauge size={14} /> 高度计零漂界 δ（每轮 |bᵣ|）<strong>±{config.drift.toFixed(1)} m</strong></span>
        <input type="range" min={0.4} max={6} step={0.1} value={config.drift}
          aria-label="高度计零漂界限，米"
          onChange={e => onChange({ drift: +e.target.value })} />
        <small>仪器标称约 ±2.5 m；调小会收紧体积界，过小可能与参考读数不相容。</small>
      </label>
      <label className="bound-slider">
        <span><WavesIcon /> 同潮压弹性位移界 τ（全航次共享）<strong>±{config.tide.toFixed(1)} m</strong></span>
        <input type="range" min={0} max={4} step={0.1} value={config.tide}
          aria-label="同一潮压对全航次地形弹性位移的界限，米"
          onChange={e => onChange({ tide: +e.target.value })} />
        <small>潮压加载使整片地形/基准共同升降；它与零漂同为共模项，可拼成假升高。</small>
      </label>

      {!feasible && (
        <div className="infeasible-banner" role="alert">
          <AlertTriangle size={16} />
          <div><strong>当前设界下各轮没有共同解</strong>
            <p>δ/τ 界限与交叉测线或参考点读数冲突，体积界暂不可信。</p>
          </div>
          <button className="action tiny" onClick={onRelax}>放宽至相容</button>
        </div>
      )}
      {feasible && config.reference && (
        <p className="calib-ok"><CheckCircle2 size={13} /> 参考比对带与 δ/τ 设界相容，解算采用联合区间。</p>
      )}
    </div>
  </section>;
}

function WavesIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2 6c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M2 12c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M2 18c2 0 2 2 4 2s2-2 4-2 2 2 4 2 2-2 4-2 2 2 4 2"/></svg>;
}
