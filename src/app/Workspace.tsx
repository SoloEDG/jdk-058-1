import { useState } from 'react';
import { VolumeWorkbench } from '../features/volume';
import { DiveGame } from './DiveGame';

export function Workspace() {
  const [mode, setMode] = useState<'volume' | 'dive'>('volume');
  return mode === 'volume'
    ? <VolumeWorkbench onSwitchDive={() => setMode('dive')} />
    : <DiveGame onSwitchVolume={() => setMode('volume')} />;
}
