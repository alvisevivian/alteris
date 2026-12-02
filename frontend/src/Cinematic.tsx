import { savedAppearance, UnrealLookControls, type StageLook } from './UnrealLookControls'
import { expressions, morphTargets, mouthShapes, type FaceMotion } from './faceMotion'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { cinematicFrame, request } from './services/api'

type Inspection = {
  components: { id: string; type: string; material_slots: string[]; bones?: number }[]
  morph_targets: string[]
  camera?: boolean; light?: boolean; colors?: Record<string, string>
}

export type CinematicHandle = { playSpeech: (audio: Blob, signal: AbortSignal, onStarted: () => void) => Promise<boolean> }

export function Cinematic({ profile, stage, pose, inspect = false, muted = false, audioHandle, onFps }: {
  profile: string; stage?: string; pose?: () => FaceMotion; inspect?: boolean; muted?: boolean; audioHandle?: Ref<CinematicHandle>; onFps?: (fps: number) => void
}) {
  const meter = useRef(pose)
  const stageSelection = useRef(stage)
  const look = useRef<StageLook>({ custom: {}, colors: {} })
  stageSelection.current = stage
  const hidden = useRef<string[]>([])
  const previewPose = useRef('neutral')
  const [poseName, setPoseName] = useState('neutral')
  const [hiddenNames, setHiddenNames] = useState<string[]>([])
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const speechPath = useRef('')
  const useUnrealAudio = useRef(false)
  const [unrealAudio, setUnrealAudio] = useState(false)
  const [measuredFps, setMeasuredFps] = useState<number>()
  const fpsCallback = useRef(onFps)
  fpsCallback.current = onFps
  const [speechReady, setSpeechReady] = useState(false)
  const video = useRef<HTMLDivElement>(null)
  meter.current = pose
  const [frame, setFrame] = useState('')
  const [status, setStatus] = useState('Starting the packaged Unreal stage…')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [webRtc, setWebRtc] = useState(true)
  useImperativeHandle(audioHandle, () => ({
    async playSpeech(audio, signal, onStarted) {
      const base = speechPath.current
      if (!base || !useUnrealAudio.current || signal.aborted) return false
      let clipPath = ''
      let started = false
      try {
        const form = new FormData()
        form.append('file', audio, 'speech.wav')
        const result = await request<{ clip: string }>(base, 'POST', form)
        clipPath = base + '/' + result.clip
        const deadline = performance.now() + 125_000
        while (!signal.aborted && performance.now() < deadline) {
          const { state } = await request<{ state: string }>(clipPath, 'GET', undefined, signal)
          if (!started && (state === 'playing' || state === 'finished')) {
            started = true
            onStarted()
          }
          if (state === 'finished') return true
          if (state === 'failed' || state === 'cancelled') return started
          await new Promise(resolve => setTimeout(resolve, 100))
        }
      } catch {
        // The browser player can still play a clip that Unreal did not start.
      } finally {
        if (clipPath) void request(clipPath, 'DELETE').catch(() => {})
      }
      return started
    },
  }), [])

  useEffect(() => {
    const player = video.current?.querySelector('video')
    if (player) player.muted = muted || !unrealAudio
  }, [muted, unrealAudio])

  useEffect(() => {
    const controller = new AbortController()
    const base = '/profiles/' + profile + '/cinematic'
    const parent = video.current!
    speechPath.current = ''
    useUnrealAudio.current = false
    setUnrealAudio(false); setSpeechReady(false); setMeasuredFps(undefined)
    hidden.current = []
    previewPose.current = 'neutral'
    setHiddenNames([]); setPoseName('neutral'); setInspection(null)
    let session = '', current = ''
    let disconnect: (() => void) | undefined
    const stop = async () => {
      if (!session) return
      const token = session
      session = ''
      await request(base + '/' + token, 'DELETE').catch(() => {})
    }
    const run = async () => {
      setFrame(''); setFailed(false); setStatus('Starting the packaged Unreal stage…')
      try {
        let currentStage = stageSelection.current
        look.current = savedAppearance(profile, currentStage ?? "")
        const options = new URLSearchParams({ transport: webRtc ? 'webrtc' : 'jpeg' })
        if (currentStage) options.set('stage', currentStage)
        const result = await request<{ session: string; player_url: string | null }>(base + '?' + options, 'POST')
        session = result.session
        if (controller.signal.aborted) return
        if (result.player_url) {
          const { Config, PixelStreaming } = await import('@epicgames-ps/lib-pixelstreamingfrontend-ue5.6')
          if (controller.signal.aborted) return
          const stream = new PixelStreaming(new Config({ initialSettings: {
            ss: result.player_url, AutoConnect: true, AutoPlayVideo: true, StartVideoMuted: true,
            WaitForStreamer: true, KeyboardInput: false, MouseInput: false, TouchInput: false, GamepadInput: false,
          } }), { videoElementParent: parent })
          stream.addEventListener('playStreamRejected', () => {
            if (!controller.signal.aborted) setStatus('Click the viewport to play Unreal video.')
          })
          const play = () => stream.play()
          parent.addEventListener('click', play)
          disconnect = () => {
            parent.removeEventListener('click', play)
            stream.disconnect()
            parent.replaceChildren()
            disconnect = undefined
          }
        }
        let started = performance.now()
        let nextInspection = 0
        let nextSpeechCheck = 0
        let priorCount = 0, priorTime = performance.now()
        while (!controller.signal.aborted) {
          const wanted = stageSelection.current
          if (wanted && wanted !== currentStage) {
            await request(base + '/' + session + '/stage', 'PUT', { stage: wanted }, controller.signal)
            currentStage = wanted
            look.current = savedAppearance(profile, wanted)
            started = performance.now()
            setStatus("Loading the selected Unreal stage…")
            hidden.current = []
            setHiddenNames([]); setInspection(null)
            speechPath.current = ''; setSpeechReady(false)
            nextSpeechCheck = 0; nextInspection = 0
          }
          const sample = inspect ? expressions[previewPose.current] ?? mouthShapes[previewPose.current] : meter.current?.()
          const image = await cinematicFrame(base + '/' + session + '/frame', morphTargets(sample ?? {}), controller.signal, !webRtc, hidden.current, look.current)
          if (inspect && performance.now() >= nextInspection) {
            nextInspection = performance.now() + 1500
            void request<Inspection | null>(base + '/' + session + '/inspection', 'GET', undefined, controller.signal)
              .then(state => { if (!controller.signal.aborted) setInspection(state) }).catch(() => {})
          }
          if (controller.signal.aborted) break
          if (!inspect && result.player_url && !speechPath.current && performance.now() >= nextSpeechCheck) {
            nextSpeechCheck = performance.now() + 1500
            const path = base + '/' + session + '/speech'
            void request<{ ready: boolean }>(path, 'GET', undefined, controller.signal).then(status => {
              if (status.ready && !controller.signal.aborted) {
                speechPath.current = path
                setSpeechReady(true)
              }
            }).catch(() => {})
          }
          const player = parent.querySelector('video')
          if (image) {
            const previous = current
            current = URL.createObjectURL(image)
            setFrame(current); setStatus('')
            if (previous) URL.revokeObjectURL(previous)
          } else if (player && player.readyState >= 2 && !player.paused) {
            setStatus('')
            const now = performance.now()
            if (now - priorTime >= 1500) {
              const quality = player.getVideoPlaybackQuality()
              const current = quality.totalVideoFrames - quality.droppedVideoFrames
              if (priorCount && current >= priorCount) {
                const fps = Math.round((current - priorCount) * 1000 / (now - priorTime))
                setMeasuredFps(fps)
                fpsCallback.current?.(fps)
              }
              priorCount = current
              priorTime = now
            }
          } else if (performance.now() - started > 90000) {
            throw new Error('Unreal produced no video within 90 seconds. Check the cooked stage and runtime log.')
          }
          await new Promise(resolve => setTimeout(resolve, webRtc ? 50 : 125))
        }
      } catch (issue) {
        if (!controller.signal.aborted) {
          setFrame(''); setFailed(true); setStatus(issue instanceof Error ? issue.message : String(issue))
        }
      } finally {
        if (!controller.signal.aborted) { speechPath.current = ''; setSpeechReady(false) }
        disconnect?.()
        await stop()
        if (current) URL.revokeObjectURL(current)
      }
    }
    void run()
    return () => { controller.abort(); void stop(); disconnect?.() }
  }, [profile, attempt, webRtc, inspect])
  return <><div className="cinematic-view">
    <div ref={video} className="cinematic-video" hidden={!webRtc}/>
    {measuredFps !== undefined && !status && <span className="fps-label">{measuredFps} FPS · WebRTC</span>}
    {frame && <img src={frame} alt="Live Unreal Engine viewport"/>}
    {status && <p role="status">{status}</p>}
    {speechReady && !unrealAudio && <button className="secondary cinematic-audio" onClick={() => {
      const player = video.current?.querySelector('video')
      if (!player) return
      player.muted = muted
      void player.play().then(() => { useUnrealAudio.current = true; setUnrealAudio(true) })
        .catch(() => setStatus('Could not enable Unreal audio. Click the viewport and try again.'))
    }}>Enable Unreal speech audio</button>}
    {failed && <>
      <button className="secondary" onClick={() => setAttempt(n => n + 1)}>Retry Unreal stage</button>
      {webRtc && <button className="secondary" onClick={() => setWebRtc(false)}>Use JPEG preview</button>}
    </>}
  </div>
  {inspection && <details>
    <summary>Inspect Unreal stage</summary>
    <UnrealLookControls key={stage} profile={profile} stage={stage ?? ''} camera={Boolean(inspection.camera)}
      light={Boolean(inspection.light)} morphs={inspection.morph_targets.filter(name => name.startsWith('AlterisCustomize_'))}
      colors={inspection.colors ?? {}} onLook={value => { look.current = value }}/>
    {inspection.morph_targets.length > 0 && <label>Expression or mouth shape <select value={poseName} onChange={event => {
      previewPose.current = event.target.value
      setPoseName(event.target.value)
    }}>
      {[...Object.keys(expressions), ...Object.keys(mouthShapes)].filter(name => {
        if (name === 'neutral' || name === 'X') return true
        const weights = morphTargets(expressions[name] ?? mouthShapes[name])
        return Object.entries(weights).some(([morph, value]) => value > 0 && inspection.morph_targets.includes(morph))
      }).map(name => <option key={name}>{name}</option>)}
    </select></label>}
    {inspection.morph_targets.length > 0 && <p>Supported morph targets · {inspection.morph_targets.join(', ')}</p>}
    {inspection.components.map(component => <div key={component.id}>
      <label className="check"><input type="checkbox" checked={!hiddenNames.includes(component.id)} onChange={event => {
        hidden.current = event.target.checked ? hidden.current.filter(name => name !== component.id) : [...hidden.current, component.id]
        setHiddenNames(hidden.current)
      }}/>{component.id}</label>
      <small>{component.type}{component.bones !== undefined ? ' · ' + component.bones + ' bones' : ''}{component.material_slots.length ? ' · ' + component.material_slots.join(', ') : ''}</small>
    </div>)}
  </details>}
  </>
}
