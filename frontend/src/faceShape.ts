export const shapeControls = {
  head: 'Head width', jaw: 'Jaw width', chin: 'Chin length', nose: 'Nose width',
  eyes: 'Eye spacing', lips: 'Lip fullness',
} as const
export type FaceShape = Record<keyof typeof shapeControls, number>
export const originalShape: FaceShape = { head: 0, jaw: 0, chin: 0, nose: 0, eyes: 0, lips: 0 }
