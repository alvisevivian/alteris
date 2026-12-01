import type { Preferences } from './services/api'

export async function record(settings: Preferences, video: boolean, onFile: (file: File) => void, detectEnd = false) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw new Error('Recording requires a supported browser and a secure connection.')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { noiseSuppression: settings.noise_reduction, echoCancellation: true,
      ...(settings.microphone ? { deviceId: { exact: settings.microphone } } : {}) },
    video: video && (settings.camera ? { deviceId: { exact: settings.camera } } : true),
  })
  const types = video ? ['video/webm;codecs=vp8,opus', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/mp4']
  const mimeType = types.find(type => MediaRecorder.isTypeSupported(type))
  let recording: MediaRecorder
  try {
    recording = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  } catch (error) {
    stream.getTracks().forEach(track => track.stop())
    throw error
  }
  const blobs: Blob[] = []
  let cancelled = false
  let timer: ReturnType<typeof setTimeout>
  let monitor: ReturnType<typeof setInterval> | undefined
  let context: AudioContext | undefined
  const stop = () => {
    if (recording.state !== 'inactive') recording.stop()
  }
  recording.ondataavailable = event => { if (event.data.size) blobs.push(event.data) }
  recording.onstop = () => {
    clearTimeout(timer)
    clearInterval(monitor)
    void context?.close().catch(() => {})
    stream.getTracks().forEach(track => track.stop())
    if (cancelled || !blobs.length) return
    const type = recording.mimeType || blobs[0].type
    const extension = type.includes('mp4') ? (video ? 'mp4' : 'm4a') : video ? 'webm' : 'ogg'
    onFile(new File(blobs, 'Recording-' + Date.now() + '.' + extension, { type }))
  }
  try { recording.start() } catch (issue) { stream.getTracks().forEach(track => track.stop()); throw issue }
  if (detectEnd) {
    try {
      context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let voiceFrames = 0
      let mostRecentSpeech = 0
      void context.resume().catch(() => {})
      monitor = setInterval(() => {
        analyser.getFloatTimeDomainData(samples)
        let power = 0
        for (const sample of samples) power += sample * sample
        if (Math.sqrt(power / samples.length) > .026) {
          voiceFrames++
          mostRecentSpeech = performance.now()
        } else if (voiceFrames >= 4 && performance.now() - mostRecentSpeech > 1350) stop()
      }, 50)
    } catch { void context?.close().catch(() => {}); context = undefined }
  }
  timer = setTimeout(stop, 90_000)
  return { stream, stop, cancel: () => { cancelled = true; stop() } }
}

export type Recording = Awaited<ReturnType<typeof record>>
