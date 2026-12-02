import type { StageLook } from '../UnrealLookControls'
export type Health = {
  status: string
  llm: { ready: boolean; required_model: string; error?: string }
  animation_bridge: { ready: boolean; error?: string }
  speech_recognition: boolean
  voice_cloning: boolean
  voice_models?: Partial<Record<CloneModel, boolean>>
  lip_sync?: boolean
}
export type ProfileData = {
  name: string; language: string; description: string; personality: string; instructions: string
  consent_voice: boolean; consent_likeness: boolean
}
export type Profile = ProfileData & {
  id: string; voice_approved: boolean; face_approved: boolean; avatar_media_id: string | null
  voice_media_id: string | null; face_media_id: string | null; voice_consent_at: string | null
  face_consent_at: string | null; voice_approved_at: string | null; voice_preview_at: string | null
  avatar_mesh_id: string | null; face_approved_at: string | null; voice_transcript: string | null
}
export type Preferences = {
  theme: 'dark' | 'light' | 'system'; reduced_motion: boolean
  mode: 'text' | 'voice' | 'performance' | 'cinematic' | 'unreal'; model: string; temperature: number
  ollama_url: string; keep_alive_minutes: number
  context_length: number; max_tokens: number; instructions: string; speech_speed: number
  output_volume: number; expression_intensity: number; noise_reduction: boolean; microphone: string; camera: string; allow_auto_send: boolean; automatic_speech_detection: boolean
  avatar_fps: 0 | 24 | 30 | 60; avatar_resolution: 0 | 360 | 720 | 1080; avatar_brightness: number
  head_motion: boolean; eye_motion: boolean; blinking: boolean; output_device: string
}
export type Thread = { id: string; title: string; created_at: string }
export type Message = { id?: string; role: 'user' | 'assistant'; content: string }
export type Media = {
  id: string; filename: string; kind: string; stage: string; bytes: number; submitted: string
  started: string | null; ended: string | null; error: string | null
  details: {
    frames?: string[]
    frame_quality?: Record<string, { brightness: number; edge_detail: number; width: number; height: number; face_visibility?: number | null }>
    audio?: { duration_seconds: number; clipped_percent: number; peak_dbfs: number; transcript?: string; transcription_warning?: string }
  }
}

const API = import.meta.env.VITE_API_URL ?? '/api/v1'
const root = new URL(API, window.location.href).href.replace(/\/$/, '')
export const assetURL = (profile: string, asset: string) => root + '/profiles/' + profile + '/media/' + asset

async function failure(response: Response) {
  const data = await response.json().catch(() => null)
  return new Error(typeof data?.detail === 'string' ? data.detail
    : Array.isArray(data?.detail) ? data.detail.map((part: { loc: string[]; msg: string }) => part.loc.at(-1) + ': ' + part.msg).join(', ')
      : 'Request failed (' + response.status + ').')
}

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const form = body instanceof FormData
  const response = await fetch(root + path, { method, signal, cache: 'no-store',
    headers: body && !form ? { 'Content-Type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined })
  if (!response.ok) throw await failure(response)
  return response.status === 204 ? undefined as T : response.json()
}

export const health = () => request<Health>('/health')
export const conversationSocket = () => new WebSocket(root.replace(/^http/, 'ws') + '/ws/conversation')

export async function streamReply(id: string, body: object, signal: AbortSignal,
  onEvent: (event: { type: string; text?: string; message?: string; delivery?: string }) => void) {
  const response = await fetch(root + '/conversations/' + id + '/stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  if (!response.ok) throw await failure(response)
  if (!response.body) throw new Error('The response stream is unavailable.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let completed = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      if (done && buffer.trim()) lines.push(buffer)
      for (const line of lines.filter(Boolean)) {
        const event = JSON.parse(line)
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'complete') completed = true
        onEvent(event)
      }
      if (done) break
    }
    if (!completed) throw new Error('The response ended before it was saved.')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function upload(profile: string, file: File, progress: (loaded: number, total: number) => void) {
  const xhr = new XMLHttpRequest()
  const result = new Promise<Media>((resolve, reject) => {
    xhr.open('POST', root + '/profiles/' + profile + '/media')
    xhr.responseType = 'json'
    xhr.upload.onprogress = event => progress(event.loaded, event.lengthComputable ? event.total : 0)
    xhr.onerror = () => reject(new Error('Upload lost its connection.'))
    xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'))
    xhr.onload = () => xhr.status === 202 ? resolve(xhr.response) : reject(new Error(xhr.response?.detail ?? 'Upload failed (' + xhr.status + ').'))
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
  return { result, abort: () => xhr.abort() }
}

export const deliveries = ['neutral','calm','angry','happy','sad','excited','worried','friendly','confident',
  'serious','sarcastic','whispering','energetic','dramatic','narration','professional','conversational'] as const
export type CloneModel = 'base-0.6b' | 'base-1.7b' | 'chatterbox'
export type VoiceTuning = { auto_delivery?: boolean; delivery?: string; model?: CloneModel; exaggeration?: number; guidance?: number; max_pause_ms?: number; speed: number; pitch: number; volume_db: number; temperature: number; top_p: number; top_k: number; repetition_penalty: number }

export const cloneModelNames: Record<CloneModel, string> = {
  'base-0.6b': 'Qwen Base 0.6B', 'base-1.7b': 'Qwen Base 1.7B', chatterbox: 'Chatterbox Multilingual v2',
}

export const defaultVoiceTuning: VoiceTuning = {
  exaggeration: .5, guidance: .5, max_pause_ms: 0, speed: 1, pitch: 0,
  volume_db: 0, temperature: .9, top_p: 1, top_k: 50, repetition_penalty: 1.05,
}

export type SpeechMetrics = {
  latency_ms?: number; audio_seconds?: number; real_time_factor?: number; peak_vram_mb?: number; model?: string; device?: string
}

function readSpeechMetrics(response: Response, notify?: (metrics: SpeechMetrics) => void) {
  const values = response.headers.get('X-Alteris-Audio-Metrics')
  if (!notify || !values) return
  try { notify(JSON.parse(values) as SpeechMetrics) } catch { /* Older servers may omit valid metrics. */ }
}

export async function speech(profile: string, text: string, signal: AbortSignal, tuning?: VoiceTuning, metrics?: (value: SpeechMetrics) => void, direction?: string) {
  const response = await fetch(root + '/profiles/' + profile + '/speech', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, tuning, direction }) })
  if (!response.ok) throw await failure(response)
  readSpeechMetrics(response, metrics)
  return response.blob()
}

export async function designSpeech(text: string, direction: string, language: string, tuning: VoiceTuning, signal: AbortSignal, metrics?: (value: SpeechMetrics) => void) {
  const response = await fetch(root + '/voice-design/speech', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, direction, language, tuning }) })
  if (!response.ok) throw await failure(response)
  readSpeechMetrics(response, metrics)
  return response.blob()
}

export function savedVoiceTuning(profile: string): VoiceTuning | undefined {
  try {
    return JSON.parse(localStorage.getItem('alteris:voice-preset:' + profile) ?? 'null') ?? undefined
  } catch { return undefined }
}

export async function cinematicFrame(path: string, morphs: Record<string, number>, signal: AbortSignal, includeImage = true, hidden: string[] = [], look?: StageLook) {
  const response = await fetch(root + path, { method: 'POST', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jaw: morphs.jawOpen, morphs, hidden, look, include_image: includeImage }) })
  if (!response.ok) throw await failure(response)
  return response.status === 204 ? undefined : response.blob()
}

export type MouthCue = { start: number; end: number; value: string }
export async function analyzeLipSync(audio: Blob, language: string, signal: AbortSignal) {
  const form = new FormData()
  form.append('file', audio, 'speech.wav')
  return request<{ cues: MouthCue[] }>('/lip-sync?language=' + encodeURIComponent(language), 'POST', form, signal)
}

export type CinematicStage = { path: string; name: string }
export type CinematicStatus = { configured: boolean; detail?: string; stages?: CinematicStage[] }

export function savedCinematicStage(profile: string, stages: CinematicStage[]) {
  const prior = localStorage.getItem('alteris:cinematic-stage:' + profile)
  return stages.find(stage => stage.path === prior)?.path ?? stages[0]?.path ?? ''
}
