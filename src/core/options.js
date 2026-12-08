/** Static option catalogues shared by the setup screen and the game controller. */

export const TIME_CONTROLS = [
  { id: 'none', label: 'UNTIMED', labelKey: 'time.untimed', base: 0, inc: 0, note: 'No clock', noteKey: 'time.note.noClock' },
  { id: '1+0', label: '1+0', base: 60, inc: 0, note: 'Bullet', noteKey: 'time.note.bullet' },
  { id: '3+0', label: '3+0', base: 180, inc: 0, note: 'Blitz', noteKey: 'time.note.blitz' },
  { id: '3+2', label: '3+2', base: 180, inc: 2, note: 'Blitz', noteKey: 'time.note.blitz' },
  { id: '5+0', label: '5+0', base: 300, inc: 0, note: 'Blitz', noteKey: 'time.note.blitz' },
  { id: '5+3', label: '5+3', base: 300, inc: 3, note: 'Blitz', noteKey: 'time.note.blitz' },
  { id: '10+0', label: '10+0', base: 600, inc: 0, note: 'Rapid', noteKey: 'time.note.rapid' },
  { id: '15+10', label: '15+10', base: 900, inc: 10, note: 'Rapid', noteKey: 'time.note.rapid' },
  { id: 'custom', label: 'CUSTOM', labelKey: 'time.custom', base: 600, inc: 0, note: 'Your own', noteKey: 'time.note.custom' },
]

/**
 * Engine strength is expressed as a thinking budget. Betafish searches deeper
 * with more time, so the levels are genuinely different searches, not cosmetic.
 * No Elo figures are promised.
 */
export const DIFFICULTIES = [
  { id: 1, label: 'CADET', labelKey: 'difficulty.1.label', seconds: 0.3, hint: 'Quick look-ahead — ~4 plies. Forgiving for new players.', hintKey: 'difficulty.1.hint' },
  { id: 2, label: 'PILOT', labelKey: 'difficulty.2.label', seconds: 0.7, hint: 'Deeper tactics, still fast replies.', hintKey: 'difficulty.2.hint' },
  { id: 3, label: 'OFFICER', labelKey: 'difficulty.3.label', seconds: 1.5, hint: 'Balanced default: solid play with short waits.', hintKey: 'difficulty.3.hint' },
  { id: 4, label: 'COMMANDER', labelKey: 'difficulty.4.label', seconds: 3, hint: 'Longer searches, punishes loose pieces.', hintKey: 'difficulty.4.hint' },
  { id: 5, label: 'ADMIRAL', labelKey: 'difficulty.5.label', seconds: 6, hint: 'Maximum thinking time. Strongest available setting.', hintKey: 'difficulty.5.hint' },
]

export function timeControlById(id) {
  return TIME_CONTROLS.find((t) => t.id === id) ?? TIME_CONTROLS[4]
}

export function difficultyById(id) {
  return DIFFICULTIES.find((d) => d.id === Number(id)) ?? DIFFICULTIES[2]
}

/** Betafish expects seconds; clamp so the engine never burns more than the clock allows. */
export function thinkingSecondsFor(difficultyId, remainingMs) {
  const base = difficultyById(difficultyId).seconds
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return Math.min(base, 0.3)
  const budget = Math.max(0.08, Math.min(base, (remainingMs / 1000) * 0.12))
  return budget
}
