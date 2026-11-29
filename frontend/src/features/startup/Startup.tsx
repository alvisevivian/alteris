import { useEffect, useRef } from 'react';
import { playIntro } from './renderer.js';

export function Startup({ onDone }: { onDone: () => void }) {
  const surface = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (surface.current) return playIntro(surface.current, onDone);
  }, [onDone]);

  return <canvas ref={surface} aria-label="Alteris startup" role="img" style={{
    position: 'fixed', inset: 0, width: '100%', height: '100%',
    zIndex: 10, backgroundColor: '#020711',
  }} />;
}
