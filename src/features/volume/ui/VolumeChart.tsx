import { useEffect, useRef, useState } from 'react';
import { WORLD_SIZE, type SurveyData, type LineId, REF_SITE, WALLS, ROI, VENT, CROSSING } from '../model/survey';
import type { AnalysisResult, CellResult } from '../model/solver';
import { relief } from '../../terrain/lib/drawRelief';
import type { Point } from '../../../shared/geometry';

const VERDICT_META: Record<string, { label: string; color: string; fill: string }> = {
  confirmed: { label: '观测证实隆起', color: '#34d399', fill: 'rgba(52,211,153,0.52)' },
  excluded: { label: '只能排除（无隆起）', color: '#7db4d8', fill: 'rgba(96,165,250,0.20)' },
  ambiguous: { label: '多种解释并存', color: '#fbbf24', fill: 'rgba(251,191,36,0.20)' },
};

function makeHatch(color: string, gap = false): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = 14; tile.height = 14;
  const c = tile.getContext('2d')!;
  c.strokeStyle = color; c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(-3, 17); c.lineTo(17, -3);
  c.moveTo(-3, 3); c.lineTo(3, -3);
  c.moveTo(11, 17); c.lineTo(17, 11);
  c.stroke();
  if (gap) {
    c.beginPath(); c.moveTo(-3, -3); c.lineTo(17, 17);
    c.moveTo(-3, 11); c.lineTo(3, 17); c.moveTo(11, -3); c.lineTo(17, 3);
    c.stroke();
  }
  return tile;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 12, bg = 'rgba(7,19,26,0.78)') {
  ctx.font = `600 ${size}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
  const w = ctx.measureText(text).width + 12;
  const h = size + 9;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x - 6, y - size - 3, w, h, 4);
  ctx.fill();
  ctx.strokeStyle = color + '55'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y + 1);
  return w;
}

function strokeTrack(ctx: CanvasRenderingContext2D, pts: Point[], color: string, width: number, dash: number[] = []) {
  if (pts.length < 2) return;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]);
}

interface Hover { sx: number; sy: number; cell: CellResult | null; world: Point }

export function VolumeChart({
  data, result, onChartClick,
}: {
  data: SurveyData;
  result: AnalysisResult;
  onChartClick?: (p: Point) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const hatchBlue = useRef<CanvasPattern | null>(null);
  const hatchAmber = useRef<CanvasPattern | null>(null);
  const hatchGap = useRef<CanvasPattern | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    baseRef.current ??= relief();
    if (!hatchBlue.current) {
      hatchBlue.current = ctx.createPattern(makeHatch('rgba(125,180,216,0.55)'), 'repeat');
      hatchAmber.current = ctx.createPattern(makeHatch('rgba(251,191,36,0.5)'), 'repeat');
      hatchGap.current = ctx.createPattern(makeHatch('rgba(251,191,36,0.62)', true), 'repeat');
    }

    const W = WORLD_SIZE.width, H = WORLD_SIZE.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(baseRef.current, 0, 0);

    // 网格与坐标
    ctx.strokeStyle = '#8db9cc22'; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 0; i < W; i += 80) { ctx.moveTo(i, 0); ctx.lineTo(i, H); }
    for (let i = 0; i < H; i += 80) { ctx.moveTo(0, i); ctx.lineTo(W, i); }
    ctx.stroke();
    ctx.font = '11px "IBM Plex Mono",monospace'; ctx.fillStyle = '#b1ced1aa';
    for (let i = 80; i < W; i += 160) ctx.fillText(String(i).padStart(3, '0'), i + 4, 16);
    for (let i = 80; i < H; i += 160) ctx.fillText(String(H - i).padStart(3, '0'), 6, i - 5);

    // 分类网格
    const cellMap = new Map<string, CellResult>();
    for (const c of result.cells) cellMap.set(`${c.ix},${c.iy}`, c);
    for (const c of result.cells) {
      if (!c.insideRoi || c.verdict === 'outside') continue;
      const x = c.ix * 12, y = c.iy * 12;
      const meta = VERDICT_META[c.verdict];
      ctx.fillStyle = meta.fill;
      ctx.fillRect(x, y, 12, 12);
      if (c.verdict === 'excluded' && hatchBlue.current) { ctx.fillStyle = hatchBlue.current; ctx.fillRect(x, y, 12, 12); }
      if (c.verdict === 'ambiguous') {
        ctx.fillStyle = c.gap && hatchGap.current ? hatchGap.current! : hatchAmber.current!;
        ctx.fillRect(x, y, 12, 12);
      }
    }

    // ROI 边界
    ctx.save();
    ctx.strokeStyle = '#d7ece8aa'; ctx.lineWidth = 1.6; ctx.setLineDash([9, 6]);
    ctx.beginPath(); ctx.ellipse(ROI.cx, ROI.cy, ROI.rx, ROI.ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    label(ctx, '隆起体积调查区 ROI', ROI.cx - ROI.rx + 10, ROI.cy - ROI.ry + 22, '#d7ece8', 12);

    // 岩墙
    for (const w of WALLS) {
      ctx.save();
      ctx.beginPath(); ctx.ellipse(w.x, w.y, w.rx, w.ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = w.role === 'reference-ridge' ? 'rgba(10,26,32,0.66)' : 'rgba(20,14,16,0.72)';
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = w.role === 'reference-ridge' ? 'rgba(134,221,219,0.30)' : 'rgba(224,122,110,0.30)';
      ctx.lineWidth = 1.2;
      for (let k = -w.ry * 2; k < w.rx * 2; k += 13) {
        ctx.beginPath(); ctx.moveTo(w.x + k - w.ry, w.y + w.ry + 10); ctx.lineTo(w.x + k + w.ry, w.y - w.ry - 10); ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath(); ctx.ellipse(w.x, w.y, w.rx, w.ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = w.role === 'reference-ridge' ? '#5fb8b6' : '#b5655c';
      ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(w.x, w.y, w.rx * 0.62, w.ry * 0.62, 0, 0, Math.PI * 2);
      ctx.strokeStyle = w.role === 'reference-ridge' ? 'rgba(134,221,219,0.35)' : 'rgba(224,122,110,0.35)';
      ctx.lineWidth = 1; ctx.stroke();
      if (w.role === 'reference-ridge') label(ctx, '西脊岩脊 · 不动参考点', w.x - 78, w.y - w.ry - 8, '#86dddb', 12);
      else label(ctx, '东南岩壁 · 遮挡空区', w.x - 66, w.y + w.ry + 18, '#f09a8f', 12);
    }

    // 测线：未启用的候选剖面画淡虚线；启用的画原始样本轨迹
    const active = new Set<LineId>(result.activeIds);
    const lineOrder: LineId[] = ['P4', 'P3', 'R2', 'R1'];
    for (const id of lineOrder) {
      const line = data.lines[id];
      const isActive = active.has(id);
      if (!isActive) {
        strokeTrack(ctx, line.track, line.color + '3d', 1.6, [4, 7]);
        const mid = line.track[Math.floor(line.track.length / 2)];
        ctx.font = '11px monospace'; ctx.fillStyle = line.color + '99';
        ctx.fillText(line.short + '（备选未纳入）', mid.x + 8, mid.y - 8);
        continue;
      }
      // 设计航迹底
      strokeTrack(ctx, line.track, line.color + '2e', 5);
      // 实际样本连线（跳过缺段：按 samples 顺序连线，缺段处自然断开——样本本身不含 gap 内点，
      // 但 gap 两侧样本仍可能被直接相连；这里按沿程间隔 > 12 m 断笔）
      ctx.beginPath();
      let pen = false;
      let prevAlong = -99;
      for (const s of line.samples) {
        if (!pen || s.along - prevAlong > 12) { ctx.moveTo(s.x, s.y); pen = true; }
        else ctx.lineTo(s.x, s.y);
        prevAlong = s.along;
      }
      ctx.strokeStyle = line.color; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      // 样本点
      for (const s of line.samples) {
        ctx.beginPath(); ctx.arc(s.x, s.y, 1.7, 0, Math.PI * 2);
        ctx.fillStyle = line.color; ctx.fill();
      }
      // 缺段强调
      for (const g of line.gaps) {
        const a = pointAt(line.track, g.from), b = pointAt(line.track, g.to);
        strokeTrack(ctx, [a, b], 'rgba(248,113,113,0.95)', 3, [7, 6]);
        ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, Math.PI * 2); ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 交叉点标注（按线对去重；未启用的候选剖面交叉以预览样式画出）
    const crossPairs = new Map<string, { at: Point; a: LineId; b: LineId }>();
    for (const id of result.activeIds) {
      const line = data.lines[id];
      for (const cr of line.crossings) {
        const [a, b] = [id, cr.with].sort();
        const key = `${a}|${b}`;
        if (!crossPairs.has(key)) crossPairs.set(key, { at: cr.at, a: a as LineId, b: b as LineId });
      }
    }
    let xn = 1;
    for (const cp of crossPairs.values()) {
      const isMain = Math.hypot(cp.at.x - CROSSING.x, cp.at.y - CROSSING.y) < 6;
      const bothActive = active.has(cp.a) && active.has(cp.b);
      ctx.save();
      ctx.translate(cp.at.x, cp.at.y);
      ctx.strokeStyle = isMain ? '#ffffff' : bothActive ? '#e6fffb' : '#8fd8d2aa';
      ctx.lineWidth = 2;
      if (!bothActive) ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(0, 0, isMain ? 9 : 7, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-5, 0); ctx.moveTo(5, 0); ctx.lineTo(13, 0);
      ctx.moveTo(0, -13); ctx.lineTo(0, -5); ctx.moveTo(0, 5); ctx.lineTo(0, 13); ctx.stroke();
      ctx.restore();
      if (isMain) {
        label(ctx, '交叉点 X1 · 两轮同测喷口核', cp.at.x + 16, cp.at.y + 28, '#ffffff', 12);
      } else {
        xn += 1;
        const nameA = data.lines[cp.a].short, nameB = data.lines[cp.b].short;
        label(ctx, `交叉点 X${xn} · ${nameA}×${nameB}${bothActive ? '' : '（候选剖面）'}`,
          cp.at.x + 12, cp.at.y - 12, bothActive ? '#e6fffb' : '#9fc9c5', 11);
      }
    }

    // 喷口标记
    ctx.save();
    ctx.translate(VENT.x, VENT.y - 2);
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 22);
    glow.addColorStop(0, 'rgba(255,199,133,0.9)'); glow.addColorStop(1, 'rgba(255,199,133,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath();
    ctx.fillStyle = '#ffc785'; ctx.fill(); ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    label(ctx, '喷口 V-1', VENT.x + 12, VENT.y - 14, '#ffc785', 12);

    // 参考点
    if (result.config.reference) {
      const r = REF_SITE;
      ctx.save(); ctx.translate(r.x, r.y);
      ctx.strokeStyle = '#86dddb'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#86dddb'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, -11); ctx.moveTo(0, 11); ctx.lineTo(0, 16);
      ctx.moveTo(-16, 0); ctx.lineTo(-11, 0); ctx.moveTo(11, 0); ctx.lineTo(16, 0); ctx.stroke();
      ctx.restore();
      label(ctx, `参考点 R（E ${r.x} · N ${560 - r.y}）`, r.x + 16, r.y - 10, '#86dddb', 12);
    } else {
      const r = REF_SITE;
      ctx.save(); ctx.translate(r.x, r.y);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#fbbf24'; ctx.fill();
      ctx.restore();
      label(ctx, '参考岩脊（点击标记架设）', r.x + 16, r.y - 10, '#fbbf24', 12);
    }

    // 比例尺与指北
    const sy = H - 26;
    ctx.strokeStyle = '#b1ced1'; ctx.lineWidth = 2;
    ctx.strokeRect(W - 125, sy + 7, 100, 2);
    ctx.font = '11px monospace'; ctx.fillStyle = '#b1ced1'; ctx.fillText('100 m', W - 125, sy);
    ctx.fillText('N ↑', W - 40, 24);

    // hover 高亮单元
    if (hover?.cell && hover.cell.insideRoi) {
      const c = hover.cell;
      ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 1.4;
      ctx.strokeRect(c.ix * 12 + 0.7, c.iy * 12 + 0.7, 10.6, 10.6);
    }
  }, [data, result, hover]);

  function toWorld(e: React.PointerEvent<HTMLCanvasElement>): Point {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * WORLD_SIZE.width / r.width, y: (e.clientY - r.top) * WORLD_SIZE.height / r.height };
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const w = toWorld(e);
    const ix = Math.floor(w.x / 12), iy = Math.floor(w.y / 12);
    const cell = result.cells.find(c => c.ix === ix && c.iy === iy) ?? null;
    const rect = canvasRef.current!.getBoundingClientRect();
    setHover({ sx: e.clientX - rect.left, sy: e.clientY - rect.top, cell, world: w });
  }

  return <div className="volume-canvas-wrap">
    <canvas
      ref={canvasRef}
      width={WORLD_SIZE.width}
      height={WORLD_SIZE.height}
      className="volume-canvas"
      aria-label="喷口隆起海图：三类判定区域、两轮交叉测线、岩壁空区与参考岩脊"
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
      onPointerDown={e => onChartClick?.(toWorld(e))}
    />
    {hover && hover.cell?.insideRoi && (
      <div className="cell-tip" style={{ left: Math.min(hover.sx + 14, 300), top: Math.max(hover.sy - 10, 8) }}>
        <strong style={{ color: VERDICT_META[hover.cell.verdict]?.color ?? '#fff' }}>
          {hover.cell.verdict === 'outside' ? '调查区外' : VERDICT_META[hover.cell.verdict]?.label}
          {hover.cell.gap ? ' · 测线空区' : ''}
        </strong>
        <span>允许异常 {hover.cell.lo > -50 ? hover.cell.lo.toFixed(1) : '—'} ~ {hover.cell.hi < 50 ? hover.cell.hi.toFixed(1) : '—'} m</span>
        <span>覆盖：{hover.cell.coveredBy.length ? hover.cell.coveredBy.join(' / ') : '无'}</span>
        <span className="tip-coord">E {Math.round(hover.world.x)} · N {Math.round(560 - hover.world.y)}</span>
      </div>
    )}
  </div>;
}

function pointAt(pts: Point[], along: number): Point {
  let remaining = along;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining <= seg) { const t = seg ? remaining / seg : 0; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
    remaining -= seg;
  }
  return pts[pts.length - 1];
}
