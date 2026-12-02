import { expressions, morphTargets, mouthShapes, type FaceMotion } from './faceMotion'
import { useEffect, useRef, useState } from 'react'
import { cinematicFrame, request } from './services/api'

type Inspection = {
  components: { id: string; type: string; material_slots: string[]; bones?: number }[]
  morph_targets: string[]
}

export function Cinematic({ profile, pose, inspect = false }: { profile: string; pose?: () => FaceMotion; inspect?: boolean }) {
  const meter = useRef(pose)
  const hidden = useRef<string[]>([])
  const previewPose = useRef('neutral')
  const [poseName, setPoseName] = useState('neutral')
  const [hiddenNames, setHiddenNames] = useState<string[]>([])
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const video = useRef<HTMLDivElement>(null)
  meter.current = pose
  const [frame, setFrame] = useState('')
  const [status, setStatus] = useState('Starting the packaged Unreal stage…')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [webRtc, setWebRtc] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    const base = '/profiles/' + profile + '/cinematic'
    const parent = video.current!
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
        const result = await request<{ session: string; player_url: string | null }>(base + '?transport=' + (webRtc ? 'webrtc' : 'jpeg'), 'POST')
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
        const started = performance.now()
        let nextInspection = 0
        while (!controller.signal.aborted) {
          const sample = inspect ? expressions[previewPose.current] ?? mouthShapes[previewPose.current] : meter.current?.()
          const image = await cinematicFrame(base + '/' + session + '/frame', morphTargets(sample ?? {}), controller.signal, !webRtc, hidden.current)
          if (inspect && performance.now() >= nextInspection) {
            nextInspection = performance.now() + 1500
            void request<Inspection | null>(base + '/' + session + '/inspection', 'GET', undefined, controller.signal)
              .then(state => { if (!controller.signal.aborted) setInspection(state) }).catch(() => {})
          }
          if (controller.signal.aborted) break
          const player = parent.querySelector('video')
          if (image) {
            const previous = current
            current = URL.createObjectURL(image)
            setFrame(current); setStatus('')
            if (previous) URL.revokeObjectURL(previous)
          } else if (player && player.readyState >= 2 && !player.paused) {
            setStatus('')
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
    {frame && <img src={frame} alt="Live Unreal Engine viewport"/>}
    {status && <p role="status">{status}</p>}
    {failed && <>
      <button className="secondary" onClick={() => setAttempt(n => n + 1)}>Retry Unreal stage</button>
      {webRtc && <button className="secondary" onClick={() => setWebRtc(false)}>Use JPEG preview</button>}
    </>}
  </div>
  {inspection && <details>
    <summary>Inspect Unreal stage</summary>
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
