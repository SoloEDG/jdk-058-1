import {
  buildSurveyData, fmtWan, H_DET, NOISE_E, REF_E, UNCOVERED_CAP,
  REF_SITE, REF_RIDGE, VENT, CROSSING, ROI, WALLS, ZONES,
  type SurveyData,
} from './survey';
import { solveAnalysis, compareSupplements, DEFAULT_CONFIG, type AnalysisConfig, type AnalysisResult, type CompareRow } from './solver';

export interface RecordSummary {
  lowWan: number; highWan: number; feasible: boolean;
  confirmedCells: number; excludedCells: number; ambiguousCells: number; gapCells: number;
  confirmedAreaWanM2: number;
}
export interface VolumeRecord {
  id: string;
  code: string;
  title: string;
  stage: string;
  at: string;
  config: AnalysisConfig;
  note: string;
  summary: RecordSummary;
  manual?: boolean;
}

export function summarize(result: AnalysisResult): RecordSummary {
  const v = result.volume;
  return {
    lowWan: Math.round((v.lowM3 / 10000) * 10) / 10,
    highWan: Math.round((v.highM3 / 10000) * 10) / 10,
    feasible: v.feasible,
    confirmedCells: v.confirmedCells,
    excludedCells: v.excludedCells,
    ambiguousCells: v.ambiguousCells,
    gapCells: v.gapCells,
    confirmedAreaWanM2: Math.round((v.confirmedArea / 10000) * 100) / 100,
  };
}

export function makeRecord(
  id: string, code: string, title: string, stage: string, at: string,
  config: AnalysisConfig, data: SurveyData, note: string, manual = false,
): VolumeRecord {
  const result = solveAnalysis(config, data);
  return { id, code, title, stage, at, config: { ...config }, note, summary: summarize(result), manual };
}

export function createSeedRecords(data: SurveyData): VolumeRecord[] {
  return [
    makeRecord('vr01', 'V-01', '第 1 轮 L1 单轮体积记录', '第一轮下潜', 'D1 08:10',
      { roundIds: ['R1'], supplement: 'none', reference: false, drift: 4.0, tide: 2.5 }, data,
      'L1 北西—南东测线单轮成图；按仪器保守界设 δ±4.0 m、潮压±2.5 m，零漂与潮压共模项无法分离，体积下界只能取 0。'),
    makeRecord('vr02', 'V-02', '第 2 轮 L2 单轮体积记录', '第二轮下潜', 'D2 09:05',
      { roundIds: ['R2'], supplement: 'none', reference: false, drift: 4.0, tide: 2.5 }, data,
      'L2 北南测线在喷口成峰，但南段被东南岩壁遮挡断档约 114 m；单轮宽界下壁后空区无约束。'),
    makeRecord('vr03', 'V-03', '两轮交叉 · 共同允许界', '交叉比对', 'D2 11:30',
      { roundIds: ['R1', 'R2'], supplement: 'none', reference: false, drift: 3.8, tide: 2.2 }, data,
      '两条测线在喷口交叉首次共同约束核部；但尚未架设参考点，保守设界内同一片升高仍可完全来自零漂与潮压，解释甲仍成立。'),
    makeRecord('vr04', 'V-04', '西脊参考点校准 · 当前体积界', '参考点解算', 'D3 06:20',
      { ...DEFAULT_CONFIG }, data,
      '在不动的远处西脊岩脊架设参考点，逐轮取得比对读数，给零漂 δ±2.2 m 与同潮压弹性位移 τ±1.3 m 设界后得到的共同允许体积。'),
  ];
}

/* ============================ 下载档案 ============================ */

export interface ArchiveInput {
  data: SurveyData;
  config: AnalysisConfig;
  result: AnalysisResult;
  records: VolumeRecord[];
  compare: CompareRow[];
}

export function buildArchive(input: ArchiveInput) {
  const { data, config, result, records, compare } = input;
  const viable = result.interpretations.filter(i => i.status === 'viable' || i.status === 'confirmed');
  return {
    schema: 'tide-mark-mound-volume-archive/v1',
    app: '潮痕 · 海底热泉探测游戏 — 喷口隆起体积测算台',
    exportedAt: new Date().toISOString(),
    task: '用重复下潜的高度测线估计喷口下隆起体积；海图三类判定与不同轮次共同允许的体积上下界。',
    coordinates: {
      world: { width: 960, height: 560 },
      metersPerPixel: 1,
      axis: '像素坐标 x 向东、y 向南；北纬 N = 560 - y；海图比例尺 100 px = 100 m。',
    },
    referencePoint: {
      siteName: REF_RIDGE.name,
      candidateSite: REF_SITE,
      ridge: REF_RIDGE,
      established: config.reference,
      point: config.reference ? { ...REF_SITE } : null,
      roundReadings: data.refReadings,
      supplementReference: data.supplementRef,
      note: '参考点位于远处不动岩脊；岩脊真实隆起恒为 0，其各轮高度计读数用于约束零漂 b_r 与全航次共潮压弹性位移 τ 的和。',
    },
    uncertaintyBounds: {
      altimeterZeroDriftBoundM: config.drift,
      tideElasticDisplacementBoundM: config.tide,
      noiseBandHalfWidthM: NOISE_E,
      referenceBandHalfWidthM: REF_E,
      detectionThresholdM: H_DET,
      uncoveredCellCapM: UNCOVERED_CAP,
      model: 'y_l(c)=M(c)+b_l+τ+e；|b_l|≤δ，|τ|≤t；参考比对给出 b_l+τ 的带。对 τ 扫描求每单元 M 的投影上下界，再按 12 m 网格面积积分。',
    },
    geography: { vent: VENT, crossing: CROSSING, roi: ROI, walls: WALLS, zones: ZONES },
    surveyLines: Object.values(data.lines).map(l => ({
      id: l.id, name: l.name, kind: l.kind, round: l.round, color: l.color,
      track: l.track, gaps: l.gaps, crossings: l.crossings, note: l.note,
      rawSamples: l.samples,
    })),
    records: records.map(r => ({
      id: r.id, code: r.code, title: r.title, stage: r.stage, at: r.at,
      config: r.config, note: r.note, summary: r.summary,
    })),
    currentAnalysis: {
      config,
      activeLineIds: result.activeIds,
      volumeBoundsM3: { low: result.volume.lowM3, high: result.volume.highM3 },
      volumeBoundsWanM3: { low: fmtWan(result.volume.lowM3), high: fmtWan(result.volume.highM3) },
      classAreasM2: {
        confirmed: result.volume.confirmedArea,
        excluded: result.volume.excludedArea,
        ambiguous: result.volume.ambiguousArea,
        gap: result.volume.gapArea,
      },
      feasible: result.volume.feasible,
      interpretations: result.interpretations,
      viableInterpretationIds: viable.map(i => i.id),
      viableInterpretations: viable,
    },
    supplementComparison: compare.map(r => ({
      supplement: r.supplement, label: r.label,
      volumeBoundsWanM3: { low: Number(r.lowWan.toFixed(2)), high: Number(r.highWan.toFixed(2)) },
      deltaLowWan: Number(r.dLowWan.toFixed(2)),
      deltaHighWan: Number(r.dHighWan.toFixed(2)),
      lowerGainWan: Number(r.lowerGainWan.toFixed(2)),
      upperGainWan: Number(r.upperGainWan.toFixed(2)),
      narrowedSide: r.side,
      verdict: r.verdict,
    })),
    gridClassification: result.cells.filter(c => c.insideRoi).map(c => ({
      x: c.x, y: c.y, verdict: c.verdict, gap: c.gap,
      allowedLowM: Number(c.lo.toFixed(2)), allowedHighM: Number(c.hi.toFixed(2)),
      coveredBy: c.coveredBy, feasible: c.feasible,
    })),
  };
}

export function downloadArchive(archive: unknown) {
  const stamp = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const name = `tide-mark-mound-volume-${stamp.getFullYear()}${p(stamp.getMonth() + 1)}${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}.json`;
  const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}

export { compareSupplements };
