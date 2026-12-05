import { ClipboardList, Route as RouteIcon, Plus, FolderSearch } from 'lucide-react';
import type { VolumeRecord } from '../model/records';

export function LedgerCard({
  records, currentId, onOpenTrace, onLoad, onRecordCurrent,
}: {
  records: VolumeRecord[];
  currentId: string | null;
  onOpenTrace: (r: VolumeRecord) => void;
  onLoad: (r: VolumeRecord) => void;
  onRecordCurrent: () => void;
}) {
  return <section className="panel v-card ledger">
    <header className="panel-head">
      <div><ClipboardList size={17} /><h2>体积记录点</h2></div>
      <button className="action tiny" onClick={onRecordCurrent}><Plus size={14} /> 记录当前界</button>
    </header>
    <div className="panel-body v-body">
      <ol className="record-list">
        {records.map(r => (
          <li key={r.id} className={`record-row ${r.id === currentId ? 'current' : ''}`}>
            <div className="record-main">
              <div className="record-title-line">
                <span className="record-code">{r.code}</span>
                <strong>{r.title}</strong>
                {r.manual && <span className="manual-tag">本次</span>}
                {r.id === currentId && <span className="current-tag">海图当前</span>}
              </div>
              <div className="record-meta">
                <span>{r.stage} · {r.at}</span>
                <span className={`record-bounds ${r.summary.feasible ? '' : 'warn-text'}`}>
                  {r.summary.feasible
                    ? `${r.summary.lowWan}–${r.summary.highWan} 万 m³`
                    : '无共同解'}
                </span>
              </div>
              <div className="record-actions">
                <button className="action tiny trace-btn" onClick={() => onOpenTrace(r)}>
                  <FolderSearch size={13} /> 回各轮原始交叉测线
                </button>
                <button className="icon-btn small" title="载入该记录配置到海图" aria-label={`载入 ${r.code} 配置`} onClick={() => onLoad(r)}>
                  <RouteIcon size={14} />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  </section>;
}
