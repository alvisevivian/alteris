import { savedCinematicStage, type CinematicStatus } from './services/api'
import { FaceEditor } from './FaceEditor'
import { ScanPanel } from './ScanPanel'
import { deliveries } from './services/api'
import { Cinematic } from './Cinematic'
import { FaceInspector } from './FaceInspector'
import { useEffect, useRef, useState } from 'react'
import { AudioLines, Camera, Check, ChevronRight, Copy, ImagePlus, Mic, Plus, Trash2, Upload, X } from 'lucide-react'
import { assetURL, request, upload } from './services/api'
import type { Media, Preferences, Profile, ProfileData } from './services/api'
import { Avatar } from './Avatar'
import { record } from './recording'
import type { Recording } from './recording'

const blank: ProfileData = {
  name: '', language: 'en', description: '', personality: '', instructions: '', consent_voice: false, consent_likeness: false,
}
const audioAccept = '.wav,.mp3,.m4a,.flac,.aac,.ogg,.oga,.opus'
const accept = audioAccept + ',.mp4,.mov,.webm,.avi,.mkv,.jpg,.jpeg,.png,.heic,.webp'
const finished = new Set(['ready', 'failed', 'cancelled'])
const byteLabel = (bytes: number) => bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : (bytes / 1024).toFixed(1) + ' KB'
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

type Transfer = { id: string; name: string; loaded: number; total: number; stop: () => void }

export function Studio({ profiles, current, preferences, hostControls, voiceOnly = false, faceOnly = false, onSave, onDelete, onStageSave }: {
  profiles: Profile[]; current: Profile | undefined; preferences: Preferences; hostControls: boolean; voiceOnly?: boolean; faceOnly?: boolean
  onStageSave?: (profile: string, stage: string) => void
  onSave: (item: Profile) => void; onDelete: (id: string) => void
}) {
  const [id, setId] = useState(current?.id ?? '')
  const selected = profiles.find(profile => profile.id === id)
  const [form, setForm] = useState<ProfileData>(selected ?? blank)
  const [section, setSection] = useState<'details' | 'references' | 'voice' | 'avatar'>(faceOnly && current ? 'avatar' : 'details')
  const [jobs, setJobs] = useState<Media[]>([])
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const [recording, setRecording] = useState<Recording>()
  const [transcript, setTranscript] = useState('')
  const [sample, setSample] = useState('Hello. This is my Alteris voice preview.')
  const [delivery, setDelivery] = useState('')
  const [voiceVersion, setVoiceVersion] = useState(selected?.voice_preview_at ?? '')
  const [voiceWorking, setVoiceWorking] = useState(false)
  const [assets, setAssets] = useState<{ id: string; created_ms: number }[]>([])
  const [cinematic, setCinematic] = useState<CinematicStatus>()
  const [cinematicStage, setCinematicStage] = useState("")
  const [previewUnreal, setPreviewUnreal] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setCinematic(undefined); setPreviewUnreal(false)
    if (faceOnly && section === 'avatar' && selected?.consent_likeness) {
      void request<CinematicStatus>('/profiles/' + id + '/cinematic', 'GET', undefined, controller.signal)
        .then(status => {
          if (!controller.signal.aborted) {
            setCinematic(status)
            setCinematicStage(savedCinematicStage(id, status.stages ?? []))
          }
        }).catch(e => { if (!controller.signal.aborted) setCinematic({ configured: false, detail: e.message }) })
    }
    return () => controller.abort()
  }, [faceOnly, section, id, selected?.consent_likeness])
  const [deleteAsset, setDeleteAsset] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setAssets([]); setDeleteAsset(false)
    if (section === 'avatar' && selected?.consent_likeness) {
      void request<typeof assets>('/profiles/' + id + '/face-assets', 'GET', undefined, controller.signal)
        .then(setAssets).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    }
    return () => controller.abort()
  }, [section, id, selected?.avatar_mesh_id, selected?.consent_likeness])
  const [avatarDemo, setAvatarDemo] = useState(false)
  const [clock, setClock] = useState(Date.now())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const activeUploads = useRef(new Map<string, () => void>())
  const activeRecording = useRef<Recording | undefined>(undefined)
  const isMounted = useRef(true)
  const mediaPath = '/profiles/' + id + '/media'

  useEffect(() => {
    isMounted.current = true
    const uploads = activeUploads.current
    return () => {
      isMounted.current = false
      uploads.forEach(abort => abort())
      activeRecording.current?.cancel()
    }
  }, [])

  useEffect(() => {
    if (!id) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const updated = await request<Media[]>(mediaPath)
        if (alive) setJobs(updated)
      } catch (issue) {
        if (alive) setError(errorText(issue))
      } finally {
        if (alive) timer = setTimeout(poll, 1200)
      }
    }
    void poll()
    const ticker = setInterval(() => setClock(Date.now()), 1000)
    return () => {
      alive = false
      clearTimeout(timer)
      clearInterval(ticker)
    }
  }, [id, mediaPath])

  useEffect(() => {
    if (!selected?.voice_media_id) { setTranscript(''); return }
    setTranscript(selected.voice_transcript ?? '')
  }, [selected?.voice_media_id, selected?.voice_transcript])

  function choose(profile?: Profile) {
    activeUploads.current.forEach(abort => abort())
    activeRecording.current?.cancel()
    activeRecording.current = undefined
    setRecording(undefined)
    setId(profile?.id ?? '')
    setForm(profile ?? blank)
    setJobs([])
    setSection(faceOnly && profile ? 'avatar' : 'details')
    setError('')
    setNotice('')
    setVoiceVersion(profile?.voice_preview_at ?? '')
    setConfirmDelete(false)
  }

  async function action(run: () => Promise<void>) {
    setError('')
    setNotice('')
    setBusy(true)
    try { await run() }
    catch (issue) { setError(errorText(issue)) }
    finally { setBusy(false) }
  }

  function sendFiles(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      if (voiceOnly && !/\.(wav|mp3|m4a|flac|aac|ogg|oga|opus|mp4|mov|webm|avi|mkv)$/i.test(file.name)) {
        setError('Choose an audio recording or a video containing the authorized speaker.')
        continue
      }
      const transfer = crypto.randomUUID()
      const op = upload(id, file, (loaded, total) => setTransfers(items => items.map(item =>
        item.id === transfer ? { ...item, loaded, total } : item)))
      activeUploads.current.set(transfer, op.abort)
      setTransfers(items => [...items, { id: transfer, name: file.name, loaded: 0, total: 0, stop: op.abort }])
      void op.result.then(item => {
        if (isMounted.current) setJobs(items => [item, ...items.filter(job => job.id !== item.id)])
      }).catch(issue => {
        if (issue.name !== 'AbortError' && isMounted.current) setError(errorText(issue))
      }).finally(() => {
        activeUploads.current.delete(transfer)
        if (isMounted.current) setTransfers(items => items.filter(item => item.id !== transfer))
      })
    }
  }

  async function startCapture(video: boolean) {
    const capture = await record(preferences, video, file => {
      activeRecording.current = undefined
      setRecording(undefined)
      sendFiles([file])
    })
    if (!isMounted.current) { capture.cancel(); return }
    activeRecording.current = capture
    setRecording(capture)
  }

  return <div className="studio-layout">
    <aside className="studio-nav">
      <button className="secondary full" onClick={() => choose()} disabled={busy || voiceWorking}><Plus size={16}/> New profile</button>
      {profiles.map(item => <button key={item.id} className={id === item.id ? 'current' : ''} disabled={busy || voiceWorking} onClick={() => choose(item)}>
        <span className="small-avatar">{item.avatar_media_id ? <img alt="" src={assetURL(item.id, item.avatar_media_id)}/> : item.name.slice(0, 1)}</span>
        {item.name}<ChevronRight size={14}/>
      </button>)}
    </aside>
    <div className="studio-body">
      <nav className="tabs" aria-label="Profile setup">
        <button aria-pressed={section === 'details'} onClick={() => setSection('details')}>Profile</button>
        <button aria-pressed={section === 'references'} disabled={!id} onClick={() => setSection('references')}>References</button>
        {!faceOnly && <button aria-pressed={section === 'voice'} disabled={!id} onClick={() => setSection('voice')}>Voice</button>}
        {!voiceOnly && <button aria-pressed={section === 'avatar'} disabled={!id} onClick={() => setSection('avatar')}>Avatar</button>}
      </nav>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {section === 'details' && <form className="field-stack" onSubmit={event => {
        event.preventDefault()
        void action(async () => {
          const saved = await request<Profile>(id ? '/profiles/' + id : '/profiles', id ? 'PUT' : 'POST', form)
          onSave(saved)
          setId(saved.id)
          setForm(saved)
          setNotice('Profile saved.')
          if (!id) setSection('references')
        })
      }}>
        <div className="form-intro"><h3>{id ? 'Edit profile' : 'Create a profile'}</h3>
          <p>Define how Alteris should introduce itself and respond. Add authorized media after saving.</p></div>
        <div className="field-grid">
          <label>Name <input required maxLength={100} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label>
          <label>Preferred language <select value={form.language} onChange={event => setForm({ ...form, language: event.target.value })}>
            {!['en','it','fr','de','es','pt','zh','ja','ko','ru'].includes(form.language) && <option>{form.language}</option>}
            {Object.entries({ en: 'English', it: 'Italian', fr: 'French', de: 'German', es: 'Spanish', pt: 'Portuguese',
              zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian' }).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
          </select></label>
        </div>
        <label>Description <textarea rows={2} maxLength={1200} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })}/></label>
        <label>Personality and speaking style <textarea rows={2} maxLength={4000} value={form.personality} onChange={event => setForm({ ...form, personality: event.target.value })}/></label>
        <label>System instructions <textarea rows={3} maxLength={8000} value={form.instructions} onChange={event => setForm({ ...form, instructions: event.target.value })}/></label>
        <fieldset><legend>Consent records</legend>
          <label className="check"><input type="checkbox" checked={Boolean(form.consent_voice)} onChange={event => setForm({ ...form, consent_voice: event.target.checked })}/> I have the speaker’s permission to clone their voice.</label>
          {!voiceOnly && <label className="check"><input type="checkbox" checked={Boolean(form.consent_likeness)} onChange={event => setForm({ ...form, consent_likeness: event.target.checked })}/> I have permission to reproduce the person’s likeness.</label>}
          {selected?.voice_consent_at && <small>Voice consent recorded {new Date(selected.voice_consent_at).toLocaleString()}.</small>}
          {!voiceOnly && selected?.face_consent_at && <small>Likeness consent recorded {new Date(selected.face_consent_at).toLocaleString()}.</small>}
        </fieldset>
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}><Check size={16}/> {id ? 'Save profile' : 'Save and add references'}</button>
          {id && <button type="button" className="secondary" disabled={busy} onClick={() => void action(async () => {
            const duplicate = await request<Profile>('/profiles/' + id + '/duplicate', 'POST')
            onSave(duplicate); choose(duplicate)
            setNotice('Profile text copied. Add fresh consent and references for this copy.')
          })}><Copy size={15}/> Duplicate</button>}
          {id && hostControls && <button type="button" className="danger" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 size={15}/> Delete</button>}
        </div>
        {confirmDelete && <div className="notice"><p>Delete this profile, its media, and its conversations permanently?</p>
          <div className="actions"><button type="button" className="danger" disabled={busy} onClick={() => void action(async () => {
            await request('/profiles/' + id, 'DELETE'); onDelete(id); choose()
          })}>Delete profile permanently</button><button type="button" className="secondary" onClick={() => setConfirmDelete(false)}>Keep profile</button></div>
        </div>}
      </form>}
      {section === 'references' && <div className="field-stack">
        <div className="form-intro"><h3>{voiceOnly ? 'Voice references' : 'Media references'}</h3><p>{voiceOnly ? 'Upload or record clear speech from an approved speaker.' : 'Upload an image, voice sample, or a single video with a clear face and voice.'}</p></div>
        <div className={'drop-zone ' + (drag ? 'drag' : '')} onDragOver={event => { event.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)} onDrop={event => { event.preventDefault(); setDrag(false); sendFiles(event.dataTransfer.files) }}>
          <Upload size={23}/><strong>Drop files here</strong><small>{voiceOnly ? 'Audio or video files' : 'Audio, image or video'} · Up to {hostControls ? '250' : '48'} MB each</small>
          <button className="secondary" onClick={() => fileInput.current?.click()}>Browse files</button>
          <input ref={fileInput} hidden multiple type="file" accept={voiceOnly ? audioAccept + ',.mp4,.mov,.webm,.avi,.mkv' : accept} onChange={event => {
            if (event.target.files) sendFiles(event.target.files)
            event.target.value = ''
          }}/>
        </div>
        <div className="actions">
          {recording ? <button className="danger" onClick={() => recording.stop()}>Stop and upload recording</button> : <>
            <button className="secondary" disabled={busy} onClick={() => void action(() => startCapture(false))}><Mic size={16}/> Record audio</button>
            {!voiceOnly && <button className="secondary" disabled={busy} onClick={() => void action(() => startCapture(true))}><Camera size={16}/> Record video</button>}
          </>}
        </div>
        {recording?.stream.getVideoTracks().length ? <video className="recording-preview" autoPlay muted playsInline ref={element => { if (element) element.srcObject = recording.stream }}/> : null}
        {transfers.map(transfer => <div className="job" key={transfer.id}>
          <div className="job-head"><strong>{transfer.name}</strong><button className="icon" aria-label={'Cancel upload ' + transfer.name} onClick={transfer.stop}><X size={15}/></button></div>
          <progress aria-label={'Upload progress for ' + transfer.name} max={transfer.total || 1} value={transfer.total ? transfer.loaded : undefined}/>
          <small>{byteLabel(transfer.loaded)}{transfer.total > 0 && ' of ' + byteLabel(transfer.total) + ' · ' + Math.floor(100 * transfer.loaded / transfer.total) + '%'}</small>
        </div>)}
        {jobs.filter(job => !voiceOnly || job.kind === 'audio' || job.details.audio).map(job => <div className="job" key={job.id}>
          <div className="job-head"><strong>{job.filename}</strong><span className="status-tag">{job.stage}</span></div>
          <small>{byteLabel(job.bytes)} · {Math.max(0, Math.round(((job.ended ? Date.parse(job.ended) : clock) - Date.parse(job.started ?? job.submitted)) / 1000))}s</small>
          {job.error && <p className="error">{job.error}</p>}
          {!finished.has(job.stage) && <button className="secondary" onClick={() => void action(() => request(mediaPath + '/' + job.id + '/cancel', 'POST'))}>Cancel processing</button>}
          {['cancelled', 'failed'].includes(job.stage) && <button className="secondary" onClick={() => void action(() => request(mediaPath + '/' + job.id + '/retry', 'POST'))}>Retry processing</button>}
          {job.stage === 'ready' && job.details.audio && <div className="field-stack compact">
            <audio controls preload="metadata" src={assetURL(id, job.id + '/reference.wav')}/>
            <small>{job.details.audio.duration_seconds}s · Peak {job.details.audio.peak_dbfs} dBFS · {job.details.audio.clipped_percent}% clipped</small>
            <p>{job.details.audio.transcript || job.details.audio.transcription_warning}</p>
            <button className="secondary" disabled={busy || !selected?.consent_voice || selected.voice_media_id === job.id} onClick={() => void action(async () => {
              onSave(await request<Profile>(mediaPath + '/' + job.id + '/selection', 'PUT', { purpose: 'voice' }))
              setVoiceVersion('')
              setNotice('Voice reference selected.')
            })}><AudioLines size={16}/> {selected?.voice_media_id === job.id ? 'Voice reference selected' : 'Use as voice reference'}</button>
          </div>}
          {!voiceOnly && job.stage === 'ready' && !!job.details.frames?.length && <div className="frame-grid">
            {job.details.frames.map(frame => <div key={frame}>
              <img src={assetURL(id, job.id + '/' + frame)} alt="Prepared reference frame"/>
              <small>{job.details.frame_quality?.[frame]?.width} × {job.details.frame_quality?.[frame]?.height} · Light {job.details.frame_quality?.[frame]?.brightness}/255{job.details.frame_quality?.[frame]?.face_visibility != null && ' · Face ' + Math.round(job.details.frame_quality[frame].face_visibility! * 100) + '%'}</small>
              {(['picture', 'face'] as const).map(purpose => {
                const picked = (purpose === 'picture' ? selected?.avatar_media_id : selected?.face_media_id) === job.id + '/' + frame
                return <button key={purpose} title={purpose === 'face' && !selected?.consent_likeness ? 'Record likeness consent in Profile first' : undefined}
                  className="secondary" disabled={busy || picked || (purpose === 'face' && !selected?.consent_likeness)}
                  onClick={() => void action(async () => {
                    onSave(await request<Profile>(mediaPath + '/' + job.id + '/selection', 'PUT', { purpose, frame }))
                    setNotice(purpose === 'picture' ? 'Profile picture saved.' : 'Face reference selected.')
                  })}><ImagePlus size={14}/> {picked ? 'Selected' : purpose === 'picture' ? 'Profile picture' : 'Face reference'}</button>
              })}
            </div>)}
          </div>}
        </div>)}
      </div>}
      {section === 'avatar' && <div className="field-stack">
        <div className="form-intro"><h3>Avatar reconstruction</h3><p>Create a textured facial mesh for front-facing animation. Use a clear reference with one face.</p></div>
        {faceOnly && hostControls && selected?.consent_likeness && <ScanPanel key={id} profile={id} media={jobs}/>}
        {cinematic && <section><h3>Cinematic · Unreal Engine</h3>
          {cinematic.configured ? <>
            {(cinematic.stages?.length ?? 0) > 1 && <label>Unreal character stage <select value={cinematicStage} onChange={event => {
              setCinematicStage(event.target.value)
              localStorage.setItem('alteris:cinematic-stage:' + id, event.target.value)
              onStageSave?.(id, event.target.value)
            }}>{cinematic.stages?.map(stage => <option value={stage.path} key={stage.path}>{stage.name}</option>)}</select></label>}
            <button className="secondary" onClick={() => setPreviewUnreal(v => !v)}>{previewUnreal ? 'Close Unreal preview' : 'Preview cooked stage'}</button>
            {previewUnreal && <div className={selected?.face_media_id ? "face-comparison" : undefined}>
              {selected?.face_media_id && <img src={assetURL(id, selected.face_media_id)} alt="Selected face reference"/>}
              <Cinematic key={id} profile={id} stage={cinematicStage} inspect/>
            </div>}</> : <small>{cinematic.detail}</small>}
        </section>}
        {assets.length > 0 && <label>Saved Standard faces <select value={selected?.avatar_mesh_id ?? ''} disabled={busy}
          onChange={event => { const asset = event.target.value; void action(async () => onSave(await request<Profile>('/profiles/' + id + '/face-assets/' + asset, 'PUT'))) }}>
          <option value="" disabled>Choose a saved face</option>
          {assets.map(asset => <option key={asset.id} value={asset.id}>{new Date(asset.created_ms).toLocaleString()} · {asset.id.slice(0, 8)}</option>)}
        </select></label>}
        {!selected?.face_media_id || !selected.consent_likeness ? <p className="notice">Record likeness consent and select a face in References.</p> : <>
          {selected.avatar_mesh_id && faceOnly && <FaceEditor key={selected.avatar_mesh_id} profile={selected} version={selected.avatar_mesh_id} settings={preferences} demo={avatarDemo} onSave={onSave}/>}
          {selected.avatar_mesh_id && !faceOnly && <div className="avatar-preview"><Avatar profile={id} version={selected.avatar_mesh_id} demo={avatarDemo} expression={preferences.expression_intensity} reduced={preferences.reduced_motion} fps={preferences.avatar_fps || 30}
            brightness={preferences.avatar_brightness} resolution={preferences.avatar_resolution} head={preferences.head_motion} eyes={preferences.eye_motion} blink={preferences.blinking}/></div>}
          {selected.avatar_mesh_id && <FaceInspector profile={id} version={selected.avatar_mesh_id}/>}
          <div className="actions">
            {hostControls && selected.avatar_mesh_id && <button className="danger" disabled={busy} onClick={() => {
              if (!deleteAsset) { setDeleteAsset(true); return }
              void action(async () => onSave(await request<Profile>('/profiles/' + id + '/face-assets/' + selected.avatar_mesh_id, 'DELETE')))
            }}>{deleteAsset ? 'Confirm deletion of selected face' : 'Delete selected face'}</button>}
            <button className="primary" disabled={busy} onClick={() => void action(async () => {
              const result = await request<Profile>('/profiles/' + id + '/avatar', 'POST')
              onSave(result); setNotice('Facial mesh generated. Check the motion before approval.')
            })}>{busy ? 'Reconstructing face…' : selected.avatar_mesh_id ? 'Regenerate avatar' : 'Generate avatar'}</button>
            {selected.avatar_mesh_id && <>
              <button className="secondary" aria-pressed={avatarDemo} onClick={() => setAvatarDemo(!avatarDemo)}>Preview movement</button>
              <button className="secondary" disabled={busy || selected.face_approved} onClick={() => void action(async () => {
                onSave(await request<Profile>('/profiles/' + id + '/avatar-approval', 'POST'))
                setNotice('Avatar approved for Standard avatar calls.')
              })}>{selected.face_approved ? 'Approved' : 'Approve avatar'}</button>
            </>}
          </div>
        </>}
      </div>}
      {section === 'voice' && <div className="field-stack">
        <div className="form-intro"><h3>Voice preview</h3><p>Listen to a local Qwen3-TTS sample before approving this voice for conversation.</p></div>
        {!selected?.voice_media_id ? <p className="notice">Add authorized audio and select it as the voice reference in References.</p> : <>
          <label>Delivery in this recording <select value={delivery} onChange={event => setDelivery(event.target.value)}>
            <option value="">Default reference only</option>
            {deliveries.map(style => <option key={style}>{style}</option>)}
          </select></label>
          <small>Approve distinct recordings of the same speaker to make those deliveries available in Voice Studio.</small>
          <label>Reference transcript <textarea maxLength={4000} rows={3} value={transcript} onChange={event => setTranscript(event.target.value)}/></label>
          <label>Preview text <textarea maxLength={600} rows={2} value={sample} onChange={event => setSample(event.target.value)}/></label>
          <div className="actions"><button className="primary" disabled={busy || voiceWorking || !sample.trim()} onClick={() => {
            setVoiceWorking(true)
            void action(async () => {
              const metrics = await request<{ latency_ms: number; audio_seconds: number; previewed_at: string }>('/profiles/' + id + '/voice-preview', 'POST', { text: sample, transcript })
              setVoiceVersion(metrics.previewed_at)
              onSave({ ...selected, voice_approved: false, voice_approved_at: null, voice_preview_at: metrics.previewed_at, voice_transcript: transcript })
              setNotice('Generated ' + metrics.audio_seconds + 's of audio in ' + (metrics.latency_ms / 1000).toFixed(1) + 's.')
            }).finally(() => setVoiceWorking(false))
          }}>{voiceWorking ? 'Generating on this computer…' : 'Generate preview'}</button>
          <button className="secondary" disabled={busy || voiceWorking || (selected.voice_approved && !delivery) || !voiceVersion} onClick={() => void action(async () => {
            onSave(await request<Profile>('/profiles/' + id + '/voice-approval', 'POST', { delivery: delivery || null }))
            setNotice(delivery ? 'Expressive reference approved for ' + delivery + ' delivery.' : 'Voice approved for conversation.')
            setDelivery('')
          })}><Check size={16}/> {delivery ? 'Approve delivery reference' : selected.voice_approved ? 'Approved' : 'Approve voice'}</button></div>
          {voiceVersion && <audio controls src={assetURL(id, selected.voice_media_id + '/voice-preview.wav?v=' + encodeURIComponent(voiceVersion))}/>}
        </>}
      </div>}
    </div>
  </div>
}
