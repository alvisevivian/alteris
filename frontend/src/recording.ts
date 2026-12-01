import type { Preferences } from './services/api'

type CaptureOptions = {
  ownsStream?: boolean
  detectEnd?: () => boolean
  context?: AudioContext
  onError?: (error: Error) => void
  onLimit?: () => void
}

export async function openRecordingStream(settings: Preferences, video: boolean) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error('Recording requires a supported browser and a secure connection.')
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { noiseSuppression: settings.noise_reduction, echoCancellation: true,
      ...(settings.microphone ? { deviceId: { exact: settings.microphone } } : {}) },
    video: video && (settings.camera ? { deviceId: { exact: settings.camera } } : true),
  })
}

export function recordStream(stream: MediaStream, video: boolean, onFile: (file: File) => void, options: CaptureOptions = {}) {
  const types = video ? ['video/webm;codecs=vp8,opus', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/mp4']
  const mimeType = types.find(type => MediaRecorder.isTypeSupported(type))
  const recording = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const blobs: Blob[] = []
  let cancelled = false
  let released = false
  let timer: ReturnType<typeof setTimeout>
  let monitor: ReturnType<typeof setInterval> | undefined
  let context: AudioContext | undefined
  let source: MediaStreamAudioSourceNode | undefined
  const stop = () => { if (recording.state !== 'inactive') recording.stop() }
  const cancel = () => { cancelled = true; stop() }

  function release() {
    if (released) return
    released = true
    clearTimeout(timer)
    clearInterval(monitor)
    source?.disconnect()
    if (context && !options.context) void context.close().catch(() => {})
    if (options.ownsStream) stream.getTracks().forEach(track => track.stop())
  }

  recording.ondataavailable = event => { if (event.data.size) blobs.push(event.data) }
  recording.onerror = () => {
    cancelled = true
    release()
    options.onError?.(new Error('The microphone recording stopped unexpectedly.'))
  }
  recording.onstop = () => {
    release()
    if (cancelled) return
    if (!blobs.length) {
      options.onError?.(new Error('The recording did not contain any audio.'))
      return
    }
    const type = recording.mimeType || blobs[0].type
    const extension = type.includes('mp4') ? (video ? 'mp4' : 'm4a') : video ? 'webm' : 'ogg'
    onFile(new File(blobs, 'Recording-' + Date.now() + '.' + extension, { type }))
  }

  recording.start()
  if (options.detectEnd) {
    try {
      context = options.context ?? new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      source = context.createMediaStreamSource(stream)
      source.connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let voiceFrames = 0
      let mostRecentSpeech = 0
      let noiseFloor = .005
      if (!options.context) void context.resume().catch(() => {})
      monitor = setInterval(() => {
        if (context?.state !== 'running') return
        analyser.getFloatTimeDomainData(samples)
        let power = 0
        for (const sample of samples) power += sample * sample
        const level = Math.sqrt(power / samples.length)
        if (level > Math.min(.07, Math.max(.018, noiseFloor * 2.7))) {
          voiceFrames++
          mostRecentSpeech = performance.now()
        } else {
          noiseFloor = noiseFloor * .96 + level * .04
          if (voiceFrames >= 4 && performance.now() - mostRecentSpeech > 1350 && options.detectEnd?.()) stop()
        }
      }, 50)
    } catch {
      source?.disconnect()
      if (context && !options.context) void context.close().catch(() => {})
      context = undefined
    }
  }
  timer = setTimeout(() => {
    if (options.onLimit) { cancel(); options.onLimit() }
    else stop()
  }, 90_000)
  return { stream, stop, cancel }
}

export async function record(settings: Preferences, video: boolean, onFile: (file: File) => void, detectEnd = false) {
  const stream = await openRecordingStream(settings, video)
  try {
    return recordStream(stream, video, onFile, { ownsStream: true, detectEnd: detectEnd ? () => true : undefined })
  } catch (issue) {
    stream.getTracks().forEach(track => track.stop())
    throw issue
  }
}

export type Recording = ReturnType<typeof recordStream>
