import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { record } from './recording'
import type { Recording } from './recording'
import type { Preferences } from './services/api'

export function MicCheck({ preferences }: { preferences: Preferences }) {
  const active = useRef<Recording | undefined>(undefined)
  const mounted = useRef(true)
  const sample = useRef('')
  const [url, setURL] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      active.current?.cancel()
      if (sample.current) URL.revokeObjectURL(sample.current)
    }
  }, [])

  async function toggle() {
    if (active.current) { active.current.stop(); return }
    setBusy(true); setStatus('')
    try {
      const session = await record(preferences, false, file => {
        if (!mounted.current) return
        if (sample.current) URL.revokeObjectURL(sample.current)
        sample.current = URL.createObjectURL(file)
        setURL(sample.current); setRecording(false)
        active.current = undefined
        setStatus('Listen to check clarity and microphone level.')
      })
      if (!mounted.current) { session.cancel(); return }
      active.current = session
      setRecording(true)
      setStatus('Recording locally. Speak for a few seconds, then stop.')
    } catch (issue) { if (mounted.current) setStatus(issue instanceof Error ? issue.message : String(issue)) }
    finally { if (mounted.current) setBusy(false) }
  }
  return <div className="field-stack compact">
    <div><button type="button" className="secondary" disabled={busy} onClick={() => void toggle()}>
      {recording ? <Square size={14}/> : <Mic size={15}/>} {recording ? 'Stop microphone test' : 'Test microphone'}
    </button></div>
    {status && <small role="status">{status}</small>}
    {url && !recording && <audio src={url} controls preload="metadata"/>}
  </div>
}
