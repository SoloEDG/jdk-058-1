import { GitCompareArrows, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import type { CompareRow } from '../model/solver';
import type { SupplementId } from '../model/survey';

const SIDE_BADGE: Record<CompareRow['side'], { text: string; cls: string }> = {
  lower: { text: '主要缩小下界', cls: 'side-lower' },
  upper: { text: '主要缩小上界', cls: 'side-upper' },
  both: { text: '两侧收紧', cls: 'side-both' },
  none: { text: '基线', cls: 'side-none' },
};

export function SupplementCard({
  rows, selected, onSelect,
}: {
  rows: CompareRow[];
  selected: SupplementId;
  onSelect: (s: SupplementId) => void;
}) {
  const maxHigh = Math.max(...rows.map(r => r.highWan), 1);
  const selectedRow = rows.find(r => r.supplement === selected) ?? rows[0];
  return <section className="panel v-card">
    <header className="panel-head">
      <div><GitCompareArrows size={17} /><h2>补测剖面对比</h2></div>
      <span className="instrument">缩界归因</span>
    </header>
    <div className="panel-body v-body">
      <div className="segmented supplement-seg" role="group" aria-label="选择纳入解算的补测剖面">
        {rows.map(r => (
          <button key={r.supplement} type="button" aria-pressed={selected === r.supplement}
            className={selected === r.supplement ? 'active' : ''}
            onClick={() => onSelect(r.supplement)}>
            {r.short}
          </button>
        ))}
      </div>
      <div className="compare-rows">
        {rows.map(r => {
          const badge = SIDE_BADGE[r.side];
          const active = selected === r.supplement;
          const leftPct = (r.lowWan / maxHigh) * 100;
          const widthPct = Math.max(2, ((r.highWan - r.lowWan) / maxHigh) * 100);
          return (
            <button key={r.supplement} type="button" className={`compare-row ${active ? 'selected' : ''}`}
              onClick={() => onSelect(r.supplement)} aria-pressed={active}>
              <div className="compare-row-top">
                <span className="compare-name">{r.label}</span>
                <span className={`side-badge ${badge.cls}`}>{badge.text}</span>
              </div>
              <div className="compare-bounds">
                <strong>{r.lowWan.toFixed(1)} – {r.highWan.toFixed(1)}</strong>
                <span>万 m³</span>
                <span className="compare-deltas">
                  {r.dLowWan > 0.05 && <em className="delta-up"><ArrowUpRight size={12} />下 +{r.dLowWan.toFixed(1)}</em>}
                  {r.dHighWan < -0.05 && <em className="delta-down"><ArrowDownRight size={12} />上 {r.dHighWan.toFixed(1)}</em>}
                  {r.supplement === 'none' && <em className="delta-base"><Minus size={12} />对照基线</em>}
                </span>
              </div>
              <div className="range-track" aria-hidden>
                <span className="range-seg" style={{ left: `${leftPct}%`, width: `${widthPct}%` }} />
              </div>
            </button>
          );
        })}
      </div>
      <p className="compare-verdict" role="status">
        <strong>{selectedRow.short}：</strong>{selectedRow.verdict}
      </p>
      <p className="compare-method">Δ 均在同一参考点与同一 δ/τ 设界下计算；切换剖面即重算海图三类判定与体积界。</p>
    </div>
  </section>;
}
