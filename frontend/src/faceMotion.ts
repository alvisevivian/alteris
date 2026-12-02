export type FaceMotion = { jaw?: number; round?: number; spread?: number; smile?: number; frown?: number; brow?: number; press?: number }

export const mouthShapes: Record<string, FaceMotion> = {
  A: { press: 1 },
  B: { jaw: .16, spread: .35 },
  C: { jaw: .45, spread: .2 },
  D: { jaw: .9 },
  E: { jaw: .55, round: .6 },
  F: { jaw: .2, round: .95 },
  G: { jaw: .12, press: .4, spread: .25 },
  H: { jaw: .42, spread: .3 },
  X: {},
}

export const expressions: Record<string, FaceMotion> = {
  neutral: {}, happy: { smile: .85, brow: .2 }, sad: { frown: .6, brow: .35 },
  angry: { frown: .55, brow: -.8, press: .3 }, calm: { smile: .18 },
  excited: { smile: .65, brow: .7, jaw: .1 }, surprised: { jaw: .5, round: .4, brow: 1 },
  concerned: { frown: .3, brow: .65 }, thoughtful: { press: .4, brow: .25 },
  confident: { smile: .4, brow: .15 },
}

const deliveryExpressions: Record<string, string> = {
  worried: 'concerned', friendly: 'happy', serious: 'thoughtful',
  energetic: 'excited', dramatic: 'surprised', professional: 'calm',
}

export function deliveryMotion(delivery?: string) {
  return expressions[deliveryExpressions[delivery ?? ''] ?? delivery ?? 'neutral'] ?? {}
}

export function morphTargets(motion: FaceMotion) {
  const { jaw = 0, round = 0, spread = 0, smile = 0, frown = 0, brow = 0, press = 0 } = motion
  return {
    jawOpen: jaw, mouthClose: press, mouthFunnel: round, mouthPucker: round * .5,
    mouthStretchLeft: spread, mouthStretchRight: spread, mouthSmileLeft: smile, mouthSmileRight: smile,
    mouthFrownLeft: frown, mouthFrownRight: frown, browInnerUp: Math.max(0, brow),
    browDownLeft: Math.max(0, -brow), browDownRight: Math.max(0, -brow),
  }
}
