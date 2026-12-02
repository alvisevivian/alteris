import { expressions, mouthShapes } from './faceMotion'
import { useEffect, useState } from 'react'
import { Avatar } from './Avatar'
import { originalShape, shapeControls, type FaceShape } from './faceShape'
import { assetURL, request, type Preferences, type Profile } from './services/api'

export function FaceEditor({ profile, version, settings, demo, onSave }: {
  profile: Profile; version: string; settings: Preferences; demo: boolean; onSave: (item: Profile) => void
}) {
  const [pose, setPose] = useState("neutral")
  const [history, setHistory] = useState<FaceShape[]>([])
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const base = '/profiles/' + profile.id
  useEffect(() => {
    const controller = new AbortController()
    void request<{ shape?: FaceShape }>(base + '/avatar', 'GET', undefined, controller.signal)
      .then(mesh => setHistory([mesh.shape ?? originalShape]))
      .catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [base, version])
  const shape = history[index]
  function change(next: FaceShape) {
    const updated = [...history.slice(0, index + 1), next].slice(-100)
    setHistory(updated); setIndex(updated.length - 1)
  }
  async function save() {
    setBusy(true); setError('')
    try { onSave(await request<Profile>(base + '/face-assets/' + version + '/variants', 'POST', shape)) }
    catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }
  return <section className="field-stack">
    <h3>Standard face shape</h3>
    <div className="face-comparison">
      {profile.face_media_id && <img alt="Unedited reference" src={assetURL(profile.id, profile.face_media_id)}/>}
      <div className="avatar-preview"><Avatar profile={profile.id} version={version} shape={shape}
        demo={demo} pose={() => expressions[pose] ?? mouthShapes[pose]} expression={settings.expression_intensity} reduced={settings.reduced_motion}
        brightness={settings.avatar_brightness} fps={settings.avatar_fps || 30} resolution={settings.avatar_resolution}
        head={settings.head_motion} eyes={settings.eye_motion} blink={settings.blinking}/></div>
    </div>
    <label>Expression or mouth shape <select value={pose} onChange={event => setPose(event.target.value)}>
      <optgroup label="Expressions">{Object.keys(expressions).map(name => <option key={name}>{name}</option>)}</optgroup>
      <optgroup label="Rhubarb mouth shapes">{Object.keys(mouthShapes).map(name => <option key={name}>{name}</option>)}</optgroup>
    </select></label>
    {error && <p role="alert">{error}</p>}
    {shape && <fieldset disabled={busy}><legend>Landmark deformation</legend>
      {(Object.keys(shapeControls) as (keyof FaceShape)[]).map(key =>
        <label key={key}>{shapeControls[key]} <output>{shape[key].toFixed(2)}</output>
          <input aria-label={shapeControls[key]} type="range" min="-1" max="1" step=".05" value={shape[key]}
            onChange={event => change({ ...shape, [key]: +event.target.value })}/></label>)}
      <div className="actions">
        <button className="secondary" disabled={!index} onClick={() => setIndex(index - 1)}>Undo</button>
        <button className="secondary" disabled={index >= history.length - 1} onClick={() => setIndex(index + 1)}>Redo</button>
        <button className="secondary" onClick={() => change(originalShape)}>Reset shape</button>
        <button className="primary" disabled={!index} onClick={() => void save()}>Save as new face</button>
      </div>
    </fieldset>}
  </section>
}
