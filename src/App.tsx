import { useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { Pause, Play, RotateCcw, Map as MapIcon, Volume2, VolumeX, Moon, Sun } from 'lucide-react'
import { useGame } from './game/store'
import { TRACKS } from './game/config'

type Api = typeof import('./game/engine')['api']
const NOTES = ['Sandstone ramps and canyon jumps', 'Reflective floodwater and cliff gaps', 'Fast asphalt, rough edges and jumps', 'Badlands launches and rocky drops']

let booted = false

export default function App() {
  const [api, setApi] = useState<Api>()
  const [loadError, setLoadError] = useState('')
  const { screen, msg, muted, nightMode, hud, result, track, callout, gap, banner, flash, bootProgress, bootStage } = useGame()
  useEffect(() => {
    if (booted) return
    booted = true
    const cancelled = false
    ;(async () => {
      try {
        if (!document.createElement('canvas').getContext('webgl2') || !window.AudioContext) throw new Error('WebGL2 or Web Audio is unavailable')
        const m = await import('./game/engine')
        await m.boot((bootProgress: number, bootStage: string) => useGame.setState({ bootProgress, bootStage }))
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        await new Promise(f => setTimeout(f, calm ? 0 : 1100))
        if (cancelled) return
        setApi(() => m.api); m.api.menu()
      } catch (error) {
        console.error(error)
        setLoadError(`Boot failed during ${error instanceof Error ? error.message : useGame.getState().bootStage}`)
      }
    })()
  }, [])
  const racing = screen !== 'menu' && screen !== 'loading'
  const nitroPct = Math.round(hud.nitro * 100)
  const nitroStatus = hud.boosting ? 'NITRO BURNING' : hud.drifting ? 'DRIFT CHARGING' : 'NITRO RESERVE'
  const press = (fn?: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); fn?.() }

  return (
    <MotionConfig reducedMotion="user">
      <div className={racing ? 'hud' : 'hud hidden'}>
        <div className="top"><b>Lap {hud.lap}/3</b><span>{hud.time}</span>
          <span className="mode-indicator">{nightMode ? 'MOONLIT RUN' : 'DAY RUN'}</span>
          <AnimatePresence>{hud.airborne && <motion.em initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}>AIRBORNE</motion.em>}</AnimatePresence>
          <AnimatePresence>{hud.checkpoint && <motion.em initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ opacity: 0 }}>Checkpoint</motion.em>}</AnimatePresence>
        </div>
        <motion.div key={hud.pos} className="pos" initial={{ scale: 1.4 }} animate={{ scale: 1 }}>{hud.pos}</motion.div>
        <div className={`speed${hud.boosting ? ' boosting' : ''}`}><strong>{hud.mph}</strong><span>MPH, gear {hud.gear}</span>
          <div className="ram">
            {(['Q', 'E'] as const).map(key => {
              const ready = (hud.ram ?? 1) >= 1, locked = key === 'Q' ? hud.ramL : hud.ramR
              return <div key={key} className={`ram-key${ready ? ' ready' : ''}${locked ? ' locked' : ''}`}>
                <i style={{ transform: `scaleY(${hud.ram ?? 1})` }} /><kbd>{key}</kbd><small>{locked ? 'HIT!' : key === 'Q' ? '◀ RAM' : 'RAM ▶'}</small>
              </div>
            })}
          </div>
          <div className="nitro-label"><span>{nitroStatus}</span><b>{nitroPct}%</b></div>
          <div className={`nitro${hud.drifting ? ' charging' : ''}${hud.boosting ? ' burning' : ''}`} role="progressbar" aria-label="Nitro reserve" aria-valuemin={0} aria-valuemax={100} aria-valuenow={nitroPct} aria-valuetext={`${nitroPct}%${hud.drifting ? ', charging from drift' : hud.boosting ? ', boosting' : ''}`}>
            <i style={{ transform: `scaleX(${hud.nitro})` }} />
          </div>
        </div>
        <canvas id="map" width={150} height={150} />
      </div>

      <div className="tools">
        {racing && screen !== 'done' && <button aria-label="Pause" onClick={press(api?.pause)}><Pause size={18} /></button>}
        <button aria-label={muted ? 'Unmute' : 'Mute'} onClick={press(api?.toggleMute)}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      </div>

      <AnimatePresence>
        {screen === 'race' && callout && <motion.div key={callout} className="callout" initial={{ x: -60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ opacity: 0 }}>{callout}</motion.div>}
        {screen === 'race' && banner && <motion.div key={banner} className="banner" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>{banner}</motion.div>}
        {screen === 'race' && flash > 0 && <div key={'f' + flash} className="red-flash" />}
        {screen === 'race' && gap && <div className="gap">{gap}</div>}
        {screen === 'count' || (screen === 'race' && msg) ? (
          <motion.div key={msg} className="count" initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }}>{msg}</motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence mode="wait" initial={false}>
        {screen === 'loading' && (
          <motion.main key="loading" className="preloader" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.035, filter: 'blur(8px)' }} transition={{ duration: .45, ease: 'easeIn' }} aria-busy="true">
            <div className="preloader-art" aria-hidden="true">
              <div className="preloader-sun" />
              <div className="preloader-ridge ridge-back" />
              <div className="preloader-ridge ridge-front" />
              <div className="preloader-horizon" />
              <div className="preloader-road" />
              <div className="preloader-dust" />
              <svg className="hero-svg" viewBox="0 0 440 250">
                <defs>
                  <linearGradient id="paint" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4fd0c6" /><stop offset=".45" stopColor="#1c807a" /><stop offset="1" stopColor="#0a2e2d" /></linearGradient>
                  <linearGradient id="steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4efe6" /><stop offset=".5" stopColor="#8c857c" /><stop offset="1" stopColor="#3b3630" /></linearGradient>
                  <radialGradient id="glow"><stop offset="0" stopColor="#fff6cf" /><stop offset=".35" stopColor="#ffd56a" stopOpacity=".8" /><stop offset="1" stopColor="#ff9a2a" stopOpacity="0" /></radialGradient>
                </defs>
                <ellipse cx="220" cy="226" rx="200" ry="14" fill="#000" opacity=".55" />
                <g className="wheel">{[36, 334].map(x => <g key={x}><rect x={x} y="136" width="70" height="88" rx="20" fill="#14100e" /><rect x={x + 9} y="142" width="52" height="76" rx="12" fill="none" stroke="#3a332e" strokeWidth="14" strokeDasharray="5 6" /></g>)}</g>
                <path d="M128 112 152 62Q156 54 168 54H272Q284 54 288 62L312 112Z" fill="url(#paint)" />
                <path d="M146 108 164 68H276L294 108Z" fill="#0c171c" /><path d="M168 72H214L190 104H154Z" fill="#fff" opacity=".12" />
                <path d="M58 190Q52 142 88 126L132 108H308L352 126Q388 142 382 190Q380 202 366 202H74Q60 202 58 190Z" fill="url(#paint)" />
                <path d="M92 127Q220 112 348 127" fill="none" stroke="#9ff0e6" strokeWidth="2" opacity=".6" />
                <path d="M186 122 192 76Q193 68 202 68H238Q247 68 248 76L254 122Z" fill="url(#steel)" /><path d="M198 80H242M197 90H243" stroke="#1b1612" strokeWidth="6" />
                <rect x="132" y="140" width="176" height="42" rx="7" fill="#120c09" />
                {[150, 170, 190, 210, 230, 250, 270, 290].map(x => <rect key={x} x={x - 3} y="144" width="6" height="34" rx="2" fill="url(#steel)" />)}
                {[100, 340].map(x => <g key={x}><circle className="lamp" cx={x} cy="158" r="42" fill="url(#glow)" /><circle cx={x} cy="158" r="19" fill="url(#steel)" /><circle cx={x} cy="158" r="12" fill="#fff4c4" /></g>)}
                <path d="M62 196H378" stroke="#6e3a20" strokeWidth="15" strokeLinecap="round" />
                <path d="M118 174V212Q118 218 126 218H314Q322 218 322 212V174" fill="none" stroke="url(#steel)" strokeWidth="8" />
                {[86, 154, 220, 286, 354].map(x => <path key={x} d={`M${x - 9} 198 ${x} 222 ${x + 9} 198Z`} fill="url(#steel)" />)}
              </svg>
            </div>
            <section className="preloader-copy">
              <span className="preloader-kicker"><i /> WASTELAND MOTORSPORT / LAST LIGHT</span>
              <h1 className="preloader-title" data-title="MADMAX" aria-label="MADMAX Wasteland Rally">MADMAX<small>Wasteland Rally</small></h1>
              <p className="preloader-tagline">NO ROAD. NO RULES. NO TURNING BACK.</p>
              {loadError ? (
                <>
                  <p className="preloader-error">{loadError}</p>
                  <button onClick={() => window.location.reload()}>Retry startup</button>
                </>
              ) : (
                <>
                  <p className="preloader-status"><span>{bootStage}</span><b>{bootProgress}%</b></p>
                  <div className={bootProgress === 100 ? 'boot-bar hot' : 'boot-bar'} role="progressbar" aria-label="Boot progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bootProgress}><i style={{ width: `${bootProgress}%` }} /></div>
                  <p>TIP: Q/E side-ram · Space + steer charges nitro</p>
                </>
              )}
            </section>
          </motion.main>
        )}

        {screen === 'menu' && (
          <motion.main key="menu" className="menu" initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }} transition={{ duration: .3 }}>
            <h1>MADMAX<small>Wasteland Rally</small></h1>
            <div className="tracks">
              {TRACKS.map((t, i) => (
                <motion.button key={t.name} whileHover={{ y: -6 }} whileTap={{ scale: 0.96 }} onClick={press(() => api?.start(i))}
                  style={{ borderTopColor: '#' + t.sand.toString(16).padStart(6, '0') }}>
                  <b>{t.name}</b><span>{NOTES[i]}</span>
                </motion.button>
              ))}
            </div>
            <div className="menu-footer">
              <button className={`night-toggle${nightMode ? ' active' : ''}`} role="switch" aria-checked={nightMode}
                onClick={press(api?.toggleNight)}><span className="switch-track"><i /></span>
                {nightMode ? <Moon size={16} /> : <Sun size={16} />} Night Mode <kbd>N</kbd>
              </button>
              <p>WASD or arrows to drive · Space to drift · Q/E ram · Shift for nitro · R reset · C camera · P pause · N night</p>
            </div>
          </motion.main>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(screen === 'pause' || screen === 'done') && (
          <motion.div className="panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.section initial={{ scale: 0.85 }} animate={{ scale: 1 }}>
              <h2>{screen === 'pause' ? 'Paused' : `${result.place} place`}</h2>
              {screen === 'done' && <p>{TRACKS[track].name}: total {result.total}, best lap {result.best}</p>}
              {screen === 'pause' && <button onClick={press(api?.pause)}><Play size={18} /> Resume</button>}
              <button onClick={press(api?.restart)}><RotateCcw size={18} /> Restart</button>
              <button onClick={press(api?.menu)}><MapIcon size={18} /> Select track</button>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
