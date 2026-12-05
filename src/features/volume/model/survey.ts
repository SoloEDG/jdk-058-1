import type { Point } from '../../../shared/geometry';

/* =========================================================================
 * 潮痕 · 喷口隆起体积测算 —— 调查数据集
 *
 * 坐标与既有海图一致：世界 960×560 像素，海图比例尺 100 px = 100 m，
 * 即 1 px = 1 m；y 轴向南，北纬 = 560 - y。
 *
 * 数据是两轮重复下潜的高度计原始测线（含被岩壁遮挡的缺段）、
 * 远处不动岩脊上的参考点比对读数，以及两条备选补测剖面。
 * 真实隆起场只用于合成原始读数；解算器只读取样本与设界，不读取真值。
 * ========================================================================= */

export const WORLD_SIZE = { width: 960, height: 560 } as const;
export const METERS_PER_PIXEL = 1;
export const CELL = 12;                 // 解算网格边长 m
export const R_INF = 36;               // 测线高度计幅宽/插值影响半径 m
export const NOISE_E = 0.42;           // 读数噪声界（m，半宽）
export const REF_E = 0.45;             // 参考点比对不确定带（m，半宽）
export const H_DET = 1.6;              // 隆起检出阈（m）：低于此不计为可证实隆起
export const UNCOVERED_CAP = 8;        // 无覆盖单元的保守最大可能起伏（m）

export const VENT: Point = { x: 700, y: 229 };
/** 两条主测线的交叉点，位于喷口正下方的隆起核 */
export const CROSSING: Point = { x: 700, y: 229 };
/** 远处不动岩脊（西侧大岩墙）上的参考测点 */
export const REF_SITE: Point = { x: 414, y: 172 };
export const REF_RIDGE = { x: 430, y: 266, rx: 94, ry: 115, name: '西脊岩墙（不动岩脊）' };

/** 调查区（体积积分椭圆），覆盖喷口、壁后缺口与南北翼 */
export const ROI = { cx: 700, cy: 229, rx: 178, ry: 152 };

/** 岩墙（与基础浮雕中的两处岩体对齐，并叠加专属标注） */
export interface Wall { id: string; name: string; x: number; y: number; rx: number; ry: number; role: 'reference-ridge' | 'blocking-wall' }
export const WALLS: Wall[] = [
  { id: 'W-RIDGE', name: '远处岩脊 · 参考点', x: 430, y: 266, rx: 94, ry: 115, role: 'reference-ridge' },
  { id: 'W-GAP', name: '东南岩壁 · 遮挡测线', x: 790, y: 430, rx: 95, ry: 53, role: 'blocking-wall' },
];

export type RoundId = 'R1' | 'R2';
export type LineId = 'R1' | 'R2' | 'P3' | 'P4';
export type SupplementId = 'none' | 'P3' | 'P4' | 'BOTH';

export interface SurveySample {
  x: number; y: number;
  /** 沿测线累计距离（m） */
  along: number;
  /** 高度计相对区域基准面的高程异常读数（m，正=海底升高），含零漂/潮压共模项与噪声 */
  z: number;
}
export interface GapRange { from: number; to: number; reason: string }
export interface SurveyLine {
  id: LineId;
  round: RoundId | null;
  kind: 'round' | 'supplement';
  name: string;
  short: string;
  color: string;
  /** 设计航迹（完整折线，含缺段） */
  track: Point[];
  /** 实际取得的原始样本（缺段内不生成） */
  samples: SurveySample[];
  gaps: GapRange[];
  /** 该线与其他线的交叉点（沿程位置与坐标） */
  crossings: { with: LineId; at: Point; along: number }[];
  note: string;
}
export interface RefReading { round: RoundId; at: Point; q: number; time: string; driftHint: string }
/** 补测航次（P3/P4 候选剖面所属轮次）在同一参考岩脊的比对读数 */
export interface SupplementRef { at: Point; q: number; time: string; driftHint: string }

/* ---------------- 确定性随机 ---------------- */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- 真实隆起场（仅用于合成观测） ---------------- */
function gauss(p: Point, c: Point, sx: number, sy: number): number {
  return Math.exp(-(((p.x - c.x) / sx) ** 2 + ((p.y - c.y) / sy) ** 2));
}
/** 喷口下真实隆起：主核 + 伸入岩壁阴影缺口的东南延伸体 + 西北小肩 */
export function trueMound(p: Point): number {
  const core = 5.4 * gauss(p, CROSSING, 72, 56);
  const seExtension = 6.0 * gauss(p, { x: 806, y: 348 }, 50, 38);
  const nwShoulder = 1.5 * gauss(p, { x: 628, y: 176 }, 34, 28);
  const micro = 0.32 * Math.sin(p.x * 0.052) * Math.cos(p.y * 0.047);
  return Math.max(0, core + seExtension + nwShoulder + micro);
}

/** 合成观测所用的真实系统差（解算器不可见） */
const TRUE_NUISANCE: Record<RoundId, { b: number }> & { tau: number } = {
  R1: { b: 1.2 },   // 第一轮高度计零漂（高程异常空间，m）
  R2: { b: -0.7 },  // 第二轮零漂
  tau: 0.8,         // 同一潮压对全航次地形的弹性共模位移（m）
};

/* ---------------- 几何工具 ---------------- */
function polylineLength(pts: Point[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
}
function pointAtAlong(pts: Point[], along: number): Point {
  let remaining = along;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining <= seg) {
      const t = seg === 0 ? 0 : remaining / seg;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= seg;
  }
  return { ...pts[pts.length - 1] };
}
function alongOfPoint(pts: Point[], p: Point): number {
  let along = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    const proj = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (seg * seg);
    if (proj >= 0 && proj <= 1) return along + proj * seg;
    along += seg;
  }
  return along;
}
/** 两线段交点（用于交叉标注） */
function segmentIntersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const qp = { x: c.x - a.x, y: c.y - a.y };
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/* ---------------- 测线定义 ---------------- */
const SAMPLE_STEP = 6;

function buildLine(
  id: LineId,
  round: RoundId | null,
  name: string,
  short: string,
  color: string,
  track: Point[],
  gaps: GapRange[],
  nuisance: number | null,
  seed: number,
  note: string,
): SurveyLine {
  const rng = mulberry32(seed);
  const total = polylineLength(track);
  const samples: SurveySample[] = [];
  const inGap = (a: number) => gaps.some(g => a >= g.from - 1e-6 && a <= g.to + 1e-6);
  for (let a = 0; a <= total + 1e-6; a += SAMPLE_STEP) {
    const along = Math.min(a, total);
    if (inGap(along)) continue;
    const p = pointAtAlong(track, along);
    const noise = (rng() * 2 - 1) * 0.22;
    const z = trueMound(p) + (nuisance ?? 0) + noise;
    samples.push({ x: p.x, y: p.y, along: Math.round(along * 10) / 10, z: Math.round(z * 100) / 100 });
  }
  // 保证末端样本
  if (!inGap(total)) {
    const p = track[track.length - 1];
    const last = samples[samples.length - 1];
    if (!last || Math.abs(last.along - total) > 1) {
      samples.push({ x: p.x, y: p.y, along: Math.round(total * 10) / 10, z: Math.round((trueMound(p) + (nuisance ?? 0) + (rng() * 2 - 1) * 0.22) * 100) / 100 });
    }
  }
  return { id, round, kind: round ? 'round' : 'supplement', name, short, color, track, samples, gaps, crossings: [], note };
}

/** R2 穿过东南岩壁椭圆的弦段（几何解算），即被遮挡空区 */
function rockChordGap(): GapRange {
  const line = [{ x: 644.5, y: 118 }, { x: 846, y: 522 }]; // y = 2x - 1171
  const wall = WALLS[1];
  // 以墙心为原点代入椭圆求弦根
  const m = 2; // dy/dx
  const b = -1171;
  // y = m x + b；令 u = x - wall.x，y - wall.y = m u + (m*wall.x + b - wall.y)
  const c0 = m * wall.x + b - wall.y;
  const A = 1 / (wall.rx ** 2) + (m * m) / (wall.ry ** 2);
  const B = (2 * m * c0) / (wall.ry ** 2);
  const C = (c0 * c0) / (wall.ry ** 2) - 1;
  const disc = B * B - 4 * A * C;
  const roots = [(-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A)].sort((a, b) => a - b);
  const pEnter = { x: wall.x + roots[0], y: m * (wall.x + roots[0]) + b };
  const pExit = { x: wall.x + roots[1], y: m * (wall.x + roots[1]) + b };
  const aEnter = alongOfPoint(line, pEnter);
  const aExit = alongOfPoint(line, pExit);
  return { from: Math.round(aEnter), to: Math.round(aExit), reason: '东南岩壁实体遮挡，高度计无回波，航迹在岩墙内断档约 ' + Math.round(aExit - aEnter) + ' m' };
}

export function buildSurveyData() {
  const r2Gap = rockChordGap();

  const L1 = buildLine(
    'R1', 'R1', '第一航次 · L1 北西—南东测线', 'L1 / 第1轮', '#67e8f9',
    [{ x: 498, y: 105 }, CROSSING, { x: 882, y: 341 }],
    [], TRUE_NUISANCE.R1.b + TRUE_NUISANCE.tau, 101,
    '全程通视，在喷口核与 L2 正交交叉；远端不经过岩壁。',
  );
  const L2 = buildLine(
    'R2', 'R2', '第二航次 · L2 北南测线（穿东南岩壁断档）', 'L2 / 第2轮', '#fbbf24',
    [{ x: 644.5, y: 118 }, CROSSING, { x: 846, y: 522 }],
    [r2Gap], TRUE_NUISANCE.R2.b + TRUE_NUISANCE.tau, 202,
    '与 L1 在喷口交叉；南段进入东南岩壁后失去回波，岩墙另一侧仅有短尾段。',
  );
  const SUP_NUISANCE = 0.35 + TRUE_NUISANCE.tau; // 补测轮次零漂 + 共同潮压
  const P3 = buildLine(
    'P3', null, '补测剖面 A · P3 东隙穿缺线', 'P3-A 东隙', '#5eead4',
    [{ x: 742, y: 364 }, { x: 858, y: 335 }],
    [], SUP_NUISANCE, 303,
    '短剖面沿岩壁北侧绕行，正中横穿 L1/L2 之间楔形空区里的东南延伸体。',
  );
  const P4 = buildLine(
    'P4', null, '补测剖面 B · P4 北翼外缘线', 'P4-B 北翼', '#c4b5fd',
    [{ x: 692, y: 122 }, { x: 872, y: 210 }],
    [], SUP_NUISANCE, 404,
    '铺设在两条主测线之间未覆盖的东北外缘，检验隆起是否向北翼隐伏延伸。',
  );

  // 交叉关系：两两线段求交，去重后同时挂到两条线上
  const all = [L1, L2, P3, P4];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i], B = all[j];
      const hits: Point[] = [];
      for (let a = 0; a < A.track.length - 1; a++) {
        for (let b = 0; b < B.track.length - 1; b++) {
          const hit = segmentIntersection(A.track[a], A.track[a + 1], B.track[b], B.track[b + 1]);
          if (hit && !hits.some(h => Math.hypot(h.x - hit.x, h.y - hit.y) < 4)) hits.push(hit);
        }
      }
      for (const hit of hits) {
        A.crossings.push({ with: B.id, at: hit, along: Math.round(alongOfPoint(A.track, hit) * 10) / 10 });
        B.crossings.push({ with: A.id, at: hit, along: Math.round(alongOfPoint(B.track, hit) * 10) / 10 });
      }
    }
  }

  // 参考岩脊比对读数（两轮都在不动岩脊站点取过高度计读数）
  const refRng = mulberry32(777);
  const refReadings: RefReading[] = (['R1', 'R2'] as RoundId[]).map(round => {
    const q = TRUE_NUISANCE[round].b + TRUE_NUISANCE.tau + (refRng() * 2 - 1) * 0.18;
    return {
      round,
      at: { ...REF_SITE },
      q: Math.round(q * 100) / 100,
      time: round === 'R1' ? 'D1 06:40' : 'D2 07:12',
      driftHint: round === 'R1' ? '首航高度计零漂标称 ≤ ±2.5 m' : '复航零漂复测标称 ≤ ±2.5 m',
    };
  });
  // 补测航次 R3 的参考比对（P3/P4 两条候选剖面同属该补测窗口，共享同一潮压与零漂状态）
  const qSup = 0.35 + TRUE_NUISANCE.tau + (refRng() * 2 - 1) * 0.16;
  const supplementRef: SupplementRef = {
    at: { ...REF_SITE },
    q: Math.round(qSup * 100) / 100,
    time: 'D3 05:50',
    driftHint: '补测高度计零漂标称 ≤ ±2.0 m',
  };

  return { lines: { R1: L1, R2: L2, P3, P4 } as Record<LineId, SurveyLine>, refReadings, supplementRef, r2Gap };
}

export type SurveyData = ReturnType<typeof buildSurveyData>;

/** 重点解释子区（用于假设状态与补测效果归因） */
export const ZONES = {
  core: { id: 'core', name: '喷口核（交叉区）', c: CROSSING, rx: 70, ry: 56 },
  seGap: { id: 'seGap', name: '东南壁后空区', c: { x: 806, y: 348 }, rx: 60, ry: 46 },
  north: { id: 'north', name: '东北北翼未测区', c: { x: 792, y: 169 }, rx: 72, ry: 48 },
} as const;

export function inEllipse(p: Point, c: Point, rx: number, ry: number): boolean {
  return ((p.x - c.x) / rx) ** 2 + ((p.y - c.y) / ry) ** 2 <= 1;
}
export function inRoi(p: Point): boolean {
  return inEllipse(p, { x: ROI.cx, y: ROI.cy }, ROI.rx, ROI.ry);
}

/** 体积换算：网格单元面积 m² */
export const CELL_AREA = CELL * CELL;
export function wanM3(m3: number): number { return m3 / 10000; }
export function fmtWan(m3: number): string {
  return (m3 / 10000).toFixed(1);
}
