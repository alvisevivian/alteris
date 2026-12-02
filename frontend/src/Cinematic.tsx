import { useEffect, useRef, useState } from 'react'
import { cinematicFrame, request } from './services/api'

export function Cinematic({ profile, level }: { profile: string; level?: () => number }) {
  const meter = useRef(level)
  meter.current = level
  const [frame, setFrame] = useState('')
  const [status, setStatus] = useState('Starting the packaged Unreal stage…')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const base = '/profiles/' + profile + '/cinematic'
    let session = '', current = ''
    const stop = async () => {
      if (!session) return
      const token = session
      session = ''
      await request(base + '/' + token, 'DELETE').catch(() => {})
    }
    const run = async () => {
      setFrame(''); setFailed(false); setStatus('Starting the packaged Unreal stage…')
      try {
        session = (await request<{ session: string }>(base, 'POST')).session
        const started = performance.now()
        while (!controller.signal.aborted) {
          const image = await cinematicFrame(base + '/' + session + '/frame', meter.current?.() ?? 0, controller.signal)
          if (controller.signal.aborted) break
          if (image) {
            const previous = current
            current = URL.createObjectURL(image)
            setFrame(current); setStatus('')
            if (previous) URL.revokeObjectURL(previous)
          } else if (performance.now() - started > 90000) {
            throw new Error('Unreal produced no viewport frame within 90 seconds. Check the cooked stage and runtime log.')
          }
          await new Promise(resolve => setTimeout(resolve, 125))
        }
      } catch (issue) {
        if (!controller.signal.aborted) {
          setFrame(''); setFailed(true); setStatus(issue instanceof Error ? issue.message : String(issue))
        }
      } finally {
        await stop()
        if (current) URL.revokeObjectURL(current)
      }
    }
    void run()
    return () => { controller.abort(); void stop() }
  }, [profile, attempt])
  return <div className="cinematic-view">
    {frame && <img src={frame} alt="Live Unreal Engine viewport"/>}
    {status && <p role="status">{status}</p>}
    {failed && <button className="secondary" onClick={() => setAttempt(n => n + 1)}>Retry Unreal stage</button>}
  </div>
}
