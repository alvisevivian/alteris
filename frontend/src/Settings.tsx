import { useEffect, useState } from 'react'
import { MicCheck } from './MicCheck'
import { Activity, AudioLines, BrainCircuit, Download, Monitor, Save, Settings as SettingsIcon, Upload } from 'lucide-react'
import { request } from './services/api'
import type { Preferences } from './services/api'

type Inventory = {
  ollama: { name: string; size: number; capabilities?: string[] }[]
  ollama_error?: string | null
  assets: { id?: string; name: string; installed: boolean; size: number; source?: string; revision?: string; license?: string }[]
  packages: Record<string, string | null>
  disk_free: number
}
type DownloadJob = { id: string; model: string; stage: string; status: string; downloaded: number; layer_done: number; layer_total: number; bytes_per_second: number }
type Diagnostics = {
  gpu: { available: boolean; name: string; utilization: number; temperature_c: number; vram_used_mb: number; vram_total_mb: number }
  ram: { percent: number }; cpu_percent: number; inference: Record<string, number>; stt_ms: number | null
  tts: { latency_ms?: number; real_time_factor?: number }; active_media_jobs: number; python: string
}
const size = (bytes: number) => bytes >= 1e9 ? (bytes / 1e9).toFixed(2) + ' GB' : (bytes / 1e6).toFixed(1) + ' MB'
const modes = { text: 'Text-only', voice: 'Voice-only', performance: 'Standard', cinematic: 'Standard (high quality)', unreal: 'Cinematic (Unreal preview)' }

export function Settings({ preferences, onSave, measuredFps, firstAudioMs, voiceTurnMs, hostControls }: {
  preferences: Preferences; onSave: (value: Preferences) => void; measuredFps?: number; firstAudioMs?: number; voiceTurnMs?: number; hostControls: boolean
}) {
  const [form, setForm] = useState(preferences)
  const [tab, setTab] = useState('General')
  const [models, setModels] = useState<Inventory>()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [downloads, setDownloads] = useState<DownloadJob[]>([])
  const [downloadName, setDownloadName] = useState('')
  const [deleteVoice, setDeleteVoice] = useState<{ id: string; name: string }>()
  const [deleteModel, setDeleteModel] = useState('')
  const [modelsRevision, refreshModels] = useState(0)
  const [runtime, setRuntime] = useState<Record<string, string>>()
  const [logs, setLogs] = useState<string[]>()
  const [reset, setReset] = useState(false)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        if (['Intelligence', 'Models'].includes(tab)) {
          const value = await request<Inventory>('/models')
          if (alive) setModels(value)
        }
        if (tab === 'Models') {
          const jobs = await request<DownloadJob[]>('/model-jobs')
          if (alive) setDownloads(jobs)
        }
        if (tab === 'Advanced') {
          const value = await request<Record<string, string>>('/runtime/configuration')
          if (alive) setRuntime(value)
        }
        if (tab === 'Diagnostics') {
          const value = await request<Diagnostics>('/diagnostics')
          if (alive) setDiagnostics(value)
        }
      } catch (issue) { if (alive) setError(String(issue instanceof Error ? issue.message : issue)) }
      if (alive && ['Diagnostics', 'Models'].includes(tab)) timer = setTimeout(poll, tab === 'Models' ? 1400 : 3000)
    }
    void poll()
    if (tab === 'Audio') void navigator.mediaDevices?.enumerateDevices().then(items => { if (alive) setDevices(items) }).catch(() => {})
    return () => { alive = false; clearTimeout(timer) }
  }, [tab, modelsRevision])

  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setForm(previous => ({ ...previous, [key]: value }))
  async function modelAction(path: string, method: string, data?: object) {
    setError(''); setMessage(''); setBusy(true)
    try {
      await request(path, method, data)
      refreshModels(value => value + 1)
      if (method === 'DELETE') { setDeleteModel(''); setDeleteVoice(undefined) }
    } catch (issue) { setError(String(issue instanceof Error ? issue.message : issue)) }
    finally { setBusy(false) }
  }
  async function save() {
    setBusy(true); setError(''); setMessage('')
    try {
      const updated = await request<Preferences>('/settings', 'PUT', form)
      onSave(updated); setForm(updated); setMessage('Settings saved.')
    } catch (issue) { setError(String(issue instanceof Error ? issue.message : issue)) }
    finally { setBusy(false) }
  }

  return <form className="settings-layout" onSubmit={event => { event.preventDefault(); void save() }}>
    <nav className="studio-nav" aria-label="Settings sections">
      {[[Monitor, 'General'], [BrainCircuit, 'Intelligence'], [AudioLines, 'Audio'], [Monitor, 'Avatar'], [Activity, 'Performance'], [Download, 'Models'], [Activity, 'Diagnostics'], [SettingsIcon, 'Advanced']].filter(([, name]) => hostControls || !['Models', 'Advanced'].includes(String(name))).map(([Icon, name]) => {
        const Label = Icon as typeof Monitor
        return <button type="button" className={tab === name ? 'current' : ''} key={String(name)}
          onClick={() => { setTab(String(name)); setMessage(''); setError('') }} aria-current={tab === name ? 'page' : undefined}>
          <Label size={16}/>{String(name)}</button>
      })}
    </nav>
    <div className="studio-body field-stack">
      {!hostControls && <p className="notice">Host maintenance and permanent deletion are available on the PC.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="notice" role="status">{message}</p>}
      {tab === 'General' && <>
        <div className="form-intro"><h3>General</h3><p>Choose how your local workspace looks and starts.</p></div>
        <label>Theme <select value={form.theme} onChange={event => set('theme', event.target.value as Preferences['theme'])}>
          <option value="system">Match system</option><option value="dark">Dark</option><option value="light">Light</option>
        </select></label>
        <label>Experience mode <select value={form.mode} onChange={event => set('mode', event.target.value as Preferences['mode'])}>
          {Object.entries(modes).filter(([id]) => id !== 'unreal' || form.mode === 'unreal').map(([code, name]) => <option value={code} key={code}>{name}</option>)}
        </select></label>
        <label className="check"><input type="checkbox" checked={form.reduced_motion} onChange={event => set('reduced_motion', event.target.checked)}/> Reduce interface motion</label>
      </>}
      {tab === 'Intelligence' && <>
        <div className="form-intro"><h3>Intelligence</h3><p>These preferences apply to new responses from Ollama.</p></div>
        <label>Local Ollama endpoint <input type="url" maxLength={160} readOnly={!hostControls} value={form.ollama_url} onChange={event => set('ollama_url', event.target.value)}/></label>
        <label>Ollama model <select value={form.model} onChange={event => set('model', event.target.value)}>
          {!models?.ollama.some(item => item.name === form.model) && <option>{form.model}</option>}
          {models?.ollama.filter(item => !item.capabilities || item.capabilities.includes('completion')).map(item => <option key={item.name} value={item.name}>{item.name} · {size(item.size)}</option>)}
        </select></label>
        <label>Temperature · {form.temperature} <input type="range" min="0" max="2" step="0.05" value={form.temperature} onChange={event => set('temperature', +event.target.value)}/></label>
        <div className="field-grid">
          <label>Context length <input type="number" min="1024" max="131072" step="1" value={form.context_length} onChange={event => set('context_length', +event.target.value)}/></label>
          <label>Maximum output tokens <input type="number" min="64" max="8192" step="1" value={form.max_tokens} onChange={event => set('max_tokens', +event.target.value)}/></label>
        </div>
        <label>Global system instructions <textarea rows={5} value={form.instructions} maxLength={8000} onChange={event => set('instructions', event.target.value)}/></label>
      </>}
      {tab === 'Audio' && <>
        <div className="form-intro"><h3>Voice and audio</h3><p>Alteris uses local Whisper Small for speech recognition and Qwen3-TTS for approved voices.</p></div>
        {([['microphone', 'audioinput', 'Microphone'], ['camera', 'videoinput', 'Camera']] as const).map(([key, kind, label]) => <label key={key}>{label}
          <select value={form[key]} onChange={event => set(key, event.target.value)}>
            <option value="">Browser default</option>
            {form[key] && !devices.some(item => item.deviceId === form[key]) && <option value={form[key]}>Previously selected device</option>}
            {devices.filter(device => device.kind === kind && device.deviceId).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || label + ' ' + (index + 1)}</option>)}
          </select></label>)}
        <label>Output device <select value={form.output_device} onChange={event => set('output_device', event.target.value)}>
          <option value="">Browser default</option>
          {form.output_device && !devices.some(device => device.deviceId === form.output_device) && <option value={form.output_device}>Previously selected device</option>}
          {devices.filter(device => device.kind === 'audiooutput' && device.deviceId).map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || 'Output ' + (index + 1)}</option>)}
        </select></label>
        <MicCheck preferences={form}/>
        <label>Speech speed · {form.speech_speed.toFixed(2)}× <input type="range" min="0.5" max="2" step="0.05" value={form.speech_speed} onChange={event => set('speech_speed', +event.target.value)}/></label>
        <label>Playback volume · {Math.round(form.output_volume * 100)}% <input type="range" min="0" max="1" step="0.05" value={form.output_volume} onChange={event => set('output_volume', +event.target.value)}/></label>
        <label className="check"><input type="checkbox" checked={form.noise_reduction} onChange={event => set('noise_reduction', event.target.checked)}/> Reduce microphone noise</label>
        <label className="check"><input type="checkbox" checked={form.automatic_speech_detection} onChange={event => set('automatic_speech_detection', event.target.checked)}/> Finish an active microphone turn when speech stops</label>
        <label className="check"><input type="checkbox" checked={form.allow_auto_send} onChange={event => set('allow_auto_send', event.target.checked)}/> Send microphone transcripts immediately</label>
      </>}
      {tab === 'Avatar' && <>
        <div className="form-intro"><h3>Avatar and rendering</h3><p>Standard renders a lightweight textured face. High quality targets 60 FPS and a higher pixel density. The browser reports the frame rate actually reached.</p></div>
        <div className="field-grid">
          <label>Render target <select value={form.avatar_fps} onChange={event => set('avatar_fps', +event.target.value as Preferences['avatar_fps'])}>
            <option value={0}>Use experience mode</option><option value={24}>24 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option>
          </select></label>
          <label>Render height limit <select value={form.avatar_resolution} onChange={event => set('avatar_resolution', +event.target.value as Preferences['avatar_resolution'])}>
            <option value={0}>Use experience mode</option><option value={360}>360 pixels</option><option value={720}>720 pixels</option><option value={1080}>1080 pixels</option>
          </select></label>
        </div>
        <label>Lighting · {Math.round(form.avatar_brightness * 100)}% <input type="range" min="0.65" max="1.35" step="0.05" value={form.avatar_brightness} onChange={event => set('avatar_brightness', +event.target.value)}/></label>
        <label>Expression intensity · {Math.round(form.expression_intensity * 100)}% <input type="range" min="0" max="1" step="0.05" value={form.expression_intensity} onChange={event => set('expression_intensity', +event.target.value)}/></label>
      </>}
      {tab === 'Avatar' && ([['head_motion', 'Allow idle head motion'], ['eye_motion', 'Allow eye motion'], ['blinking', 'Allow natural blinking']] as const).map(([key, title]) =>
        <label key={key} className="check"><input type="checkbox" checked={form[key]} onChange={event => set(key, event.target.checked)}/>{title}</label>)}
      {tab === 'Performance' && <>
        <div className="form-intro"><h3>Performance</h3><p>Alteris uses CUDA for voice generation and prefers CUDA for speech recognition. Avatar geometry runs on the CPU and the browser renders it locally.</p></div>
        <label>Keep Ollama loaded after each reply · {form.keep_alive_minutes} min <input type="range" min="0" max="60" step="1" value={form.keep_alive_minutes} onChange={event => set('keep_alive_minutes', +event.target.value)}/></label>
        <div><button type="button" className="secondary" disabled={busy || !hostControls} onClick={() => {
          setBusy(true); setError(''); setMessage('')
          void request('/runtime/unload', 'POST').then(() => setMessage('Idle AI models unloaded. They load again when needed.')).catch(issue => setError(String(issue instanceof Error ? issue.message : issue))).finally(() => setBusy(false))
        }}>Unload idle models</button></div>
      </>}
      {tab === 'Models' && <>
        <div className="form-intro"><h3>Models and storage</h3><p>{models ? size(models.disk_free) + ' available on the models drive.' : 'Checking local model files…'}</p></div>
        {models?.ollama_error && <p className="notice" role="status">{models.ollama_error} Speech and face model status remains available.</p>}
        {models?.assets.map(item => <div className="data-row" key={item.name}>
          <div>{item.name}{item.revision && <small className="model-revision">{item.license} · {item.revision.slice(0, 8)}</small>}</div>
          <div>{item.installed ? size(item.size) : item.size ? 'Partial files · ' + size(item.size) : 'Missing weights'}
            {item.id && hostControls && (item.installed || item.size ? <button type="button" className="danger" disabled={busy}
              onClick={() => setDeleteVoice({ id: item.id!, name: item.name })}>Remove</button> :
              <button type="button" className="secondary" disabled={busy || downloads.some(job => ['queued','downloading'].includes(job.stage))}
                onClick={() => void modelAction('/model-jobs', 'POST', { name: 'voice:' + item.id })}>Install</button>)}
          </div>
        </div>)}
        {deleteVoice && <div className="notice field-stack"><p>Remove the local weights for {deleteVoice.name}?</p>
          <div className="actions">
            <button type="button" className="danger" disabled={busy} onClick={() => void modelAction('/models/voice/' + deleteVoice.id, 'DELETE')}>Confirm removal</button>
            <button type="button" className="secondary" onClick={() => setDeleteVoice(undefined)}>Keep model</button>
          </div>
        </div>}
        <label>Local Ollama endpoint <input type="url" maxLength={160} readOnly={!hostControls} value={form.ollama_url} onChange={event => set('ollama_url', event.target.value)}/></label>
        <label>Ollama model tag <input placeholder="e.g. qwen3.5:9b" value={downloadName} onChange={event => setDownloadName(event.target.value)} maxLength={150}/></label>
        <div className="actions"><button type="button" className="primary" disabled={busy || !downloadName.trim() || downloads.some(job => ['queued','downloading'].includes(job.stage))}
          onClick={() => void modelAction('/model-jobs', 'POST', { name: downloadName })}><Download size={15}/> Download model</button></div>
        {downloads.map(job => <div key={job.id} className="job">
          <div className="job-head"><strong>{job.model}</strong><span className="status-tag">{job.stage}</span></div>
          <small>{job.status} · {size(job.downloaded)}{job.bytes_per_second > 0 && job.stage === 'downloading' ? ' · ' + size(job.bytes_per_second) + '/s average' : ''}</small>
          {job.layer_total > 0 && job.stage === 'downloading' && <><progress max={job.layer_total} value={job.layer_done} aria-label={job.model.startsWith("voice:") ? "Voice checkpoint download progress" : "Current model layer download progress"}/>
            <small>{job.model.startsWith("voice:") ? "Checkpoint" : "Current layer"} · {Math.floor(job.layer_done / job.layer_total * 100)}%{job.bytes_per_second > 0 && ' · ~' + Math.ceil((job.layer_total - job.layer_done) / job.bytes_per_second) + 's at average speed'}</small></>}
          {['queued','downloading'].includes(job.stage) && <button type="button" className="secondary" disabled={busy} onClick={() => void modelAction('/model-jobs/' + job.id + '/cancel', 'POST')}>Cancel download</button>}
          {['failed','cancelled'].includes(job.stage) && <button type="button" className="secondary" disabled={busy} onClick={() => void modelAction('/model-jobs', 'POST', { name: job.model })}>Retry download</button>}
        </div>)}
        <h3>Installed Ollama models</h3>
        {models?.ollama.map(item => <div className="data-row" key={item.name}><span>{item.name}</span><span>{size(item.size)} {item.name !== preferences.model && <button type="button" className="danger" onClick={() => setDeleteModel(item.name)}>Delete</button>}</span></div>)}
        {deleteModel && <div className="notice field-stack"><p>Delete {deleteModel} from this Ollama installation? Other local apps using it will need to download it again.</p><div className="actions">
          <button type="button" className="danger" disabled={busy} onClick={() => void modelAction('/models/ollama', 'DELETE', { name: deleteModel })}>Confirm deletion</button>
          <button type="button" className="secondary" onClick={() => setDeleteModel('')}>Keep model</button></div></div> }
        {models && Object.entries(models.packages).map(([name, version]) => <div className="data-row" key={name}><span>{name}</span><span>{version ?? 'Missing dependency'}</span></div>)}
      </>}
      {tab === 'Diagnostics' && <>
        <div className="form-intro"><h3>Diagnostics</h3><p>Live machine readings and measurements from the most recent request.</p></div>
        {diagnostics && Object.entries({
          GPU: diagnostics.gpu.available ? diagnostics.gpu.name : 'Unavailable',
          'GPU activity': diagnostics.gpu.available ? diagnostics.gpu.utilization + '% · ' + diagnostics.gpu.temperature_c + '°C' : 'Unavailable',
          VRAM: diagnostics.gpu.available ? diagnostics.gpu.vram_used_mb + ' / ' + diagnostics.gpu.vram_total_mb + ' MB' : 'Unavailable',
          CPU: diagnostics.cpu_percent + '%', RAM: diagnostics.ram.percent + '%',
          'First token': diagnostics.inference.first_token_ms === undefined ? 'No data yet' : diagnostics.inference.first_token_ms + ' ms',
          'Token speed': diagnostics.inference.tokens_per_second === undefined ? 'No data yet' : diagnostics.inference.tokens_per_second + ' tokens/s',
          'Speech recognition': diagnostics.stt_ms === null ? 'No data yet' : diagnostics.stt_ms + ' ms',
          'Voice generation': diagnostics.tts.latency_ms === undefined ? 'No data yet' : diagnostics.tts.latency_ms + ' ms · RTF ' + diagnostics.tts.real_time_factor,
          'Active media jobs': diagnostics.active_media_jobs,
          'Avatar render rate': measuredFps === undefined ? 'No data yet' : measuredFps + ' FPS',
          'Recording end to first audio': voiceTurnMs === undefined ? 'No data yet' : voiceTurnMs + ' ms',
          'Send to first audio': firstAudioMs === undefined ? 'No data yet' : firstAudioMs + ' ms',
          Python: diagnostics.python,
        }).map(([label, value]) => <div className="data-row" key={label}><span>{label}</span><span>{value}</span></div>)}
      </>}
      {tab === 'Advanced' && <>
        <div className="form-intro"><h3>Advanced</h3><p>Local paths and the server address in use. The launch script controls the listening port.</p></div>
        {runtime && Object.entries(runtime).map(([field, value]) => <div key={field} className="data-row"><span>{field.replace('_', ' ')}</span><span>{value}</span></div>)}
        <div className="actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            void request<string[]>('/runtime/logs').then(setLogs).catch(issue => setError(String(issue instanceof Error ? issue.message : issue)))
          }}>View recent logs</button>
          <button type="button" className="danger" disabled={busy} onClick={() => setReset(!reset)}>Reset preferences</button>
        </div>
        {logs && <pre className="log-view">{logs.length ? logs.join('\n') : 'No log entries.'}</pre>}
        {reset && <div className="notice field-stack"><p>Restore the default preferences? Your profiles and conversations will stay saved.</p>
          <div className="actions"><button type="button" className="danger" disabled={busy} onClick={() => {
            setBusy(true); setError(''); setMessage('')
            void request<Preferences>('/settings', 'DELETE').then(saved => { setForm(saved); onSave(saved); setReset(false); setMessage('Default preferences restored.') }).catch(issue => setError(String(issue instanceof Error ? issue.message : issue))).finally(() => setBusy(false))
          }}>Restore defaults</button><button type="button" className="secondary" onClick={() => setReset(false)}>Keep preferences</button></div></div>}
      </>}
      <div className="actions">
        {['General', 'Intelligence', 'Audio', 'Avatar', 'Performance'].includes(tab) && <button className="primary" disabled={busy}><Save size={16}/> Save settings</button>}
        {['General','Advanced'].includes(tab) && <>
          <button type="button" className="secondary" onClick={() => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(form, null, 2)], { type: 'application/json' }))
            const link = document.createElement('a'); link.href = url; link.download = 'alteris-settings.json'; link.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
          }}><Download size={15}/> Export</button>
          <label className="secondary import-button"><Upload size={15}/> Import <input type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0]
            if (!file) return
            event.target.value = ''
            void (async () => {
              setError(''); setMessage(''); setBusy(true)
              try {
                const loaded = await request<Preferences>('/settings', 'PUT', JSON.parse(await file.text()))
                setForm(loaded); onSave(loaded); setMessage('Settings imported and saved.')
              } catch (issue) { setError(String(issue instanceof Error ? issue.message : issue)) }
              finally { setBusy(false) }
            })()
          }}/></label>
        </>}
      </div>
    </div>
  </form>
}
