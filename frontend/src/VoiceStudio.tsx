import { Waveform } from './Waveform'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, AudioLines, Download, FileAudio, Headphones, Mic, RotateCcw, Settings2, Square, X } from 'lucide-react'
import { Studio } from './Studio'
import { VoiceConversation } from './VoiceConversation'
import { assetURL, cloneModelNames, defaultVoiceTuning as defaultTuning, deliveries, designSpeech, health, request, savedVoiceTuning, speech } from './services/api'
import type { CloneModel, Health, Preferences, Profile, SpeechMetrics, VoiceTuning } from './services/api'
import { joinWav, splitSpeech, waveDuration } from './voiceAudio'

const MAX_TEXT = 3000
type VoiceChatModel = { name: string; size: number; capabilities?: string[] }

type Control = {
  key: Exclude<keyof VoiceTuning, 'model' | 'delivery' | 'auto_delivery'>; label: string; min: number; max: number; step: number; unit?: string; decimals?: number
}

const soundControls: Control[] = [
  { key: 'max_pause_ms', label: 'Maximum internal silence (0 keeps pauses)', min: 0, max: 2500, step: 250, unit: ' ms' },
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
  const [styles, setStyles] = useState<{ delivery: string; media_id: string }[]>([])
  const [available, setAvailable] = useState<Record<string, boolean>>({})
  const [design, setDesign] = useState(false)
  const [conversionReady, setConversionReady] = useState(false)
  const [directClone, setDirectClone] = useState(false)
  const [direction, setDirection] = useState('Speak in a calm and reassuring tone.')
  const [language, setLanguage] = useState('en')
  const [presetNotice, setPresetNotice] = useState('')
  const [text, setText] = useState('')
  const [variations, setVariations] = useState(1)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<{ completed: number; total: number }>()
  const [renders, setRenders] = useState<{ url: string; filename: string; model: string; elapsed: number; duration: number; settings: string; gpu?: number; inference?: number }[]>([])
  const [manage, setManage] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef<AbortController | null>(null)
  const generated = useRef<string[]>([])
  const profile = profiles.find(item => item.id === profileId)
  useEffect(() => {
    const controller = new AbortController()
    setStyles([])
    if (profileId && !manage) void request<typeof styles>('/profiles/' + profileId + '/voice-styles', 'GET', undefined, controller.signal)
      .then(setStyles).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [profileId, manage])
  const referenceId = tuning.delivery ? styles.find(style => style.delivery === tuning.delivery)?.media_id : profile?.voice_media_id
  const designing = design && mode === 'render'
  const voiceModel = designing ? 'design-1.7b' : tuning.model ?? 'base-0.6b'
  const directingClone = mode === 'render' && voiceModel === 'chatterbox' && conversionReady && directClone
  const canRender = Boolean(available[voiceModel] && (designing ? direction.trim() : approved(profile) && referenceId)
    && (!directingClone || direction.trim()))
  useEffect(() => {
    setTuning(savedVoiceTuning(profileId) ?? defaultTuning)
    setPresetNotice('')
  }, [profileId])
  const automaticModel = chatModels.find(item => item.name === chatStatus?.llm.required_model)?.name ?? chatModels[0]?.name
  const chatModel = chatModels.find(item => item.name === chatModelChoice)?.name ?? automaticModel

  useEffect(() => {
    const controller = new AbortController()
    void request<{ ready: boolean }>('/voice-conversion/readiness', 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setConversionReady(result.ready) }).catch(() => {})
    void request<Record<string, boolean>>('/voice-models', 'GET', undefined, controller.signal)
      .then(setAvailable).catch(issue => { if (!controller.signal.aborted) setError(errorText(issue)) })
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
      generated.current.forEach(url => URL.revokeObjectURL(url))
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
    generated.current.forEach(url => URL.revokeObjectURL(url))
    generated.current = []
    setRenders([])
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
    if (!canRender || !text.trim() || active.current) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    const parts = splitSpeech(text)
    const total = parts.length * variations
    setProgress({ completed: 0, total })
    try {
      for (let variation = 0; variation < variations; variation++) {
        const started = performance.now()
        const clips: Blob[] = []
        const measurements: SpeechMetrics[] = []
        const measure = (value: SpeechMetrics) => measurements.push(value)
        for (const part of parts) {
          const clip = designing ? await designSpeech(part, direction, language, tuning, controller.signal, measure)
            : await speech(profile!.id, part, controller.signal, tuning, measure, directingClone ? direction : undefined)
          if (controller.signal.aborted) return
          clips.push(clip)
          setProgress({ completed: variation * parts.length + clips.length, total })
        }
        const result = await joinWav(clips)
        const duration = await waveDuration(result)
        if (controller.signal.aborted) return
        const url = URL.createObjectURL(result)
        generated.current.unshift(url)
        if (generated.current.length > 4) URL.revokeObjectURL(generated.current.pop()!)
        const label = designing ? 'designed' : profile!.name.replace(/[^\p{L}\p{N}-]+/gu, '-')
        const filename = label + '-voice' + (variations > 1 ? '-' + (variation + 1) : '') + '.wav'
        const settings = JSON.stringify({ ...tuning,
          ...(designing ? { direction, language } : { language: profile!.language, ...(directingClone ? { direction } : {}) }) })
        const gpu = Math.max(0, ...measurements.map(item => item.peak_vram_mb ?? 0)) || undefined
        const inference = measurements.length === clips.length && measurements.every(item => item.latency_ms !== undefined)
          ? measurements.reduce((total, item) => total + item.latency_ms!, 0) / 1000 : undefined
        setRenders(old => [{ url, filename, model: directingClone ? 'VoiceDesign + Chatterbox VC' : voiceModel, elapsed: (performance.now() - started) / 1000, duration,
          settings, gpu, inference }, ...old].slice(0, 4))
      }

    } catch (issue) { if (!controller.signal.aborted) setError(errorText(issue)) }
    finally {
      if (active.current === controller) { active.current = null; setProgress(undefined) }
    }
  }

  function slider({ key, label, min, max, step, unit = '', decimals = 0 }: Control) {
    const current = tuning[key] ?? defaultTuning[key]
    return <label key={key} className="voice-range">
      <span>{label}<output>{current?.toFixed(decimals)}{unit}</output></span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={current} disabled={Boolean(progress)}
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
      {preferences && !designing && !approved(profile) && <p className="notice voice-error">Select an approved voice, or open Manage profile voices to upload a reference, generate a preview and approve it.</p>}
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
                <label>Variations <select value={variations} disabled={Boolean(progress)} onChange={event => setVariations(+event.target.value)}>
                  {[1, 2, 3, 4].map(count => <option key={count}>{count}</option>)}
                </select></label>
                {progress ? <button type="button" className="secondary" onClick={cancel}><Square size={15}/> Cancel</button> :
                  <button className="primary" disabled={!canRender || !text.trim()}><AudioLines size={17}/> Render voice</button>}
              </div>
            </div>
          </form>
          {progress && <div className="voice-render-status" role="status">
            <progress aria-label="Audio rendering progress" value={progress.completed} max={progress.total}/>
            <span>{progress.completed} of {progress.total} audio segments rendered</span>
          </div>}
          {renders.map(audio => <div key={audio.url} className="voice-rendered">
            <div><strong>{audio.filename}</strong><small>{audio.model} · {audio.duration.toFixed(2)} s audio · {audio.elapsed.toFixed(2)} s elapsed · {(audio.elapsed / audio.duration).toFixed(2)}× elapsed/audio</small>{audio.inference !== undefined && <small>{audio.inference.toFixed(2)} s speech engine · {(audio.inference / audio.duration).toFixed(2)}× audio duration</small>}
              {audio.gpu !== undefined && <small>{audio.gpu.toLocaleString()} MiB peak PyTorch allocation</small>}
              <details><summary>Applied settings</summary><code>{audio.settings}</code></details></div>
            <Waveform url={audio.url}/><audio aria-label="Rendered audio preview" controls src={audio.url}/>
            <a className="secondary studio-link" href={audio.url} download={audio.filename}><Download size={16}/> Download WAV</a>
          </div>)}
        </section> : profile && preferences && approved(profile) && !manage ?
          <VoiceConversation key={profile.id} profile={profile} preferences={preferences} tuning={tuning} health={chatStatus} model={chatModel}/> :
          <section className="voice-panel"><div className="voice-panel-head"><div><h2>Voice chat</h2><p>Choose an approved profile voice to start.</p></div></div></section>}
        <aside className="voice-panel voice-controls" aria-labelledby="voice-tuning">
          <div className="voice-panel-head"><div><h2 id="voice-tuning"><Settings2 size={17}/> Voice controls</h2><p>Applies to new renders and replies.</p></div>
            <button className="icon" aria-label="Reset voice controls" title="Reset voice controls" disabled={Boolean(progress)}
              onClick={() => setTuning(defaultTuning)}><RotateCcw size={17}/></button>
          </div>
          <label>Speech model <select disabled={Boolean(progress)} value={voiceModel} onChange={event => {
            const id = event.target.value
            setDesign(id === 'design-1.7b')
            if (id !== 'design-1.7b') setTuning(old => ({ ...old, model: id as CloneModel }))
          }}>
            {Object.entries({ ...cloneModelNames,
              ...(mode === 'render' ? { 'design-1.7b': 'Qwen VoiceDesign 1.7B · original voice' } : {}) }).map(([id, name]) =>
              <option key={id} value={id} disabled={!available[id]}>{name}{available[id] ? '' : ' · weights missing'}</option>)}
          </select></label>
          {designing ? <>
            <label>Language <select value={language} onChange={event => setLanguage(event.target.value)}>
              {['en','it','de','fr','es','pt','ru','zh','ja','ko'].map(code => <option key={code}>{code}</option>)}
            </select></label>
            <label>Delivery preset <select defaultValue="" onChange={event => { if (event.target.value) setDirection(event.target.value); event.target.value = '' }}>
              <option value="">Choose a direction</option>
              {deliveries.map(style =>
                <option key={style} value={'Use a ' + style.toLowerCase() + ' delivery.'}>{style}</option>)}
            </select></label>
            <label>Voice direction <textarea maxLength={1000} value={direction} onChange={event => setDirection(event.target.value)}/></label>
            <small>Each segment designs a voice from your description. Longer scripts can vary in identity.</small>
          </> : <>
            {voiceModel === 'chatterbox' && mode === 'render' && <label className="check"><input type="checkbox"
              checked={directingClone} disabled={!conversionReady || Boolean(progress)} onChange={event => setDirectClone(event.target.checked)}/>
              Apply written direction through voice conversion</label>}
            {voiceModel === 'chatterbox' && mode === 'render' && !conversionReady && <small>Written direction requires Qwen VoiceDesign and the optional Chatterbox conversion weights.</small>}
            {directingClone && <label>Clone voice direction <textarea maxLength={1000} value={direction} disabled={Boolean(progress)}
              onChange={event => setDirection(event.target.value)}/></label>}
            {directingClone && <small>VoiceDesign generates the delivery, then Chatterbox adapts it to the approved reference. This takes two passes per segment.</small>}
            <small>Cloning uses the selected recording for speaker identity. Native expressivity controls depend on the speech model.</small>
            <label>Recorded delivery <select value={tuning.delivery ?? ''} disabled={Boolean(progress)} onChange={event => setTuning(old => ({ ...old, delivery: event.target.value || undefined }))}>
              <option value="">Current approved reference</option>
              {deliveries.map(style => <option key={style} value={style} disabled={!styles.some(item => item.delivery === style)}>{style}</option>)}
            </select></label>
            <small>Approve a recording for a delivery to enable it here.</small>
            <label className="check"><input type="checkbox" checked={tuning.auto_delivery ?? false}
              disabled={!styles.length} onChange={event => setTuning(old => ({ ...old, auto_delivery: event.target.checked }))}/>
              Let the conversation model choose an approved delivery</label>
            {referenceId && profile?.consent_voice && <label>Original reference<audio controls preload="none" src={assetURL(profile.id, referenceId + '/reference.wav')}/></label>}
            <button type="button" className="secondary" disabled={!profileId} onClick={() => {
              localStorage.setItem('alteris:voice-preset:' + profileId, JSON.stringify(tuning))
              setPresetNotice('Saved for this profile on this browser, including calls.')
            }}>Save clone settings for calls</button>
            {presetNotice && <small role="status">{presetNotice}</small>}
          </>}
          {soundControls.map(slider)}
          <details>
            <summary>Advanced synthesis</summary>
            {engineControls.filter(control => control.key !== 'top_k' || voiceModel !== 'chatterbox' || directingClone).map(slider)}
            {voiceModel === 'chatterbox' && !directingClone && <>
              {slider({ key: 'exaggeration', label: 'Emotion intensity', min: 0, max: 1, step: .05, decimals: 2 })}
              {slider({ key: 'guidance', label: 'Generation guidance', min: 0, max: 1, step: .05, decimals: 2 })}
            </>}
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
