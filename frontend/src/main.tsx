import { deliveryMotion, mouthShapes, type FaceMotion } from './faceMotion'
import { prepareSpokenText, takeSpeechPart } from './voiceAudio'
import { Cinematic, type CinematicHandle } from './Cinematic'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowUp, AudioLines, ChevronDown, Circle, History, Maximize, Mic, MicOff, Minimize, PanelRight, Phone, PhoneOff,
  Plus, RotateCcw, Settings as SettingsIcon, Square, Trash2, UserRound, Video, VideoOff, Volume2, VolumeX, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { Avatar } from './Avatar'
import { Settings } from './Settings'
import { Studio } from './Studio'
import { VoiceStudio } from './VoiceStudio'
import { assetURL, analyzeLipSync, cloneModelNames, defaultVoiceTuning, savedCinematicStage, savedVoiceTuning, health, request, speech, streamReply } from './services/api'
import type { CinematicStage, CinematicStatus, CloneModel, Health, Message, MouthCue, Preferences, Profile, Thread } from './services/api'
import { record } from './recording'
import type { Recording } from './recording'
import './styles/app.css'

const describe = (error: unknown) => error instanceof Error ? error.message : String(error)
const modes = { text: 'Text-only', voice: 'Voice-only', performance: 'Standard', cinematic: 'Standard (high quality)', unreal: 'Cinematic (Unreal preview)' }

function App() {
  const [preferences, setPreferences] = useState<Preferences>()
  const [sessionMode, setSessionMode] = useState<Preferences['mode']>()
  const [voiceModel, setVoiceModel] = useState<CloneModel>()
  const [voiceModels, setVoiceModels] = useState<Record<string, boolean>>({})
  const [access, setAccess] = useState({ shared: false, host_controls: true })
  const [connection, setConnection] = useState<Health>()
  const [cinematicStages, setCinematicStages] = useState<CinematicStage[]>([])
  const [cinematicStage, setCinematicStage] = useState("")
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [profileId, setProfileId] = useState(() => localStorage.getItem('alteris:profile') ?? '')
  const [threads, setThreads] = useState<Thread[]>([])
  const [thread, setThread] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [inCall, setInCall] = useState(false)
  const [pending, setPending] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [measuredFps, setMeasuredFps] = useState<number>()
  const [firstAudioMs, setFirstAudioMs] = useState<number>()
  const [voiceTurnMs, setVoiceTurnMs] = useState<number>()
  const [speechBlocked, setSpeechBlocked] = useState(false)
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(false)
  const [mic, setMic] = useState<Recording>()
  const [camera, setCamera] = useState<MediaStream>()
  const [capturing, setCapturing] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [panel, setPanel] = useState(true)
  const [history, setHistory] = useState(false)
  const [width, setWidth] = useState(() => Number(localStorage.getItem('alteris:panel-width')) || 376)
  const [fullscreen, setFullscreen] = useState(false)
  const [modal, setModal] = useState<'studio' | 'face' | 'settings'>()
  const [confirmThread, setConfirmThread] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef<AbortController | null>(null)
  const responseAudio = useRef<AbortController | null>(null)
  const player = useRef<HTMLAudioElement>(null)
  const cinematicAudio = useRef<CinematicHandle>(null)
  const mouthCues = useRef<MouthCue[]>([])
  const deliveryPose = useRef<FaceMotion>({})
  const audioContext = useRef<AudioContext | undefined>(undefined)
  const meter = useRef<AnalyserNode | undefined>(undefined)
  const samples = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(512))
  const liveCamera = useRef<MediaStream | undefined>(undefined)
  const liveMic = useRef<Recording | undefined>(undefined)
  const callGeneration = useRef(0)
  const timeline = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const profile = profiles.find(item => item.id === profileId)
  const storedMode = profileId && localStorage.getItem('alteris:mode:' + profileId)
  const profileMode = storedMode && Object.hasOwn(modes, storedMode) ? storedMode as Preferences['mode'] : undefined
  const callMode = sessionMode ?? profileMode ?? preferences?.mode ?? 'text'
  useEffect(() => {
    setSessionMode(undefined)
    setVoiceModel(undefined)
  }, [profileId])
  useEffect(() => {
    if (modal) return
    const controller = new AbortController()
    void request<Record<string, boolean>>('/voice-models', 'GET', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setVoiceModels(result)
    }).catch(() => {})
    return () => controller.abort()
  }, [modal])
  useEffect(() => {
    const controller = new AbortController()
    setCinematicStages([]); setCinematicStage("")
    if (profile?.consent_likeness) {
      void request<CinematicStatus>('/profiles/' + profile.id + '/cinematic', 'GET', undefined, controller.signal)
         .then(result => {
          if (!controller.signal.aborted) {
            setCinematicStages(result.stages ?? [])
            setCinematicStage(savedCinematicStage(profile.id, result.stages ?? []))
          }
        }).catch(() => {})
    }
    return () => controller.abort()
  }, [profile?.id, profile?.consent_likeness])
  const previewRef = useCallback((element: HTMLVideoElement | null) => { if (element && camera) element.srcObject = camera }, [camera])

  useEffect(() => {
    void request<typeof access>('/access').then(setAccess).catch(() => {})
    void Promise.all([request<Preferences>('/settings'), request<Profile[]>('/profiles')]).then(([saved, list]) => {
      setPreferences(saved); setProfiles(list)
      setProfileId(previous => list.some(item => item.id === previous) ? previous : list[0]?.id ?? '')
    }).catch(issue => setError(describe(issue)))
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try { const state = await health(); if (alive) setConnection(state) }
      catch { if (alive) setConnection(undefined) }
      if (alive) timer = setTimeout(poll, 8000)
    }
    void poll()
    return () => {
      alive = false; clearTimeout(timer)
      liveCamera.current?.getTracks().forEach(track => track.stop())
      liveMic.current?.cancel()
      active.current?.abort()
      mouthCues.current = []
    responseAudio.current?.abort()
      void audioContext.current?.close().catch(() => {})
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = preferences?.theme ?? 'system'
    document.documentElement.dataset.reducedMotion = String(preferences?.reduced_motion ?? false)
  }, [preferences])

  useEffect(() => {
    const node = dialog.current
    if (modal && node && !node.open) node.showModal()
  }, [modal])

  useEffect(() => {
    const listener = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', listener)
    return () => document.removeEventListener('fullscreenchange', listener)
  }, [])

  useEffect(() => {
    localStorage.setItem('alteris:profile', profileId)
    setThreads([]); setThread(''); setMessages([]); setConfirmThread(false)
    if (!profileId) return
    const controller = new AbortController()
    void request<Thread[]>('/profiles/' + profileId + '/conversations', 'GET', undefined, controller.signal).then(list => {
      setThreads(list); setThread(list[0]?.id ?? '')
    }).catch(issue => { if (!controller.signal.aborted) setError(describe(issue)) })
    return () => controller.abort()
  }, [profileId])

  useEffect(() => {
    if (!thread) return
    const controller = new AbortController()
    void request<Message[]>('/conversations/' + thread + '/messages', 'GET', undefined, controller.signal).then(list => {
      if (!active.current) setMessages(list)
    }).catch(issue => { if (!controller.signal.aborted) setError(describe(issue)) })
    return () => controller.abort()
  }, [thread])

  useEffect(() => {
    if (timeline.current && pinned.current) timeline.current.scrollTop = timeline.current.scrollHeight
  }, [messages, panel])

  function stopAudio() {
    responseAudio.current?.abort()
    responseAudio.current = null
    player.current?.pause()
    setSpeaking(false)
    setSpeechBlocked(false)
  }

  function stop() {
    active.current?.abort()
    active.current = null
    setPending(false)
    stopAudio()
  }

  function prepareCallAudio() {
    if (!player.current) return
    try {
      if (!audioContext.current) {
        const context = new AudioContext()
        const source = context.createMediaElementSource(player.current)
        const analyser = context.createAnalyser()
        analyser.fftSize = samples.current.length
        source.connect(analyser); analyser.connect(context.destination)
        audioContext.current = context; meter.current = analyser
      }
      const context = audioContext.current as AudioContext & { setSinkId?: (id: string) => Promise<void> }
      if (context.setSinkId) void context.setSinkId(preferences?.output_device ?? '').catch(() => setError('The selected output device is unavailable. Check Audio settings.'))
      else if (preferences?.output_device) setError('This browser uses its default output device.')
      void context.resume().catch(() => {})
    } catch { meter.current = undefined }
  }

  function startCall() {
    setError(''); setInCall(true)
    if (callMode !== 'text') prepareCallAudio()
  }

  function applyPreferences(saved: Preferences) {
    if (saved.mode === 'text') stopAudio()
    setPreferences(saved)
  }

  function changeMode(mode: Preferences['mode']) {
    if (mode === callMode) return
    setError('')
    stopAudio()
    setSessionMode(mode)
    if (inCall && mode !== 'text') prepareCallAudio()
  }

  function endCall() {
    stop()
    callGeneration.current++
    liveMic.current?.cancel(); liveMic.current = undefined; setMic(undefined)
    liveCamera.current?.getTracks().forEach(track => track.stop()); liveCamera.current = undefined; setCamera(undefined)
    setInCall(false)
    setSessionMode(undefined)
    setVoiceModel(undefined)
  }

  function saveProfile(item: Profile) {
    setProfiles(list => list.some(old => old.id === item.id) ? list.map(old => old.id === item.id ? item : old) : [item, ...list])
    if (profileId !== item.id) { endCall(); setProfileId(item.id) }
  }

  async function createThread() {
    if (!profile) throw new Error('Create a profile in Profile Studio first.')
    const result = await request<Thread>('/profiles/' + profile.id + '/conversations', 'POST', {})
    setThreads(list => [result, ...list]); setThread(result.id); setMessages([])
    return result.id
  }

  async function run(prompt: string, regenerate = false, transcriptStartedAt?: number) {
    if (!profile || !preferences || active.current || (!regenerate && !prompt.trim())) return
    const controller = new AbortController()
    active.current = controller
    setPending(true); setError(''); setSpeechBlocked(false)
    const requestStarted = performance.now()
    let played = false
    const markAudio = () => {
      if (played || controller.signal.aborted) return
      played = true
      const now = performance.now()
      setFirstAudioMs(Math.round(now - requestStarted))
      if (transcriptStartedAt !== undefined) setVoiceTurnMs(Math.round(now - transcriptStartedAt))
    }
    let id = thread
    let buffer = ''
    let queue = Promise.resolve()
    let generation = Promise.resolve()
    const preset = savedVoiceTuning(profile.id)
    const voiceTuning = voiceModel ? { ...defaultVoiceTuning, ...preset, model: voiceModel } : preset
    let detectedDelivery: string | undefined
    const play = inCall && callMode !== 'text' && profile.voice_approved
    const audioController = new AbortController()
    const audioSignal = audioController.signal
    if (play) responseAudio.current = audioController
    const enqueue = (value: string) => {
      const phrase = prepareSpokenText(value)
      if (!play || !phrase || audioSignal.aborted) return
      const tuning = voiceTuning && detectedDelivery ? { ...voiceTuning, delivery: detectedDelivery } : voiceTuning
      const pendingAudio = generation.then(async () => {
        const blob = await speech(profile.id, phrase, audioSignal, tuning)
        const analyze = connection?.lip_sync && (showAvatar || callMode === 'unreal')
        const cues = analyze ? analyzeLipSync(blob, profile.language, audioSignal).catch(() => undefined) : undefined
        return { blob, cues }
      })
      generation = pendingAudio.then(() => {}, () => {})
      queue = queue.then(async () => {
        const { blob, cues } = await pendingAudio
        if (audioSignal.aborted || mutedRef.current) return
        setSpeaking(true)
        if (callMode === 'unreal' && await cinematicAudio.current?.playSpeech(blob, audioSignal, markAudio)) return
        if (audioSignal.aborted || mutedRef.current) return
        const audio = player.current
        if (!audio) return
        const url = URL.createObjectURL(blob)
        mouthCues.current = []
        deliveryPose.current = deliveryMotion(tuning?.delivery)
        void cues?.then(result => {
          if (result && !audioSignal.aborted && audio.src === url) mouthCues.current = result.cues
        })
        audio.src = url
        audio.playbackRate = preferences.speech_speed
        audio.volume = preferences.output_volume
        try {
          const ended = new Promise<void>(resolve => {
            const finish = () => {
              audio.removeEventListener('ended', finish)
              audio.removeEventListener('error', finish)
              audioSignal.removeEventListener('abort', finish)
              resolve()
            }
            audio.addEventListener('ended', finish)
            audio.addEventListener('error', finish)
            audioSignal.addEventListener('abort', finish, { once: true })
          })
          try {
            await audio.play()
            markAudio()
          }
          catch { if (!audioSignal.aborted) { setSpeechBlocked(true); await ended }; return }
          await ended
        } finally { URL.revokeObjectURL(url) }
      }).catch(issue => { if (!audioSignal.aborted) setError(describe(issue)) })
    }

    try {
      if (!id) id = await createThread()
      if (controller.signal.aborted) return
      setInput('')
      pinned.current = true
      setMessages(items => {
        const previous = regenerate && items.at(-1)?.role === 'assistant' ? items.slice(0, -1) : items
        return [...previous, ...(!regenerate ? [{ role: 'user' as const, content: prompt }] : []), { role: 'assistant', content: '' }]
      })
      let full = ''
      await streamReply(id, { prompt, regenerate, auto_delivery: play && voiceTuning?.auto_delivery }, controller.signal, event => {
        if (event.type === 'delivery') detectedDelivery = event.delivery
        if (event.type !== 'token' || !event.text || controller.signal.aborted) return
        full += event.text
        setMessages(items => [...items.slice(0, -1), { role: 'assistant', content: full }])
        if (!play || audioSignal.aborted) return
        buffer += event.text
        let next = takeSpeechPart(buffer)
        while (next) { enqueue(next.part); buffer = next.rest; next = takeSpeechPart(buffer) }
      })
      enqueue(buffer)
    } catch (issue) {
      if (!controller.signal.aborted) setError(describe(issue))
    } finally {
      if (active.current === controller) {
        setPending(false)
        if (id) {
          const [messagesResult, listResult] = await Promise.allSettled([
            request<Message[]>('/conversations/' + id + '/messages'),
            request<Thread[]>('/profiles/' + profile.id + '/conversations'),
          ])
          if (active.current === controller) {
            if (messagesResult.status === 'fulfilled') setMessages(messagesResult.value)
            if (listResult.status === 'fulfilled') setThreads(listResult.value)
          }
        }
        await queue
        if (active.current === controller) {
          setSpeaking(false); setSpeechBlocked(false); active.current = null
          if (responseAudio.current === audioController) responseAudio.current = null
        }
      }
    }
  }

  async function toggleMic() {
    if (!preferences) return
    if (mic) { mic.stop(); return }
    stop()
    setCapturing(true); setError('')
    const generation = callGeneration.current
    try {
      const capture = await record(preferences, false, file => {
        if (generation !== callGeneration.current) return
        liveMic.current = undefined; setMic(undefined); setTranscribing(true)
        const capturedAt = performance.now()
        const form = new FormData(); form.append('file', file)
        void request<{ text: string }>('/transcribe', 'POST', form).then(result => {
          if (generation !== callGeneration.current) return
          if (!result.text.trim()) throw new Error('No speech was detected. Try speaking closer to the microphone.')
          if (preferences.allow_auto_send) void run(result.text, false, capturedAt)
          else { setPanel(true); setInput(result.text) }
        }).catch(issue => { if (generation === callGeneration.current) setError(describe(issue)) }).finally(() => setTranscribing(false))
      }, preferences.automatic_speech_detection)
      if (generation !== callGeneration.current) capture.cancel()
      else { liveMic.current = capture; setMic(capture) }
    } catch (issue) { setError(describe(issue)) }
    finally { setCapturing(false) }
  }

  async function toggleCamera() {
    if (!preferences) return
    if (camera) { camera.getTracks().forEach(track => track.stop()); liveCamera.current = undefined; setCamera(undefined); return }
    setError(''); setCapturing(true)
    const generation = callGeneration.current
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: preferences.camera ? { deviceId: { exact: preferences.camera } } : true })
      if (generation !== callGeneration.current) stream.getTracks().forEach(track => track.stop())
      else { liveCamera.current = stream; setCamera(stream) }
    } catch (issue) { setError(describe(issue)) }
    finally { setCapturing(false) }
  }

  function changeWidth(value: number) {
    setWidth(value); localStorage.setItem('alteris:panel-width', String(value))
  }

  function newConversation() {
    stop(); pinned.current = true
    void createThread().catch(issue => setError(describe(issue)))
  }

  function speechMotion(): FaceMotion {
    if (!player.current || player.current.paused || player.current.ended || mutedRef.current) return {}
    if (mouthCues.current.length && player.current) {
      const time = player.current.currentTime
      const cue = mouthCues.current.find(item => item.start <= time && time < item.end)
      if (cue) return { ...deliveryPose.current, ...mouthShapes[cue.value], jaw: mouthShapes[cue.value]?.jaw ?? 0 }
    }
    if (!meter.current) return deliveryPose.current
    meter.current.getByteTimeDomainData(samples.current)
    let sum = 0
    for (const sample of samples.current) sum += ((sample - 128) / 128) ** 2
    return { ...deliveryPose.current, jaw: Math.min(1, Math.sqrt(sum / samples.current.length) * 7) }
  }

  const status = transcribing ? 'Transcribing' : mic ? 'Listening' : speaking ? 'Speaking' : pending ? 'Generating'
    : inCall ? 'In session' : 'Ready when you are'
  const mode = modes[callMode]
  const showAvatar = Boolean(inCall && profile?.face_approved && profile.avatar_mesh_id && ['cinematic', 'performance'].includes(callMode))
  const title = threads.find(item => item.id === thread)?.title ?? 'Conversation'
  return <>
    <main className="shell">
      <header className="topbar">
        <a className="wordmark" href="./" aria-label="Alteris home">alteris<span>.</span></a>
        <span className="top-divider"/>
        <div className="desktop-brand">Personal workspace</div>
        <div className="top-right">
          <span className="connection"><Circle size={7} fill="currentColor" className={connection?.llm.ready ? 'online' : 'offline'}/>
            <span>{connection?.llm.ready ? 'Local engine online' : connection ? 'Model unavailable' : 'Connecting'}</span>
          </span>
          <button className="secondary studio-link voice-nav" aria-label="Face Studio" disabled={!preferences} onClick={() => setModal('face')}><UserRound size={17}/> <span>Face Studio</span></button>
          <a className="secondary studio-link voice-nav" href="/voice-studio" aria-label="Voice Studio"><AudioLines size={17}/> <span>Voice Studio</span></a>
          <button className="secondary studio-button" onClick={() => setModal('studio')} disabled={!preferences}><UserRound size={15}/> <span>Profile Studio</span></button>
          <button className="icon settings-button" aria-label="Settings" onClick={() => setModal('settings')} disabled={!preferences}><SettingsIcon size={18}/></button>
        </div>
      </header>
      <div className="workspace">
        {access.shared && <p className="notice shared-notice">Shared workspace. Profile information, media, conversations and app preferences are visible to everyone who signs in. Only upload material approved for sharing.</p>}
        <div className="session-head">
          <div className="session-person">
            <span className="person-avatar">{profile?.avatar_media_id ? <img alt="" src={assetURL(profile.id, profile.avatar_media_id)}/> : <UserRound size={19}/>}</span>
            <div><h1>{profile?.name ?? 'Your session'}</h1><p>{profile?.description || 'Local AI workspace'}</p></div>
          </div>
          <div className="session-options">
            {profiles.length > 0 && <select aria-label="Active profile" value={profileId} onChange={event => {
              endCall(); setProfileId(event.target.value); setError('')
            }}>{profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>}
            <button className={'icon ' + (panel ? 'selected' : '')} aria-label={panel ? 'Hide conversation panel' : 'Show conversation panel'}
              aria-expanded={panel} onClick={() => setPanel(!panel)}><PanelRight size={18}/></button>
          </div>
        </div>
        <div className={'session-grid ' + (panel ? 'with-panel' : '')} style={{ '--conversation-width': width + 'px' } as React.CSSProperties}>
          <div className="video-area">
            <section className="stage" aria-label="Call surface">
              <div className="stage-top"><label className="stage-pill stage-mode">
                <span aria-hidden="true"><Circle size={6} fill="currentColor"/>{mode}<ChevronDown size={13}/></span>
                <select aria-label="Experience mode" value={callMode} disabled={!preferences}
                  onChange={event => void changeMode(event.target.value as Preferences['mode'])}>
                  {Object.entries(modes).map(([value, name]) => <option key={value} value={value} disabled={value === 'unreal' && !cinematicStages.length}>{name}</option>)}
                </select>
              </label>
                <button className="icon stage-icon" aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => {
                  const call = fullscreen ? document.exitFullscreen() : document.querySelector('.video-area')?.requestFullscreen()
                  if (!call) setError('Full screen is unavailable in this browser.')
                  else void call.catch(issue => setError(describe(issue)))
                }}>{fullscreen ? <Minimize size={17}/> : <Maximize size={17}/>}</button></div>
              {profile && !inCall && <div className="session-engine-options">
                {callMode !== 'text' && profile.voice_approved && Object.values(voiceModels).some(Boolean) &&
                  <label>Speech model <select value={voiceModel ?? ''} onChange={event => {
                    setVoiceModel((event.target.value || undefined) as CloneModel | undefined)
                  }}>
                    <option value="">Profile default</option>
                    {Object.entries(cloneModelNames).map(([id, name]) =>
                      <option key={id} value={id} disabled={!voiceModels[id]}>{name}</option>)}
                  </select></label>}
                {sessionMode && sessionMode !== profileMode && <button className="secondary" onClick={() => {
                  localStorage.setItem('alteris:mode:' + profile.id, sessionMode)
                  setSessionMode(undefined)
                }}>Save mode for this profile</button>}
              </div>}
              {callMode === 'unreal' && !inCall && cinematicStages.length > 1 && <label className="cinematic-stage">Unreal character stage <select value={cinematicStage} onChange={event => setCinematicStage(event.target.value)}>
                {cinematicStages.map(stage => <option key={stage.path} value={stage.path}>{stage.name}</option>)}
              </select></label>}
              {inCall && profile && callMode === 'unreal' ? <Cinematic key={profile.id} profile={profile.id} stage={cinematicStage} pose={speechMotion} muted={muted} audioHandle={cinematicAudio} onFps={setMeasuredFps}/> : showAvatar && profile?.avatar_mesh_id ? <Avatar profile={profile.id} version={profile.avatar_mesh_id}
                fps={preferences?.avatar_fps || (callMode === 'cinematic' ? 60 : 30)} reduced={preferences?.reduced_motion}
                expression={preferences?.expression_intensity} brightness={preferences?.avatar_brightness} resolution={preferences?.avatar_resolution}
                head={preferences?.head_motion} eyes={preferences?.eye_motion} blink={preferences?.blinking} onFps={setMeasuredFps} pose={speechMotion}/>: <div className="stage-center">
                <div className={'signal ' + (speaking || pending || mic ? 'active' : '')} aria-hidden="true">
                  {[12, 21, 33, 48, 65, 87, 67, 51, 37, 22, 12].map((height, index) => <i key={index} style={{ height, animationDelay: index * -65 + 'ms' }}/>)}
                </div>
                <h2>{inCall ? status : profile ? 'Start a session' : 'Set up your first profile'}</h2>
                <p>{!profile ? 'Set a name and instructions, then add authorized references.' : inCall && callMode !== 'text' && !profile.voice_approved
                  ? 'Approve a generated voice in Profile Studio to hear responses.' : !inCall ? 'Start a call for audio controls, or send a message.' : 'Your conversation is processed on this computer.'}</p>
                {!profile && <button className="stage-action" disabled={!preferences} onClick={() => setModal('studio')}>Open Profile Studio <ArrowUp size={15}/></button>}
              </div>}
              {camera && <video aria-label="Local camera preview" className="self-view" muted playsInline autoPlay ref={previewRef}/>}
              <div className="stage-bottom"><span>ALTERIS SESSION</span><span>{inCall ? 'IN CALL' : 'STANDBY'}</span></div>
            </section>
            <div className="call-controls" aria-label="Call controls">
              <span className="call-indicator" role="status"><Circle size={7} fill="currentColor"/>{status}</span>
              <div className="control-group">
                <button className={'icon control ' + (mic ? 'selected' : '')} aria-label={mic ? 'Stop microphone recording' : 'Record from microphone'} title={mic ? 'Stop recording' : 'Record from microphone'}
                  disabled={!inCall || capturing || transcribing || !connection?.speech_recognition} onClick={() => void toggleMic()}>{mic ? <Mic size={19}/> : <MicOff size={19}/>}</button>
                <button className={'icon control ' + (camera ? 'selected' : '')} aria-label={camera ? 'Turn camera off' : 'Turn camera on'} disabled={!inCall || capturing}
                  onClick={() => void toggleCamera()}>{camera ? <Video size={19}/> : <VideoOff size={19}/>}</button>
                <button className="icon control" aria-label={muted ? 'Unmute playback' : 'Mute playback'} disabled={!inCall} onClick={() => {
                  mutedRef.current = !muted; setMuted(!muted); if (player.current) player.current.muted = !muted
                }}>{muted ? <VolumeX size={19}/> : <Volume2 size={19}/>}</button>
                <button className={inCall ? 'hang-up' : 'primary start-call'} disabled={!profile} onClick={() => inCall ? endCall() : startCall()}>
                  {inCall ? <PhoneOff size={18}/> : <Phone size={17}/>}<span>{inCall ? 'End call' : 'Start call'}</span></button>
              </div>
              <button className="icon history-toggle" aria-label="Conversation history" onClick={() => { setPanel(true); setHistory(!history) }} aria-pressed={history}><History size={18}/></button>
            </div>
          </div>
          {panel && <section className="conversation" aria-label="Conversation">
            <div className="conversation-head"><div><h2>Conversation</h2><p>{title === 'Conversation' ? profile?.name ?? 'No profile selected' : title}</p></div>
              <div className="conversation-actions">
                <button className={'icon ' + (history ? 'selected' : '')} aria-label="Toggle conversation history" aria-expanded={history} onClick={() => setHistory(!history)}><History size={17}/></button>
                <button className="icon" aria-label="New conversation" disabled={!profile || pending} onClick={newConversation}><Plus size={19}/></button>
              </div>
            </div>
            {history && <div className="history-list">
              {threads.length === 0 && <p>No saved conversations yet.</p>}
              {threads.map(item => <div key={item.id}>
                <button className={thread === item.id ? 'current' : ''} onClick={() => {
                  if (thread !== item.id) { stop(); setThread(item.id); setMessages([]) }
                  setConfirmThread(false); setHistory(false)
                }}>{item.title}</button>
              </div>)}
              {thread && access.host_controls && <button className="danger" onClick={() => setConfirmThread(!confirmThread)}><Trash2 size={14}/> Delete current conversation</button>}
              {confirmThread && <button className="danger" onClick={() => {
                const id = thread
                stop()
                void request('/conversations/' + id, 'DELETE').then(() => {
                  setThreads(items => items.filter(item => item.id !== id)); setThread(''); setMessages([]); setConfirmThread(false)
                }).catch(issue => setError(describe(issue)))
              }}>Confirm deletion</button>}
            </div>}
            <div className="messages" ref={timeline} role="log" aria-live="polite" onScroll={event => {
              const view = event.currentTarget; pinned.current = view.scrollHeight - view.scrollTop - view.clientHeight < 60
            }}>
              {!messages.length && <div className="empty-conversation"><AudioLines size={22}/><h3>No messages yet</h3>
                <p>{profile ? 'Start with a question or use the microphone during a call.' : 'Create a profile to begin a conversation.'}</p></div>}
              {messages.map((message, index) => <article className={'message ' + message.role} key={message.id ?? index}>
                <span>{message.role === 'user' ? 'You' : profile?.name ?? 'Alteris'}</span>
                {message.content ? <ReactMarkdown components={{ img: ({ alt }) => <span>{alt || 'Image reference'}</span> }}>{message.content}</ReactMarkdown> : <p>Thinking…</p>}
              </article>)}
            </div>
            {!pinned.current && <button className="icon jump-latest" title="Scroll to latest message" onClick={() => {
              if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight
            }}><ArrowDown size={16}/></button>}
            <form className="composer" onSubmit={event => { event.preventDefault(); void run(input) }}>
              <textarea rows={2} placeholder="Message your profile…" aria-label="Message" value={input} disabled={!profile}
                onChange={event => setInput(event.target.value)} onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(input) }
                }}/>
              <div className="composer-foot">
                <button type="button" className="icon" aria-label="Regenerate latest response" title="Regenerate latest response"
                  disabled={pending || speaking || !messages.some(item => item.role === 'user')} onClick={() => void run('', true)}><RotateCcw size={15}/></button>
                {pending || speaking ? <button type="button" className="primary send" aria-label="Stop response" onClick={() => {
                  stop()
                  if (thread) void request<Message[]>('/conversations/' + thread + '/messages').then(list => { if (!active.current) setMessages(list) }).catch(() => {})
                }}><Square size={15}/></button> : <button className="primary send" aria-label="Send message" disabled={!input.trim() || !profile}><ArrowUp size={18}/></button>}
              </div>
            </form>
            <div className="resize-panel"><label>Panel width <input aria-label="Conversation panel width" type="range" min="310" max="600" value={width} onChange={event => changeWidth(+event.target.value)}/></label></div>
          </section>}
        </div>
        {error && <div className="error workspace-error" role="alert">{error}<button className="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}
        {speechBlocked && <p className="notice">The browser paused autoplay. <button className="secondary" onClick={() => {
          void player.current?.play().then(() => setSpeechBlocked(false)).catch(issue => setError(describe(issue)))
        }}>Play response</button></p>}
      </div>
      <footer className="footer"><span><span className="footer-mark">·</span> Local processing</span><span>{preferences?.model ?? 'Ollama'}</span></footer>
      <audio ref={player} />
      {modal && preferences && <dialog ref={dialog} className="modal" onClose={() => setModal(undefined)} aria-labelledby="modal-title">
        <div className="modal-head"><div><p>ALTERIS WORKSPACE</p><h2 id="modal-title">{modal === 'face' ? 'Face Studio' : modal === 'studio' ? 'Profile Studio' : 'Settings'}</h2></div>
          <button className="icon" aria-label="Close dialog" autoFocus onClick={() => dialog.current?.close()}><X size={21}/></button></div>
        {modal !== 'settings' ? <Studio faceOnly={modal === 'face'} onStageSave={(id, stage) => { if (id === profileId) setCinematicStage(stage) }} hostControls={access.host_controls} profiles={profiles} current={profile} preferences={preferences} onSave={saveProfile} onDelete={id => {
          const remaining = profiles.filter(item => item.id !== id)
          setProfiles(remaining)
          if (profileId === id) { endCall(); setProfileId(remaining[0]?.id ?? '') }
        }}/> : <Settings hostControls={access.host_controls} preferences={preferences} onSave={applyPreferences} measuredFps={measuredFps} firstAudioMs={firstAudioMs} voiceTurnMs={voiceTurnMs}/>}
      </dialog>}
    </main>
  </>
}

const studioPath = window.location.pathname.replace(/\/$/, '') === '/voice-studio'
createRoot(document.getElementById('root')!).render(studioPath ? <VoiceStudio/> : <App/>)
