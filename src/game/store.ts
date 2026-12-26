import { create } from 'zustand'
export type Screen = 'loading' | 'menu' | 'count' | 'race' | 'pause' | 'done'
export interface Hud { pos: string; mph: number; gear: number; nitro: number; ram?: number; ramL?: boolean; ramR?: boolean; lap: number; time: string; checkpoint: boolean; drifting: boolean; boosting: boolean; airborne: boolean }
interface State { screen: Screen; msg: string; callout: string; gap: string; banner: string; flash: number; bootProgress: number; bootStage: string; track: number; muted: boolean; nightMode: boolean; hud: Hud; result: { place: string; total: string; best: string } }
export const useGame = create<State>(() => ({ screen: 'loading', msg: '', callout: '', gap: '', banner: '', flash: 0, bootProgress: 0, bootStage: 'Checking WebGL & Audio', track: 0, muted: false, nightMode: false,
  hud: { pos: '1st', mph: 0, gear: 1, nitro: 0, lap: 1, time: '0:00.00', checkpoint: false, drifting: false, boosting: false, airborne: false }, result: { place: '', total: '', best: '' } }))
