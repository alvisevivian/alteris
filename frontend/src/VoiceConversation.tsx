import { useEffect, useRef, useState } from 'react'
import { AudioLines, Mic, PhoneOff, Plus, Square } from 'lucide-react'
import { openRecordingStream, recordStream } from './recording'
import type { Recording } from './recording'
import { request, speech, streamReply } from './services/api'
import type { Health, Message, Preferences, Profile, Thread, VoiceTuning } from './services/api'
import { prepareSpokenText, takeSpeechPart } from './voiceAudio'

type Session = {
  controller: AbortController
  context: AudioContext
  stream?: MediaStream
  capture?: Recording
}
type Phase = 'idle' | 'opening' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
const statusText: Record<Phase, string> = {
  idle: 'Ready to talk', opening: 'Opening microphone…', listening: 'Listening…',
  transcribing: 'Transcribing…', thinking: 'Preparing a response…', speaking: 'Speaking…',
}

async function playVoice(context: AudioContext, blob: Blob, signal: AbortSignal) {
  const audio = await context.decodeAudioData(await blob.arrayBuffer())
  if (signal.aborted) return
  const source = context.createBufferSource()
  source.buffer = audio
  source.connect(context.destination)
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = () => {
        source.onended = null
        signal.removeEventListener('abort', stop)
        resolve()
      }
      const stop = () => { try { source.stop() } finally { finish() } }
      source.onended = finish
      signal.addEventListener('abort', stop, { once: true })
      try { source.start() } catch (issue) {
        source.onended = null
        signal.removeEventListener('abort', stop)
        reject(issue)
      }
    })
  } finally { source.disconnect() }
}

function release(session: Session | null) {
  if (!session) return
  session.controller.abort()
  session.capture?.cancel()
  session.stream?.getTracks().forEach(track => track.stop())
  void session.context.close().catch(() => {})
}

export function VoiceConversation({ profile, preferences, tuning, health, model }: {
  profile: Profile
  preferences: Preferences
  tuning: VoiceTuning
  health?: Health | null
  model?: string
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [auto, setAuto] = useState(() => localStorage.getItem('alteris:voice-auto') === '1')
  const autoRef = useRef(auto)
  const tuningRef = useRef(tuning)
  tuningRef.current = tuning
  const modelRef = useRef(model)
  modelRef.current = model
  const [error, setError] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [audioPaused, setAudioPaused] = useState(false)
  const running = useRef<Session | null>(null)
  const thread = useRef<string | undefined>(undefined)
  const transcript = useRef<HTMLDivElement>(null)

  useEffect(() => () => {
    const current = running.current
    running.current = null
    release(current)
  }, [])
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight
  }, [messages])

  function stop() {
    const current = running.current
    running.current = null
    release(current)
    setMessages(list => list.filter(message => message.content))
    setAudioPaused(false)
    setPhase('idle')
  }

  function fail(current: Session, issue: unknown) {
    if (running.current !== current || current.controller.signal.aborted) return
    stop()
    setError(issue instanceof Error ? issue.message : String(issue))
  }

  function listen(current: Session) {
    const stream = current.stream
    if (!stream || current.controller.signal.aborted) return
    if (!stream.getAudioTracks().some(track => track.readyState === 'live')) {
      fail(current, new Error('The microphone is no longer available. Start the chat again.'))
      return
    }
    stream.getAudioTracks().forEach(track => { track.enabled = true })
    setPhase('listening')
    try {
      current.capture = recordStream(stream, false, file => {
        if (current.controller.signal.aborted) return
        stream.getAudioTracks().forEach(track => { track.enabled = false })
        current.capture = undefined
        void turn(current, file).then(() => listen(current)).catch(issue => fail(current, issue))
      }, {
        context: current.context, detectEnd: () => autoRef.current,
        onError: issue => fail(current, issue),
        onLimit: () => fail(current, new Error('The recording reached 90 seconds. Start again for the next turn.')),
      })
    } catch (issue) { fail(current, issue) }
  }

  async function turn(current: Session, file: File) {
    const signal = current.controller.signal
    setError('')
    setPhase('transcribing')
    const data = new FormData()
    data.append('file', file)
    const result = await request<{ text: string }>('/transcribe', 'POST', data, signal)
    if (signal.aborted) return
    const prompt = result.text.trim()
    if (!prompt) {
      setError('No speech detected. You can try speaking again.')
      return
    }
    setPhase('thinking')
    const selectedModel = modelRef.current
    if (!selectedModel) throw new Error('Choose an installed local conversation model.')
    if (!thread.current) {
      const created = await request<Thread>('/profiles/' + profile.id + '/conversations', 'POST', { title: 'Voice chat' }, signal)
      if (signal.aborted) return
      thread.current = created.id
    }
    setMessages(list => [...list, { role: 'user', content: prompt }, { role: 'assistant', content: '' }])
    const currentTuning = tuningRef.current
    let detectedDelivery: string | undefined
    let response = ''
    let buffer = ''
    let audioError: unknown
    let queue = Promise.resolve()
    let generation = Promise.resolve()

    function enqueue(text: string) {
      const sentence = prepareSpokenText(text)
      if (!sentence) return
      const selectedTuning = detectedDelivery ? { ...currentTuning, delivery: detectedDelivery } : currentTuning
      const pendingAudio = generation.then(() => {
        if (signal.aborted || audioError) return undefined
        return speech(profile.id, sentence, signal, selectedTuning)
      })
      generation = pendingAudio.then(() => {}, () => {})
      queue = queue.then(async () => {
        const clip = await pendingAudio
        if (!clip) return
        if (signal.aborted) return
        setPhase('speaking')
        await playVoice(current.context, clip, signal)
      }).catch(issue => { if (!signal.aborted) audioError = issue })
    }

    try {
      await streamReply(thread.current, { prompt, model: selectedModel, auto_delivery: currentTuning.auto_delivery }, signal, event => {
        if (event.type === 'delivery') detectedDelivery = event.delivery
        if (signal.aborted || event.type !== 'token' || !event.text) return
        response += event.text
        setMessages(list => [...list.slice(0, -1), { role: 'assistant', content: response }])
        buffer += event.text
        let next = takeSpeechPart(buffer)
        while (next) { enqueue(next.part); buffer = next.rest; next = takeSpeechPart(buffer) }
      })
      enqueue(buffer)
    } finally { await queue }
    if (audioError) throw audioError
  }

  async function start() {
    if (running.current) return
    setError('')
    setPhase('opening')
    let context: AudioContext
    try {
      context = new AudioContext()
      void context.resume().catch(() => {})
    } catch {
      setPhase('idle')
      setError('Voice playback is not available in this browser.')
      return
    }
    const current = { controller: new AbortController(), context } as Session
    running.current = current
    context.onstatechange = () => {
      if (running.current === current) setAudioPaused(context.state === 'suspended')
    }
    try {
      const stream = await openRecordingStream(preferences, false)
      if (current.controller.signal.aborted) { stream.getTracks().forEach(track => track.stop()); return }
      current.stream = stream
      setAudioPaused(context.state === 'suspended')
      listen(current)
    } catch (issue) { fail(current, issue) }
  }

  const unavailable = health === null ? 'The local engines could not be reached.' : health && !model
    ? 'No installed local conversation model is available. Check Intelligence settings on the call page.'
    : health && !health.speech_recognition ? 'The local speech recognition model is unavailable.'
    : health && !(health.voice_models?.[tuning.model ?? 'base-0.6b'] ?? health.voice_cloning) ? 'The local voice model is unavailable.' : ''

  return <section className="voice-panel voice-conversation" aria-labelledby="voice-chat-title">
    <div className="voice-panel-head">
      <div><h2 id="voice-chat-title">Voice chat</h2><p>Speak naturally and hear the reply in {profile.name}’s approved voice.</p></div>
      <button className="secondary" disabled={phase !== 'idle' || !messages.length} onClick={() => {
        thread.current = undefined; setMessages([]); setError('')
      }}><Plus size={16}/> New chat</button>
    </div>
    {unavailable && <p className="notice" role="status">{unavailable}</p>}
    <div className="voice-turn-setting">
      <label className="voice-switch"><input type="checkbox" role="switch" checked={auto} onChange={event => {
        const enabled = event.target.checked
        autoRef.current = enabled
        setAuto(enabled)
        localStorage.setItem('alteris:voice-auto', enabled ? '1' : '0')
      }}/><span>Auto-detect when I stop speaking</span></label>
      <small>{auto ? 'A short pause sends your turn. You can also send it manually.' : 'Press Stop & send when you finish speaking.'}</small>
    </div>
    <div className="voice-transcript" ref={transcript} role="log" aria-live="polite">
      {!messages.length && <div className="voice-empty"><AudioLines size={30}/><p>What would you like to talk about?</p></div>}
      {messages.map((message, index) => <article className={'message ' + message.role} key={index}>
        <span>{message.role === 'user' ? 'You' : profile.name}</span>
        <p>{message.content || '…'}</p>
      </article>)}
    </div>
    <div className="voice-call-bar">
      <span className={'voice-call-status ' + phase} role="status"><i/>{statusText[phase]}</span>
      <div className="actions">
        {phase === 'idle' ? <button className="primary" disabled={!health || !model || Boolean(unavailable)} onClick={() => void start()}><Mic size={17}/> Start voice chat</button> : <>
          <button className="secondary" disabled={phase !== 'listening'} onClick={() => running.current?.capture?.stop()}><Square size={15}/> Stop & send</button>
          <button className="danger" onClick={stop}><PhoneOff size={16}/> End chat</button>
        </>}
        {audioPaused && <button className="secondary" onClick={() => void running.current?.context.resume().catch(issue => setError(String(issue)))}>Resume audio</button>}
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}
