import {
  CELL, CELL_AREA, H_DET, NOISE_E, REF_E, R_INF, ROI, UNCOVERED_CAP,
  ZONES, inRoi, inEllipse,
} from './survey';
import type { LineId, RoundId, SurveyData, SurveyLine } from './survey';
import type { Point } from '../../../shared/geometry';

/* 分析配置：哪些轮次/补测剖面参与、是否已架设参考点、玩家对两类系统差设的界 */
export interface AnalysisConfig {
  roundIds: RoundId[];
  supplement: 'none' | 'P3' | 'P4' | 'BOTH';
  reference: boolean;
  /** 高度计零漂界 δ（m，每轮 |b_r| ≤ δ） */
  drift: number;
  /** 同一潮压对全航次地形弹性位移界 τ（m，|τ| ≤ t，全轮共享） */
  tide: number;
}

export type Verdict = 'confirmed' | 'excluded' | 'ambiguous';
export type ZoneId = keyof typeof ZONES;

export interface CellResult {
  ix: number; iy: number; x: number; y: number;
  insideRoi: boolean;
  verdict: Verdict | 'outside';
  /** 该单元允许的真实高程异常区间（m，未钳制） */
  lo: number; hi: number;
  /** 是否无任何测线覆盖（岩壁空区/幅宽外） */
  gap: boolean;
  coveredBy: LineId[];
  feasible: boolean;
}

export interface ZoneStat {
  id: ZoneId; name: string;
  lowM3: number; highM3: number;
  confirmedArea: number; excludedArea: number; ambiguousArea: number; gapArea: number;
  cellCount: number;
}
export interface VolumeStat {
  lowM3: number; highM3: number;
  confirmedArea: number; excludedArea: number; ambiguousArea: number; gapArea: number;
  confirmedCells: number; excludedCells: number; ambiguousCells: number; gapCells: number;
  feasible: boolean;
  crossingFeasible: boolean;
}
export interface Interpretation {
  id: 'H0_NUISANCE' | 'H1_MOUND' | 'H2_EXTENSION';
  title: string;
  status: 'viable' | 'confirmed' | 'rejected' | 'unresolved';
  badge: string;
  detail: string;
  volumeNote?: string;
}
export interface AnalysisResult {
  config: AnalysisConfig;
  activeIds: LineId[];
  cells: CellResult[];
  volume: VolumeStat;
  zones: Record<ZoneId, ZoneStat>;
  interpretations: Interpretation[];
  /** 交叉单元处最不利取向下的核部下界余量（m） */
  coreMarginM: number | null;
}

export const DEFAULT_CONFIG: AnalysisConfig = {
  roundIds: ['R1', 'R2'],
  supplement: 'none',
  reference: true,
  drift: 2.2,
  tide: 1.3,
};

export function activeLineIds(config: AnalysisConfig): LineId[] {
  const ids: LineId[] = [...config.roundIds];
  if (config.supplement === 'P3' || config.supplement === 'BOTH') ids.push('P3');
  if (config.supplement === 'P4' || config.supplement === 'BOTH') ids.push('P4');
  return ids;
}

/* ---------------- 局部插值 ---------------- */
interface LineFit { y: number; e: number; dmin: number }

function fitCellToLine(line: SurveyLine, c: Point): LineFit | null {
  let sw = 0, sy = 0, dmin = Infinity;
  for (const s of line.samples) {
    const d = Math.hypot(s.x - c.x, s.y - c.y);
    if (d < dmin) dmin = d;
    if (d > R_INF) continue;
    const w = 1 / (d * d + 4); // IDW²，2 m 软化
    sw += w; sy += w * s.z;
  }
  if (sw === 0 || dmin > R_INF) return null;
  const y = sy / sw;
  const e = NOISE_E + 0.02 * dmin; // 噪声带 + 距离/插值误差带
  return { y, e, dmin };
}

/** τ 扫描步数（一维共模参数） */
const TAU_STEPS = 161;

interface CellEnvelope {
  lo: number; hi: number; feasible: boolean;
}

/**
 * 单元稳健允许区间。
 *
 * 观测模型： y_l(c) = M(c) + b_l + τ + e_l，  |b_l| ≤ δ， |τ| ≤ t。
 * 参考点给出该轮共模项 s_l = b_l + τ 的比对带 q_l ± REF_E。
 * 对 τ∈[-t,t] 扫描：给定 τ 时每线 s_l 的可行区间为
 *   [τ-δ, τ+δ] ∩（参考成立时）[q_l-REF_E, q_l+REF_E]。
 * 单元 M 的投影界：
 *   M_lo = min_τ max_l ( y_l - s_l^U(τ) - e_l )
 *   M_hi = max_τ min_l ( y_l - s_l^L(τ) + e_l )
 * 存在 τ 使各线条件区间相交即该单元共同解成立。
 */
function cellEnvelope(fits: { id: LineId; fit: LineFit; refQ: number | null }[], config: AnalysisConfig): CellEnvelope {
  if (fits.length === 0) return { lo: -Infinity, hi: Infinity, feasible: false };
  const t = Math.max(0, config.tide);
  let lo = Infinity, hi = -Infinity, feasible = false;
  const scan = (k: number) => {
    const tau = t === 0 ? 0 : -t + (2 * t * k) / (TAU_STEPS - 1);
    let A = -Infinity, B = Infinity;
    for (const f of fits) {
      let sLo = tau - config.drift;
      let sHi = tau + config.drift;
      if (config.reference && f.refQ !== null) {
        sLo = Math.max(sLo, f.refQ - REF_E);
        sHi = Math.min(sHi, f.refQ + REF_E);
      }
      if (sLo > sHi + 1e-9) return; // 该 τ 与某线设界/参考带不相容
      A = Math.max(A, f.fit.y - sHi - f.fit.e);
      B = Math.min(B, f.fit.y - sLo + f.fit.e);
    }
    if (A <= B + 1e-7) feasible = true;
    if (A < lo) lo = A;
    if (B > hi) hi = B;
  };
  for (let k = 0; k < TAU_STEPS; k++) scan(k);
  if (!Number.isFinite(lo)) return { lo: -Infinity, hi: Infinity, feasible: false };
  return { lo, hi, feasible };
}

function zoneStat(id: ZoneId, cells: CellResult[]): ZoneStat {
  const z = ZONES[id];
  const stat: ZoneStat = { id, name: z.name, lowM3: 0, highM3: 0, confirmedArea: 0, excludedArea: 0, ambiguousArea: 0, gapArea: 0, cellCount: 0 };
  for (const c of cells) {
    if (!c.insideRoi) continue;
    if (!inEllipse({ x: c.x, y: c.y }, z.c, z.rx, z.ry)) continue;
    stat.cellCount++;
    const area = CELL_AREA;
    if (c.verdict === 'confirmed') stat.confirmedArea += area;
    else if (c.verdict === 'excluded') stat.excludedArea += area;
    else if (c.verdict === 'ambiguous') {
      stat.ambiguousArea += area;
      if (c.gap) stat.gapArea += area;
    }
    if (c.gap) {
      stat.lowM3 += 0;
      stat.highM3 += area * UNCOVERED_CAP;
    } else {
      stat.lowM3 += area * Math.max(0, c.lo);
      stat.highM3 += area * Math.max(0, c.hi);
    }
  }
  return stat;
}

export function solveAnalysis(config: AnalysisConfig, data: SurveyData): AnalysisResult {
  const activeIds = activeLineIds(config);
  const lineRefQ = new Map<LineId, number>();
  for (const r of data.refReadings) lineRefQ.set(r.round, r.q);
  lineRefQ.set('P3', data.supplementRef.q);
  lineRefQ.set('P4', data.supplementRef.q);

  const cells: CellResult[] = [];
  let volLow = 0, volHigh = 0;
  let confirmedArea = 0, excludedArea = 0, ambiguousArea = 0, gapArea = 0;
  let confirmedCells = 0, excludedCells = 0, ambiguousCells = 0, gapCells = 0;
  let crossingCell: CellResult | null = null;
  let coreMargin: number | null = null;

  const nx = Math.ceil(960 / CELL), ny = Math.ceil(560 / CELL);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = (ix + 0.5) * CELL;
      const y = (iy + 0.5) * CELL;
      const insideRoi = inRoi({ x, y });
      const fits: { id: LineId; fit: LineFit; refQ: number | null }[] = [];
      const coveredBy: LineId[] = [];
      for (const id of activeIds) {
        const line = data.lines[id];
        const fit = fitCellToLine(line, { x, y });
        if (fit) {
          coveredBy.push(id);
          fits.push({ id, fit, refQ: config.reference ? (lineRefQ.get(id) ?? null) : null });
        }
      }
      const env = cellEnvelope(fits, config);
      const gap = coveredBy.length === 0;

      let verdict: CellResult['verdict'] = 'outside';
      if (insideRoi) {
        if (gap) verdict = 'ambiguous'; // 无覆盖空区：仍存在多种解释
        else if (!env.feasible) verdict = 'ambiguous';
        else if (env.lo >= H_DET) verdict = 'confirmed';
        else if (env.hi < H_DET) verdict = 'excluded';
        else verdict = 'ambiguous';
      }

      const cell: CellResult = {
        ix, iy, x, y, insideRoi, verdict,
        lo: Number.isFinite(env.lo) ? env.lo : -99,
        hi: Number.isFinite(env.hi) ? env.hi : 99,
        gap, coveredBy, feasible: env.feasible,
      };
      cells.push(cell);

      if (insideRoi) {
        if (verdict === 'confirmed') { confirmedArea += CELL_AREA; confirmedCells++; }
        else if (verdict === 'excluded') { excludedArea += CELL_AREA; excludedCells++; }
        else { ambiguousArea += CELL_AREA; ambiguousCells++; if (gap) { gapArea += CELL_AREA; gapCells++; } }
        if (gap) {
          volHigh += CELL_AREA * UNCOVERED_CAP;
        } else if (Number.isFinite(env.lo) && Number.isFinite(env.hi)) {
          volLow += CELL_AREA * Math.max(0, env.lo);
          volHigh += CELL_AREA * Math.max(0, env.hi);
        }
      }
      // 交叉点所在网格单元（R1/R2 共同约束处）
      if (Math.abs(x - 700) < CELL && Math.abs(y - 229) < CELL) crossingCell = cell;
      if (insideRoi && inEllipse({ x, y }, ZONES.core.c, ZONES.core.rx, ZONES.core.ry) && coveredBy.includes('R1') && coveredBy.includes('R2')) {
        if (coreMargin === null || env.lo < coreMargin) coreMargin = env.lo;
      }
    }
  }

  const crossingFeasible = crossingCell ? crossingCell.feasible : true;
  const feasible = crossingFeasible;

  const zones = {
    core: zoneStat('core', cells),
    seGap: zoneStat('seGap', cells),
    north: zoneStat('north', cells),
  } as Record<ZoneId, ZoneStat>;

  const volume: VolumeStat = {
    lowM3: Math.round(volLow), highM3: Math.round(volHigh),
    confirmedArea, excludedArea, ambiguousArea, gapArea,
    confirmedCells, excludedCells, ambiguousCells, gapCells,
    feasible, crossingFeasible,
  };

  const interpretations = buildInterpretations(config, volume, zones);
  return { config, activeIds, cells, volume, zones, interpretations, coreMarginM: coreMargin };
}

function buildInterpretations(config: AnalysisConfig, v: VolumeStat, z: Record<ZoneId, ZoneStat>): Interpretation[] {
  const lowWan = (v.lowM3 / 10000).toFixed(1);
  const highWan = (v.highM3 / 10000).toFixed(1);

  // H0：共模系统差（零漂+潮压）能否解释整片升高 —— 以“是否存在稳健证实单元”为判据
  const h0: Interpretation = v.feasible && v.confirmedArea > 0
    ? {
        id: 'H0_NUISANCE', title: '解释甲 · 零漂＋潮压共模误差',
        status: 'rejected', badge: '已不能成立',
        detail: `当前设界 δ=±${config.drift.toFixed(1)} m、潮压弹性 ±${config.tide.toFixed(1)} m${config.reference ? '，并经西脊参考点比对' : '（尚未架设参考点）'}。交叉核部在最不利共模取向下仍有单元下界 ≥ ${H_DET} m，共模平移无法造出被两轮共同约束的升高。`,
      }
    : !v.feasible
      ? {
          id: 'H0_NUISANCE', title: '解释甲 · 零漂＋潮压共模误差',
          status: 'unresolved', badge: '界内不相容',
          detail: '当前零漂/潮压设界与交叉测线（或参考点读数）没有共同解：请放宽界限或重新架设参考点。',
        }
      : {
          id: 'H0_NUISANCE', title: '解释甲 · 零漂＋潮压共模误差',
          status: 'viable', badge: '仍可成立',
          detail: `尚无任何单元在最坏界内越过 ${H_DET} m 检出阈：同一片升高可以完全由各轮高度计零漂与同一潮压的全航次弹性位移拼成，不需要局部隆起。`,
        };

  const h1: Interpretation = {
    id: 'H1_MOUND', title: '解释乙 · 喷口下局部隆起',
    status: v.feasible ? (v.confirmedArea > 0 ? 'confirmed' : 'viable') : 'unresolved',
    badge: v.feasible ? (v.confirmedArea > 0 ? '观测证实' : '可成立待证') : '待解算',
    detail: `两轮（及已选补测）测线共同允许的隆起体积为 ${lowWan}–${highWan} 万 m³；其中 ${(v.confirmedArea / 10000).toFixed(2)} 万 m² 海域为观测证实隆起，${(v.excludedArea / 10000).toFixed(2)} 万 m² 可排除隆起。`,
    volumeNote: `${lowWan} – ${highWan} 万 m³`,
  };

  // H2：向壁后空区/北翼的隐伏延伸（决定上限一侧的不确定性）
  const seOpen = z.seGap.ambiguousArea + z.seGap.gapArea;
  const noOpen = z.north.ambiguousArea + z.north.gapArea;
  const h2Potential = z.seGap.highM3 + z.north.highM3 - z.seGap.lowM3 - z.north.lowM3;
  const resolvedA = config.supplement === 'P3' || config.supplement === 'BOTH';
  const resolvedB = config.supplement === 'P4' || config.supplement === 'BOTH';
  let h2: Interpretation;
  if (h2Potential < 12000) {
    h2 = {
      id: 'H2_EXTENSION', title: '解释丙 · 隆起向岩壁空区/翼外隐伏延伸',
      status: 'rejected', badge: '上限已闭合',
      detail: `壁后子区与北翼子区的剩余上行空间合计仅 ${(h2Potential / 10000).toFixed(1)} 万 m³，补测覆盖后不再支持大规模隐伏延伸。`,
      volumeNote: '主要影响体积上限',
    };
  } else {
    const parts: string[] = [];
    parts.push(`东南壁后空区 ${(seOpen / 10000).toFixed(2)} 万 m² 仍为多解/空区`);
    parts.push(`东北北翼 ${(noOpen / 10000).toFixed(2)} 万 m² 仍为多解/空区`);
    if (resolvedA) parts.push('P3-A 已穿缺覆盖壁后');
    if (resolvedB) parts.push('P4-B 已覆盖北翼');
    h2 = {
      id: 'H2_EXTENSION', title: '解释丙 · 隆起向岩壁空区/翼外隐伏延伸',
      status: 'viable', badge: '仍可成立',
      detail: `${parts.join('；')}。该解释使体积可以靠近上限，是补测剖面需要压缩的一侧。`,
      volumeNote: '主要影响体积上限',
    };
  }

  return [h0, h1, h2];
}

/* ---------------- 补测剖面缩界对比 ---------------- */
export interface CompareRow {
  supplement: AnalysisConfig['supplement'];
  label: string;
  short: string;
  result: AnalysisResult;
  lowWan: number; highWan: number;
  dLowWan: number; dHighWan: number; // 相对“不补测”基线（同校准条件）
  lowerGainWan: number;  // 下限上抬量（>0 表示下限被收紧）
  upperGainWan: number; // 上限下压量（>0 表示上限被收紧）
  widthWan: number;
  side: 'lower' | 'upper' | 'both' | 'none';
  verdict: string;
}

export function compareSupplements(base: AnalysisConfig, data: SurveyData): CompareRow[] {
  const scenarios: { id: AnalysisConfig['supplement']; label: string; short: string }[] = [
    { id: 'none', label: '仅两轮交叉测线', short: '不补测' },
    { id: 'P3', label: '改用补测剖面 A · 东隙穿缺', short: 'P3-A' },
    { id: 'P4', label: '改用补测剖面 B · 北翼外缘', short: 'P4-B' },
    { id: 'BOTH', label: '两条补测剖面同时采用', short: 'A+B' },
  ];
  const results = scenarios.map(s => ({ s, r: solveAnalysis({ ...base, supplement: s.id }, data) }));
  const baseLow = results[0].r.volume.lowM3;
  const baseHigh = results[0].r.volume.highM3;
  return results.map(({ s, r }) => {
    const dLow = (r.volume.lowM3 - baseLow) / 10000;
    const dHigh = (r.volume.highM3 - baseHigh) / 10000;
    const lowerGain = Math.max(0, dLow);
    const upperGain = Math.max(0, -dHigh);
    let side: CompareRow['side'] = 'none';
    let verdict = '当前两轮共同允许界；交叉点锁定核部，壁后空区与北翼未测区决定两侧余量。';
    if (s.id !== 'none') {
      const totalGain = lowerGain + upperGain;
      if (totalGain < 0.05) {
        side = 'none';
        verdict = '该剖面在当前设界下没有带来可分辨的界限收缩。';
      } else {
        // 以两侧各自的收缩量比较“究竟缩小了哪一侧”
        if (lowerGain >= upperGain && lowerGain >= 0.05) side = 'lower';
        else if (upperGain > lowerGain && upperGain >= 0.05) side = 'upper';
        else side = 'none';
        const bothMeaningful = Math.min(lowerGain, upperGain) >= 1.0;
        const bits: string[] = [];
        if (lowerGain > 0.05) bits.push(`下限上抬 ${lowerGain.toFixed(1)} 万 m³（新证实隆起）`);
        if (upperGain > 0.05) bits.push(`上限回落 ${upperGain.toFixed(1)} 万 m³（排除隐伏体积）`);
        verdict = bits.join('；') + '。';
        if (side === 'lower') verdict += ' 收缩主要发生在下界：补测把原先只能存疑的升高变成了观测证实的体积。';
        if (side === 'upper') verdict += ' 收缩主要发生在上界：补测未见足够隆起，压缩了隐伏延伸的最大可能体积。';
        if (bothMeaningful) verdict += ' 两侧都有可辨识的收紧。';
      }
    }
    return {
      supplement: s.id, label: s.label, short: s.short, result: r,
      lowWan: r.volume.lowM3 / 10000, highWan: r.volume.highM3 / 10000,
      dLowWan: dLow, dHighWan: dHigh, lowerGainWan: lowerGain, upperGainWan: upperGain,
      widthWan: (r.volume.highM3 - r.volume.lowM3) / 10000,
      side, verdict,
    };
  });
}
