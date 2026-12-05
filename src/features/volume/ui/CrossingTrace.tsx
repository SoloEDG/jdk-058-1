import { useEffect } from 'react';
import { X, Crosshair } from 'lucide-react';
import type { SurveyData, SurveyLine, LineId } from '../model/survey';
import { REF_SITE, WALLS } from '../model/survey';
import type { Point } from '../../../shared/geometry';
import type { VolumeRecord } from '../model/records';
import { activeLineIds } from '../model/solver';

function ProfilePlot({ line, refQ, showRef }: { line: SurveyLine; refQ?: number; showRef: boolean }) {
  const W = 480, H = 168, padL = 44, padR = 12, padT = 14, padB = 26;
  const alongMax = Math.max(...line.samples.map(s => s.along), 1);
  const zs = line.samples.map(s => s.z);
  let zMin = Math.min(...zs, refQ ?? Infinity) - 0.8;
  let zMax = Math.max(...zs, refQ ?? -Infinity) + 0.8;
  if (!Number.isFinite(zMin)) { zMin = 0; zMax = 8; }
  const sx = (a: number) => padL + (a / alongMax) * (W - padL - padR);
  const sy = (z: number) => padT + (1 - (z - zMin) / (zMax - zMin)) * (H - padT - padB);
  const path = line.samples.map((s, i) => `${i === 0 ? 'M' : 'L'}${sx(s.along).toFixed(1)},${sy(s.z).toFixed(1)}`).join(' ');
  const yTicks = 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="profile-plot" role="img"
      aria-label={`${line.name} 原始高度测线剖面，${line.samples.length} 个样本`}>
      {Array.from({ length: yTicks + 1 }, (_, i) => {
        const z = zMin + (zMax - zMin) * i / yTicks;
        const y = sy(z);
        return <g key={i}>
          <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#2a4650" strokeWidth={1} />
          <text x={padL - 6} y={y + 3} textAnchor="end" className="pp-axis">{z.toFixed(1)}</text>
        </g>;
      })}
      {[0, 0.25, 0.5, 0.75, 1].map(f => {
        const a = alongMax * f, x = sx(a);
        return <text key={f} x={x} y={H - 9} textAnchor="middle" className="pp-axis">{Math.round(a)}</text>;
      })}
      <text x={padL} y={H - 0} className="pp-axis" />
      <text x={W - padR} y={H - 0} textAnchor="end" className="pp-axis">沿测线距离 m →</text>
      <text x={12} y={padT + 6} className="pp-axis">高程异常 m</text>
      {showRef && refQ !== undefined && (
        <g>
          <line x1={padL} x2={W - padR} y1={sy(refQ)} y2={sy(refQ)} stroke="#86dddb" strokeWidth={1.4} strokeDasharray="6 4" />
          <text x={W - padR - 4} y={sy(refQ) - 4} textAnchor="end" className="pp-ref">参考比对 q={refQ.toFixed(2)} m</text>
        </g>
      )}
      {line.gaps.map((g, i) => {
        const x1 = sx(g.from), x2 = sx(g.to);
        return <rect key={i} x={x1} y={padT} width={Math.max(2, x2 - x1)} height={H - padT - padB} fill="rgba(248,113,113,0.10)" stroke="#f87171" strokeDasharray="3 3" />;
      })}
      <path d={path} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {line.crossings.map((cr, i) => (
        <g key={i}>
          <line x1={sx(cr.along)} x2={sx(cr.along)} y1={padT} y2={H - padB} stroke="#ffffff" strokeWidth={1} strokeDasharray="3 3" opacity={0.7} />
          <circle cx={sx(cr.along)} cy={sy(line.samples.reduce((best, s) => Math.abs(s.along - cr.along) < Math.abs(best.along - cr.along) ? s : best, line.samples[0]).z)} r={3.4} fill="#fff" />
          <text x={sx(cr.along) + 4} y={padT + 10 + (i % 2) * 12} className="pp-cross">×{cr.with} 交叉</text>
        </g>
      ))}
    </svg>
  );
}

function MiniMap({ data, activeIds }: { data: SurveyData; activeIds: LineId[] }) {
  const active = new Set(activeIds);
  return (
    <svg viewBox="0 0 960 560" className="trace-minimap" role="img" aria-label="该记录各轮测线与交叉点海图位置">
      <rect width={960} height={560} fill="#0c1d26" />
      {Array.from({ length: 11 }, (_, i) => <line key={'v' + i} x1={i * 80} x2={i * 80} y1={0} y2={560} stroke="#8db9cc18" />)}
      {Array.from({ length: 8 }, (_, i) => <line key={'h' + i} x1={0} x2={960} y1={i * 80} y2={i * 80} stroke="#8db9cc18" />)}
      {WALLS.map(w => <ellipse key={w.id} cx={w.x} cy={w.y} rx={w.rx} ry={w.ry} fill="#1b2c33" stroke={w.role === 'reference-ridge' ? '#5fb8b6' : '#b5655c'} strokeWidth={2} />)}
      {Object.values(data.lines).map(l => {
        const on = active.has(l.id);
        const d = l.track.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
        return <path key={l.id} d={d} fill="none" stroke={l.color} strokeWidth={on ? 3.2 : 1.4} opacity={on ? 1 : 0.28} strokeDasharray={on ? undefined : '5 6'} strokeLinecap="round" />;
      })}
      {[...data.lines.R1.crossings, ...data.lines.R2.crossings, ...data.lines.P3.crossings]
        .reduce<{ key: string; at: Point; labels: LineId[] }[]>((acc, cr) => {
          const key = `${Math.round(cr.at.x / 6)},${Math.round(cr.at.y / 6)}`;
          const found = acc.find(a => a.key === key);
          if (found) { if (!found.labels.includes(cr.with)) found.labels.push(cr.with); }
          else acc.push({ key, at: cr.at, labels: [cr.with] });
          return acc;
        }, [])
        .map((cr, i) => {
          const isMain = Math.hypot(cr.at.x - 700, cr.at.y - 229) < 8;
          return (
            <g key={i}>
              <circle cx={cr.at.x} cy={cr.at.y} r={8} fill="none" stroke="#fff" strokeWidth={1.8} />
              <text x={isMain ? cr.at.x + 12 : cr.at.x + 10} y={isMain ? cr.at.y + 26 : cr.at.y - 12}
                fill="#fff" fontSize={15} fontFamily="monospace">×{cr.labels.join('/')}</text>
            </g>
          );
        })}
      <g transform={`translate(${REF_SITE.x},${REF_SITE.y})`}>
        <circle r={10} fill="none" stroke="#86dddb" strokeWidth={2} />
        <circle r={4} fill="#86dddb" />
        <text x={14} y={4} fill="#86dddb" fontSize={15} fontFamily="monospace">参考点 R</text>
      </g>
      <text x={668} y={212} fill="#ffc785" fontSize={15} textAnchor="end" fontFamily="monospace">喷口 V-1</text>
    </svg>
  );
}

export function CrossingTrace({
  record, data, onClose, onLoad,
}: {
  record: VolumeRecord;
  data: SurveyData;
  onClose: () => void;
  onLoad: (r: VolumeRecord) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ids = activeLineIds(record.config);
  const qOf = (id: LineId): number | undefined => {
    if (!record.config.reference) return undefined;
    if (id === 'R1') return data.refReadings.find(r => r.round === 'R1')?.q;
    if (id === 'R2') return data.refReadings.find(r => r.round === 'R2')?.q;
    return data.supplementRef.q;
  };

  return (
    <div className="modal-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="trace-modal" role="dialog" aria-modal="true" aria-label={`${record.code} 原始交叉测线回溯`}>
        <header className="trace-head">
          <div>
            <span className="trace-code"><Crosshair size={14} /> {record.code} · {record.stage}</span>
            <h3>{record.title}</h3>
            <p>{record.note}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭原始测线回溯"><X size={18} /></button>
        </header>
        <div className="trace-body">
          <div className="trace-summary">
            <span>该记录共同允许体积</span>
            <strong className={record.summary.feasible ? '' : 'warn-text'}>
              {record.summary.feasible ? `${record.summary.lowWan} – ${record.summary.highWan} 万 m³` : '界内无共同解'}
            </strong>
            <span className="trace-cfg">
              轮次 {record.config.roundIds.join('+')} · 补测 {record.config.supplement} ·
              参考点 {record.config.reference ? '已架设' : '未架设'} ·
              δ ±{record.config.drift.toFixed(1)} m · 潮压 ±{record.config.tide.toFixed(1)} m
            </span>
          </div>
          <MiniMap data={data} activeIds={ids} />
          <div className="profile-grid">
            {ids.map(id => {
              const line = data.lines[id];
              const zs = line.samples.map(s => s.z);
              return (
                <figure key={id} className="profile-fig">
                  <figcaption className="profile-title">
                    <span className="profile-dot" style={{ background: line.color }} />
                    <strong>{line.name}</strong>
                    <small>{line.samples.length} 个原始样本 · 读数 {Math.min(...zs).toFixed(1)} ~ {Math.max(...zs).toFixed(1)} m</small>
                  </figcaption>
                  <ProfilePlot line={line} refQ={qOf(id)} showRef={record.config.reference} />
                </figure>
              );
            })}
          </div>
          <p className="trace-hint">
            剖面为各轮高度计原始高程异常读数（含零漂与潮压共模项）；红色带为岩壁遮挡缺段，白色虚线为与其他测线的交叉位置，青色虚线为参考岩脊比对读数。
          </p>
        </div>
        <footer className="trace-foot">
          <button className="action ghost" onClick={onClose}>返回海图</button>
          <button className="action primary" onClick={() => onLoad(record)}>载入该记录配置并回到海图</button>
        </footer>
      </div>
    </div>
  );
}
