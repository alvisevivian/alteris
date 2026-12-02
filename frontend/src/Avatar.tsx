import type { FaceMotion } from './faceMotion'
import { originalShape, type FaceShape } from './faceShape'
import { useEffect, useRef, useState } from 'react'
import { assetURL, request } from './services/api'

type Mesh = { shape?: FaceShape; points: [number, number, number][]; triangles: number[][]; texture: string; width: number; height: number; latency_ms: number }
const vertex = 'attribute vec2 aPos; attribute vec2 aUV; attribute float aMouth; varying vec2 uv; varying float mouth; void main(){ uv=aUV; mouth=aMouth; gl_Position=vec4(aPos,0.0,1.0); }'
const fragment = 'precision mediump float; uniform sampler2D photo; uniform float brightness; varying vec2 uv; varying float mouth; void main(){ vec4 pixel=texture2D(photo,uv); gl_FragColor=vec4(mix(pixel.rgb,vec3(0.13,0.035,0.045),mouth)*brightness,1.0); }'

function shader(gl: WebGLRenderingContext, type: number, content: string) {
  const part = gl.createShader(type)
  if (!part) throw new Error('WebGL shader allocation failed.')
  gl.shaderSource(part, content); gl.compileShader(part)
  if (!gl.getShaderParameter(part, gl.COMPILE_STATUS)) throw new Error('The WebGL renderer is unavailable.')
  return part
}

type Motion = { shape?: FaceShape; pose?: FaceMotion; level: number; demo: boolean; fps: number; resolution: number; reduced: boolean;
  expression: number; brightness: number; head: boolean; eyes: boolean; blink: boolean }

const distance = (x: number, y: number, ax: number, ay: number, wx: number, wy: number) =>
  Math.exp(-(((x - ax) / wx) ** 2) - ((y - ay) / wy) ** 2)

function render(canvas: HTMLCanvasElement, mesh: Mesh, image: HTMLImageElement,
  controls: () => Motion, report: (fps: number) => void) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true })
  if (!gl) throw new Error('WebGL is unavailable on this device.')
  const vs = shader(gl, gl.VERTEX_SHADER, vertex), fs = shader(gl, gl.FRAGMENT_SHADER, fragment)
  const program = gl.createProgram()!
  gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL renderer could not be linked.')
  gl.useProgram(program)
  const lighting = gl.getUniformLocation(program, 'brightness')
  const geometry = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, geometry)
  const indices = Uint16Array.from(mesh.triangles.flat())
  const elementBuffer = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elementBuffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  for (const [name, count, offset] of [['aPos', 2, 0], ['aUV', 2, 8], ['aMouth', 1, 16]] as const) {
    const attribute = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(attribute); gl.vertexAttribPointer(attribute, count, gl.FLOAT, false, 20, offset)
  }
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.clearColor(.063, .075, .106, 1)
  const points = mesh.points
  const nose = points[1], leftEye = points[468], rightEye = points[473]
  const [mouthX, mouthY] = [(points[13][0] + points[14][0]) / 2, (points[13][1] + points[14][1]) / 2]
  const faceWidth = Math.abs(points[454][0] - points[234][0])
  const mouthWidth = Math.abs(points[291][0] - points[61][0])
  const inner = new Set([13,14,78,95,88,178,87,317,402,318,324,308,191,80,81,82,312,311,310,415])
  const data = new Float32Array(points.length * 5)
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW)
  const weights = points.map(([x, y], i) => ({
    face: i < 478 ? 1 : 0,
    jaw: distance(x, y, nose[0], points[152][1], faceWidth * .6, faceWidth * .43),
    chin: distance(x, y, points[152][0], points[152][1], faceWidth * .30, faceWidth * .25),
    nose: distance(x, y, nose[0], nose[1], faceWidth * .17, faceWidth * .24),
    lip: distance(x, y, mouthX, mouthY, mouthWidth * .62, faceWidth * .12),
    left: distance(x, y, leftEye[0], leftEye[1], faceWidth * .13, faceWidth * .071),
    right: distance(x, y, rightEye[0], rightEye[1], faceWidth * .13, faceWidth * .071),
  }))
  let frame = 0, last = 0, origin = 0, frames = 0, lastReport = 0, level = 0
  let widthMotion = 0, corners = 0, brow = 0, closure = 0
  function loop(now: number) {
    frame = requestAnimationFrame(loop)
    const control = controls()
    if (now - last < 1000 / control.fps - 2) return
    const delta = Math.min(.25, (now - last) / 1000)
    last = now
    if (!origin) { origin = now; lastReport = now }
    const time = (now - origin) / 1000
    const ratio = Math.min(window.devicePixelRatio || 1, control.fps >= 45 ? 2 : 1,
      control.resolution ? control.resolution / Math.max(1, canvas.clientHeight) : Infinity)
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio)), height = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    const measure = Math.min(width / mesh.width, height / mesh.height)
    const sx = mesh.width * measure / width, sy = mesh.height * measure / height
    const shape = control.shape ?? mesh.shape ?? originalShape
    const motion = control.reduced ? 0 : 1
    const headMotion = control.head ? motion : 0
    const blinkPhase = (time + Math.sin(time * .65) * .22) % 4.1
    const blink = Math.max(0, 1 - Math.abs(blinkPhase - 2.8) * 10) * (control.blink ? motion : 0)
    const yaw = (Math.sin(time * .71) * .06 + Math.sin(time * 1.32) * .021) * headMotion
    const pitch = Math.sin(time * .81) * .020 * headMotion
    const look = Math.sin(time * .95) * .009 * (control.eyes ? motion : 0)
    const pose = control.pose ?? {}
    const energy = control.demo ? Math.max(0, Math.sin(time * 12) * Math.sin(time * 2.7)) * .7 : (pose.jaw ?? control.level)
    const blend = 1 - Math.exp(-delta * 20)
    level += (energy - level) * blend
    widthMotion += (((pose.spread ?? 0) - (pose.round ?? 0)) - widthMotion) * blend
    corners += (((pose.smile ?? 0) - (pose.frown ?? 0)) - corners) * blend
    brow += ((pose.brow ?? 0) - brow) * blend
    closure += ((pose.press ?? 0) - closure) * blend
    for (let i = 0; i < points.length; i++) {
      const [x, y, z] = points[i], w = weights[i]
      const opening = w.lip * faceWidth * (level * (y >= mouthY ? .075 : -.028) - closure * (y >= mouthY ? .013 : -.008))
      const express = control.expression * w.lip * Math.abs(x - mouthX) * (.125 * (control.demo ? 1 : .16 + level) + corners * .45)
      const eye = w.left > w.right ? leftEye : rightEye
      const eyelid = Math.max(w.left, w.right)
      const editX = (x - nose[0]) * (.12 * shape.head + .22 * shape.jaw * w.jaw + .42 * shape.nose * w.nose)
        + (eye[0] - nose[0]) * .18 * eyelid * shape.eyes
      const editY = faceWidth * .09 * w.chin * shape.chin + (y - mouthY) * w.lip * shape.lips * .5
      const newX = x + w.face * (editX + (x - mouthX) * w.lip * .25 * widthMotion + z * yaw + Math.sin(time * .7) * .006 * headMotion + eyelid * look * faceWidth)
      const newY = y + w.face * (editY - (y < eye[1] ? brow * eyelid * faceWidth * .06 : 0) + opening - express - blink * eyelid * (y - eye[1]) * .84 + (x - nose[0]) * pitch)
      const offset = i * 5
      data[offset] = (2 * newX - 1) * sx; data[offset + 1] = (1 - 2 * newY) * sy
      data[offset + 2] = x; data[offset + 3] = y; data[offset + 4] = inner.has(i) ? level * .45 : 0
    }
    gl!.viewport(0, 0, width, height)
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    gl!.uniform1f(lighting, control.brightness)
    gl!.bindBuffer(gl!.ARRAY_BUFFER, geometry)
    gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, data)
    gl!.drawElements(gl!.TRIANGLES, indices.length, gl!.UNSIGNED_SHORT, 0)
    frames++
    if (now - lastReport >= 1500) {
      report(Math.round(frames * 1000 / (now - lastReport)))
      lastReport = now; frames = 0
    }
  }
  frame = requestAnimationFrame(loop)
  return () => {
    cancelAnimationFrame(frame)
    gl.deleteBuffer(geometry); gl.deleteBuffer(elementBuffer); gl.deleteTexture(texture)
    gl.deleteProgram(program); gl.deleteShader(vs); gl.deleteShader(fs)
  }
}

export function Avatar({ profile, version, level, pose, shape, demo = false, fps = 30, reduced = false, expression = .5,
  brightness = 1, resolution = 0, head = true, eyes = true, blink = true, onFps }: {
  profile: string; version: string; level?: () => number; pose?: () => FaceMotion; shape?: FaceShape
  demo?: boolean; fps?: number; reduced?: boolean; expression?: number; brightness?: number; resolution?: number
  head?: boolean; eyes?: boolean; blink?: boolean; onFps?: (fps: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const control = useRef({ level, pose, shape, demo, fps, reduced, expression, brightness, resolution, head, eyes, blink, onFps })
  control.current = { level, pose, shape, demo, fps, reduced, expression, brightness, resolution, head, eyes, blink, onFps }
  const [status, setStatus] = useState('Loading reconstructed face…')
  const [measured, setMeasured] = useState(0)
  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const controller = new AbortController()
    let cleanup: (() => void) | undefined
    const image = new Image()
    const failed = (issue: unknown) => { if (!controller.signal.aborted) setStatus(issue instanceof Error ? issue.message : String(issue)) }
    setStatus('Loading reconstructed face…')
    const lost = (event: Event) => { event.preventDefault(); cleanup?.(); failed('The browser lost its graphics context. Reopen this preview.') }
    node.addEventListener('webglcontextlost', lost)
    void request<Mesh>('/profiles/' + profile + '/avatar', 'GET', undefined, controller.signal).then(mesh => {
      image.onload = () => {
        if (controller.signal.aborted) return
        try {
          cleanup = render(node, mesh, image, () => {
            const current = control.current
            return { ...current, pose: current.pose?.(), level: current.level?.() ?? 0 }
          }, fpsMeasured => { setMeasured(fpsMeasured); control.current.onFps?.(fpsMeasured) })
          setStatus('')
        } catch (issue) { failed(issue) }
      }
      image.onerror = () => failed('The private avatar texture could not be loaded.')
      image.src = assetURL(profile, mesh.texture)
    }).catch(failed)
    return () => { controller.abort(); cleanup?.(); node.removeEventListener('webglcontextlost', lost) }
  }, [profile, version])
  return <div className="rendered-avatar">
    <canvas ref={canvas} aria-label="Animated reconstructed face"/>
    {status ? <p role="status">{status}</p> : measured > 0 && <span className="fps-label">{measured} FPS</span>}
  </div>
}
