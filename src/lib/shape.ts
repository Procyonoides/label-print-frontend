import type { LabelElement } from '../types'

// Jari-jari sudut kotak (mm), dibatasi setengah sisi terpendek supaya lengkungnya tidak melewati kotak.
// Dipakai preview (LabelSvg), area klik Designer, dan cetak (labelRaster) → hasilnya sama.
export const boxRadius = (el: Pick<LabelElement, 'radius' | 'w' | 'h'>) => Math.max(0, Math.min(el.radius ?? 0, el.w / 2, el.h / 2))
