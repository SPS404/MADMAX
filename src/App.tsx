import { useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { Pause, Play, RotateCcw, Map as MapIcon, Volume2, VolumeX, Moon, Sun } from 'lucide-react'
import { useGame } from './game/store'
import { TRACKS } from './game/config'

type Api = typeof import('./game/engine')['api']
const NOTES = ['Sandstone ramps and canyon jumps', 'Reflective floodwater and cliff gaps', 'Fast asphalt, rough edges and jumps', 'Badlands launches and rocky drops']

export default function App() {
  const [api, setApi] = useState<Api>()
  const [loadError, setLoadError] = useState('')
  const { screen, msg, muted, nightMode, hud, result, track } = useGame()
  useEffect(() => {
    const bootStarted = performance.now()
    let cancelled = false
    let timer: ReturnType<typeof window.setTimeout> | undefined
    import('./game/engine').then(m => {
      if (cancelled) return
      timer = window.setTimeout(() => {
        if (cancelled) return
        setApi(() => m.api)
        m.api.menu()
      }, Math.max(0, 2400 - (performance.now() - bootStarted)))
    }).catch((error: unknown) => {
      console.error('Unable to load the Wasteland Rally engine', error)
      if (!cancelled) setLoadError('Race systems failed to boot. Try loading again.')
    })
    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
    }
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
              <div className="preloader-car" aria-hidden="true">
                <i className="preloader-beam" /><i className="preloader-beam" />
                <span />
                <b className="preloader-headlight" /><b className="preloader-headlight" />
                <em className="preloader-grille" />
                <i className="preloader-wheel" /><i className="preloader-wheel" />
              </div>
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
                  <p className="preloader-status"><span>STARTING THE ENGINE</span><b>GRID AHEAD</b></p>
                  <div className="preloader-meter" role="progressbar" aria-label="Preparing race systems" aria-valuemin={0} aria-valuemax={100} aria-valuetext="Loading"><i /></div>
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
              <p>WASD or arrows to drive · Space to drift · Shift for nitro · R reset · C camera · P pause · N night</p>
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
