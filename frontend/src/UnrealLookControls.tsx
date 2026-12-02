import { useState } from 'react'

type CameraView = { yaw: number; pitch: number; zoom: number; pan_x: number; pan_y: number }
export type Appearance = { custom: Record<string, number>; colors: Record<string, string> }
export type StageLook = Appearance & { camera?: CameraView; light?: number; wireframe?: boolean }

const initialCamera: CameraView = { yaw: 0, pitch: 0, zoom: 1, pan_x: 0, pan_y: 0 }
const original: Appearance = { custom: {}, colors: {} }
const labels: Record<string, string> = { AlterisSkinTint: 'Skin tint', AlterisEyeTint: 'Eye tint', AlterisHairTint: 'Hair tint' }

function storageKey(profile: string, stage: string) {
  return 'alteris:unreal-appearance:' + profile + ':' + stage
}

export function savedAppearance(profile: string, stage: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(profile, stage)) ?? 'null')
    if (!saved) return original
    const custom = Object.fromEntries(Object.entries(saved.custom ?? {}).filter(([name, value]) =>
      /^AlterisCustomize_[A-Za-z0-9_]{1,48}$/.test(name) && typeof value === 'number' && value >= 0 && value <= 1))
    const colors = Object.fromEntries(Object.entries(saved.colors ?? {}).filter(([name, value]) =>
      name in labels && typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)))
    return { custom, colors } as Appearance
  } catch {
    return original
  }
}

export function UnrealLookControls({ profile, stage, camera, light, morphs, colors, onLook }: {
  profile: string; stage: string; camera: boolean; light: boolean
  morphs: string[]; colors: Record<string, string>; onLook: (look: StageLook) => void
}) {
  const [history, setHistory] = useState([savedAppearance(profile, stage)])
  const [position, setPosition] = useState(0)
  const [view, setView] = useState(initialCamera)
  const [brightness, setBrightness] = useState(1)
  const [wireframe, setWireframe] = useState(false)
  const [saved, setSaved] = useState(false)
  const appearance = history[position]

  function show(next = appearance, angle = view, illumination = brightness, wire = wireframe) {
    onLook({ ...next, camera: camera ? angle : undefined, light: illumination, wireframe: wire })
  }
  function changeAppearance(next: Appearance) {
    const updated = [...history.slice(0, position + 1), next].slice(-100)
    setHistory(updated); setPosition(updated.length - 1); setSaved(false); show(next)
  }
  function changeView(next: CameraView) {
    setView(next); show(appearance, next)
  }
  function jump(index: number) {
    setPosition(index); setSaved(false); show(history[index])
  }

  return <div className="field-stack">
    <label className="check"><input type="checkbox" checked={wireframe} onChange={event => {
      setWireframe(event.target.checked); show(appearance, view, brightness, event.target.checked)
    }}/>Wireframe</label>
    {light && <label>Key light <input type="range" min="0" max="3" step=".05" value={brightness}
      onChange={event => { setBrightness(+event.target.value); show(appearance, view, +event.target.value) }}/></label>}
    {camera && <fieldset className="field-stack"><legend>Camera</legend>
      <div className="actions">
        <button className="secondary" onClick={() => changeView(initialCamera)}>Front</button>
        <button className="secondary" onClick={() => changeView({ ...initialCamera, yaw: 45 })}>Three-quarter</button>
        <button className="secondary" onClick={() => changeView({ ...initialCamera, yaw: 90 })}>Side</button>
      </div>
      {([
        ['yaw', 'Orbit horizontally', -180, 180, 1], ['pitch', 'Orbit vertically', -80, 80, 1],
        ['zoom', 'Zoom', .5, 3, .05], ['pan_x', 'Pan horizontally', -1, 1, .05], ['pan_y', 'Pan vertically', -1, 1, .05],
      ] as const).map(([field, label, min, max, step]) => <label key={field}>{label} <input type="range"
        min={min} max={max} step={step} value={view[field]} onChange={event => changeView({ ...view, [field]: +event.target.value })}/></label>)}
    </fieldset>}
    {(morphs.length > 0 || Object.keys(colors).length > 0) && <fieldset className="field-stack"><legend>Appearance</legend>
      {morphs.map(name => <label key={name}>{name.replace('AlterisCustomize_', '').replaceAll('_', ' ')}
        <input type="range" min="0" max="1" step=".05" value={appearance.custom[name] ?? 0}
          onChange={event => changeAppearance({ ...appearance, custom: { ...appearance.custom, [name]: +event.target.value } })}/>
      </label>)}
      {Object.entries(colors).map(([name, value]) => <label key={name}>{labels[name] ?? name}
        <input type="color" value={appearance.colors[name] ?? value}
          onChange={event => changeAppearance({ ...appearance, colors: { ...appearance.colors, [name]: event.target.value } })}/>
      </label>)}
      <div className="actions">
        <button className="secondary" disabled={position === 0} onClick={() => jump(position - 1)}>Undo</button>
        <button className="secondary" disabled={position + 1 >= history.length} onClick={() => jump(position + 1)}>Redo</button>
        <button className="secondary" onClick={() => changeAppearance(original)}>Reset appearance</button>
        <button className="secondary" disabled={saved} onClick={() => {
          localStorage.setItem(storageKey(profile, stage), JSON.stringify(appearance)); setSaved(true)
        }}>{saved ? 'Appearance saved' : 'Save appearance'}</button>
      </div>
    </fieldset>}
  </div>
}
