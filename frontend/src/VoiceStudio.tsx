import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, AudioLines, Download, FileAudio, Headphones, Mic, RotateCcw, Settings2, Square, X } from 'lucide-react'
import { Studio } from './Studio'
import { VoiceConversation } from './VoiceConversation'
import { health, request, speech } from './services/api'
import type { Health, Preferences, Profile, VoiceTuning } from './services/api'
import { joinWav, splitSpeech } from './voiceAudio'

const MAX_TEXT = 3000
const defaultTuning: VoiceTuning = {
  speed: 1, pitch: 0, volume_db: 0, temperature: .9, top_p: 1, top_k: 50, repetition_penalty: 1.05,
}
type VoiceChatModel = { name: string; size: number; capabilities?: string[] }

type Control = {
  key: keyof VoiceTuning; label: string; min: number; max: number; step: number; unit?: string; decimals?: number
}

const soundControls: Control[] = [
  { key: 'pitch', label: 'Pitch', min: -6, max: 6, step: .5, unit: ' semitones', decimals: 1 },
  { key: 'speed', label: 'Speed', min: .65, max: 1.6, step: .05, unit: '×', decimals: 2 },
  { key: 'volume_db', label: 'Volume', min: -12, max: 6, step: 1, unit: ' dB' },
]
const engineControls: Control[] = [
  { key: 'temperature', label: 'Variation', min: .4, max: 1.3, step: .05, decimals: 2 },
  { key: 'top_p', label: 'Top P', min: .65, max: 1, step: .05, decimals: 2 },
  { key: 'top_k', label: 'Top K', min: 10, max: 100, step: 5 },
  { key: 'repetition_penalty', label: 'Repetition penalty', min: 1, max: 1.2, step: .01, decimals: 2 },
]

const approved = (profile?: Profile) => Boolean(profile?.consent_voice && profile.voice_approved && profile.voice_media_id)
const errorText = (issue: unknown) => issue instanceof Error ? issue.message : String(issue)

export function VoiceStudio() {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [preferences, setPreferences] = useState<Preferences>()
  const [profileId, setProfileId] = useState('')
  const [access, setAccess] = useState({ shared: false, host_controls: true })
  const [mode, setMode] = useState<'render' | 'chat'>('render')
  const [chatStatus, setChatStatus] = useState<Health | null>()
  const [chatModels, setChatModels] = useState<VoiceChatModel[]>([])
  const [chatModelChoice, setChatModelChoice] = useState('')
  const [tuning, setTuning] = useState(defaultTuning)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<{ completed: number; total: number }>()
  const [audio, setAudio] = useState<{ url: string; filename: string }>()
  const [manage, setManage] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef<AbortController | null>(null)
  const generated = useRef('')
  const profile = profiles.find(item => item.id === profileId)
  const automaticModel = chatModels.find(item => item.name === chatStatus?.llm.required_model)?.name ?? chatModels[0]?.name
  const chatModel = chatModels.find(item => item.name === chatModelChoice)?.name ?? automaticModel

  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([
      request<Profile[]>('/profiles', 'GET', undefined, controller.signal),
      request<Preferences>('/settings', 'GET', undefined, controller.signal),
      request<typeof access>('/access', 'GET', undefined, controller.signal),
    ]).then(([items, settings, permission]) => {
      if (controller.signal.aborted) return
      const prior = localStorage.getItem('alteris:profile')
      setProfiles(items); setPreferences(settings); setAccess(permission)
      setProfileId((items.find(item => item.id === prior && approved(item)) ?? items.find(approved)
        ?? items.find(item => item.id === prior) ?? items[0])?.id ?? '')
    }).catch(issue => { if (!controller.signal.aborted) setError(errorText(issue)) })
    return () => {
      controller.abort()
      active.current?.abort()
      if (generated.current) URL.revokeObjectURL(generated.current)
    }
  }, [])

  useEffect(() => {
    if (preferences) {
      document.documentElement.dataset.theme = preferences.theme
      document.documentElement.dataset.reducedMotion = String(preferences.reduced_motion)
    }
  }, [preferences])

  useEffect(() => {
    if (mode !== 'chat') return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      void Promise.all([health(), request<{ ollama: VoiceChatModel[] }>('/models')]).then(([result, models]) => {
        if (!alive) return
        setChatStatus(result)
        setChatModels(models.ollama.filter(item => !item.capabilities || item.capabilities.includes('completion')).sort((a, b) => a.size - b.size))
      }).catch(() => {
        if (alive) { setChatStatus(null); setChatModels([]) }
      }).finally(() => { if (alive) timer = setTimeout(check, 8000) })
    }
    check()
    return () => { alive = false; clearTimeout(timer) }
  }, [mode])

  useEffect(() => {
    if (manage && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [manage])

  function clearAudio() {
    if (generated.current) URL.revokeObjectURL(generated.current)
    generated.current = ''
    setAudio(undefined)
  }

  function cancel() {
    active.current?.abort(); active.current = null
    setProgress(undefined)
  }

  function switchProfile(id: string) {
    if (id === profileId) return
    cancel(); clearAudio(); setError(''); setProfileId(id)
    if (id) localStorage.setItem('alteris:profile', id)
  }

  function saveProfile(item: Profile) {
    setProfiles(list => list.some(p => p.id === item.id) ? list.map(p => p.id === item.id ? item : p) : [item, ...list])
    switchProfile(item.id)
  }

  async function render() {
    if (!profile || !approved(profile) || !text.trim() || active.current) return
    const controller = new AbortController()
    active.current = controller
    setError(''); clearAudio()
    const parts = splitSpeech(text)
    setProgress({ completed: 0, total: parts.length })
    try {
      const clips: Blob[] = []
      for (const part of parts) {
        const clip = await speech(profile.id, part, controller.signal, tuning)
        if (controller.signal.aborted) return
        clips.push(clip)
        setProgress({ completed: clips.length, total: parts.length })
      }
      const result = await joinWav(clips)
      if (controller.signal.aborted) return
      generated.current = URL.createObjectURL(result)
      const slug = profile.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'alteris'
      setAudio({ url: generated.current, filename: slug + '-voice.wav' })
    } catch (issue) { if (!controller.signal.aborted) setError(errorText(issue)) }
    finally {
      if (active.current === controller) { active.current = null; setProgress(undefined) }
    }
  }

  function slider({ key, label, min, max, step, unit = '', decimals = 0 }: Control) {
    return <label key={key} className="voice-range">
      <span>{label}<output>{tuning[key].toFixed(decimals)}{unit}</output></span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={tuning[key]} disabled={Boolean(progress)}
        onChange={event => setTuning(old => ({ ...old, [key]: Number(event.target.value) }))}/>
    </label>
  }

  return <main className="shell">
    <header className="topbar">
      <a className="wordmark" href="/" aria-label="Alteris home">alteris<span>.</span></a>
      <span className="top-divider"/>
      <span className="desktop-brand">Personal workspace</span>
      <div className="top-right"><a className="secondary studio-link" href="/"><ArrowLeft size={16}/> <span>Back to calls</span></a></div>
    </header>
    <div className="workspace voice-workspace">
      {access.shared && <p className="notice shared-notice">Profile voices and voice chat history are shared. Only upload voice references approved for sharing.</p>}
      <div className="voice-intro">
        <span className="voice-symbol"><AudioLines size={23}/></span>
        <div><h1>Voice Studio</h1><p>Render a script or start a conversation in an approved profile voice.</p></div>
      </div>
      <div className="voice-toolbar">
        <div className="voice-segments" aria-label="Voice Studio mode">
          {([['render', FileAudio, 'Text to speech'], ['chat', Headphones, 'Voice chat']] as const).map(([id, Icon, title]) =>
            <button type="button" key={id} aria-pressed={id === mode} onClick={() => { cancel(); setError(''); setMode(id) }}>
              <Icon size={16}/>{title}
            </button>)}
        </div>
        <div className="voice-profile-controls">
          <label>Profile voice <select aria-label="Profile voice" value={profileId} disabled={!profiles.length} onChange={event => switchProfile(event.target.value)}>
            {!profiles.length && <option value="">No profiles yet</option>}
            {profiles.map(item => <option key={item.id} value={item.id}>{item.name}{approved(item) ? '' : ' · unapproved'}</option>)}
          </select></label>
          <button type="button" className="secondary" disabled={!preferences} onClick={() => { cancel(); setManage(true) }}><Mic size={16}/> Manage profile voices</button>
        </div>
      </div>
      {mode === 'chat' && chatModels.length > 0 && <div className="voice-chat-model voice-profile-controls">
        <label>Conversation model <select aria-label="Conversation model" value={chatModelChoice} onChange={event => setChatModelChoice(event.target.value)}>
          <option value="">Automatic · {automaticModel}</option>
          {chatModels.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
        </select></label>
        {!chatModelChoice && chatStatus && !chatStatus.llm.ready && <small>The default model is unavailable. Voice Studio is using an installed local model.</small>}
      </div>}
      {error && <p className="error voice-error" role="alert">{error}</p>}
      {preferences && !approved(profile) && <p className="notice voice-error">Select an approved voice, or open Manage profile voices to upload a reference, generate a preview and approve it.</p>}
      <div className="voice-grid">
        {mode === 'render' ? <section className="voice-panel" aria-labelledby="text-to-speech">
          <div className="voice-panel-head"><div><h2 id="text-to-speech">Text to speech</h2><p>Type exactly what you want the selected voice to say.</p></div></div>
          <form className="voice-script" onSubmit={event => { event.preventDefault(); void render() }}>
            <label htmlFor="voice-script">Script</label>
            <textarea id="voice-script" placeholder="Type a message, script, or announcement…" rows={9} maxLength={MAX_TEXT}
              value={text} onChange={event => setText(event.target.value)}/>
            <div className="voice-script-actions">
              <small>{text.length} / {MAX_TEXT}</small>
              <div className="actions">
                {progress ? <button type="button" className="secondary" onClick={cancel}><Square size={15}/> Cancel</button> :
                  <button className="primary" disabled={!approved(profile) || !text.trim()}><AudioLines size={17}/> Render voice</button>}
              </div>
            </div>
          </form>
          {progress && <div className="voice-render-status" role="status">
            <progress aria-label="Audio rendering progress" value={progress.completed} max={progress.total}/>
            <span>{progress.completed} of {progress.total} audio segments rendered</span>
          </div>}
          {audio && <div className="voice-rendered">
            <div><strong>Rendered audio</strong><small>{audio.filename}</small></div>
            <audio aria-label="Rendered audio preview" controls src={audio.url}/>
            <a className="secondary studio-link" href={audio.url} download={audio.filename}><Download size={16}/> Download WAV</a>
          </div>}
        </section> : profile && preferences && approved(profile) && !manage ?
          <VoiceConversation key={profile.id} profile={profile} preferences={preferences} tuning={tuning} health={chatStatus} model={chatModel}/> :
          <section className="voice-panel"><div className="voice-panel-head"><div><h2>Voice chat</h2><p>Choose an approved profile voice to start.</p></div></div></section>}
        <aside className="voice-panel voice-controls" aria-labelledby="voice-tuning">
          <div className="voice-panel-head"><div><h2 id="voice-tuning"><Settings2 size={17}/> Voice controls</h2><p>Applies to new renders and replies.</p></div>
            <button className="icon" aria-label="Reset voice controls" title="Reset voice controls" disabled={Boolean(progress)}
              onClick={() => setTuning(defaultTuning)}><RotateCcw size={17}/></button>
          </div>
          {soundControls.map(slider)}
          <details>
            <summary>Advanced synthesis</summary>
            <p>These controls affect how Qwen samples the delivery. The profile reference stays the same.</p>
            {engineControls.map(slider)}
          </details>
        </aside>
      </div>
    </div>
    {manage && preferences && <dialog ref={dialog} className="modal" onClose={() => setManage(false)} aria-labelledby="voice-profile-manager">
      <div className="modal-head"><div><p>VOICE STUDIO</p><h2 id="voice-profile-manager">Manage profile voices</h2></div>
        <button className="icon" aria-label="Close dialog" autoFocus onClick={() => dialog.current?.close()}><X size={21}/></button></div>
      <Studio profiles={profiles} current={profile} preferences={preferences} hostControls={access.host_controls} voiceOnly onSave={saveProfile}
        onDelete={id => {
          const remaining = profiles.filter(item => item.id !== id)
          setProfiles(remaining)
          if (profileId === id) switchProfile((remaining.find(approved) ?? remaining[0])?.id ?? '')
        }}/>
    </dialog>}
  </main>
}
