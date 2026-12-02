import { useEffect, useRef, useState } from 'react'
import { cinematicFrame, request } from './services/api'

export function Cinematic({ profile, level }: { profile: string; level?: () => number }) {
  const meter = useRef(level)
  const video = useRef<HTMLDivElement>(null)
  meter.current = level
  const [frame, setFrame] = useState('')
  const [status, setStatus] = useState('Starting the packaged Unreal stage…')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [webRtc, setWebRtc] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    const base = '/profiles/' + profile + '/cinematic'
    const parent = video.current!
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
        while (!controller.signal.aborted) {
          const image = await cinematicFrame(base + '/' + session + '/frame', meter.current?.() ?? 0, controller.signal, !webRtc)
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
  }, [profile, attempt, webRtc])
  return <div className="cinematic-view">
    <div ref={video} className="cinematic-video" hidden={!webRtc}/>
    {frame && <img src={frame} alt="Live Unreal Engine viewport"/>}
    {status && <p role="status">{status}</p>}
    {failed && <>
      <button className="secondary" onClick={() => setAttempt(n => n + 1)}>Retry Unreal stage</button>
      {webRtc && <button className="secondary" onClick={() => setWebRtc(false)}>Use JPEG preview</button>}
    </>}
  </div>
}
