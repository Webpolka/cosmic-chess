/** PGN export for the current game. */

const STANDARD_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w'

function resultTag(session) {
  if (!session.result) return '*'
  if (session.result.winner === 'w') return '1-0'
  if (session.result.winner === 'b') return '0-1'
  return '1/2-1/2'
}

function escapeHeader(value) {
  return String(value).replace(/"/g, "'")
}

export function buildPgn(session, meta = {}) {
  const date = new Date()
  const dateTag = meta.date ?? `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
  const headers = [
    ['Event', meta.event ?? 'COSMIC CHESS'],
    ['Site', meta.site ?? 'cosmic-chess (GitHub Pages)'],
    ['Date', dateTag],
    ['Round', '-'],
    ['White', meta.white ?? 'Player'],
    ['Black', meta.black ?? 'Betafish'],
    ['Result', resultTag(session)],
  ]
  if (meta.timeControl) headers.push(['TimeControl', meta.timeControl])
  if (meta.termination) headers.push(['Termination', meta.termination])
  if (session.startFen.split(' ').slice(0, 2).join(' ') !== STANDARD_PLACEMENT) {
    // Only emitted when the game did not start from the standard position.
    headers.push(['SetUp', '1'], ['FEN', session.startFen])
  }

  const body = []
  session.entries.forEach((entry, i) => {
    if (i % 2 === 0) body.push(`${Math.floor(i / 2) + 1}.`)
    body.push(entry.san)
  })
  body.push(resultTag(session))

  const headerText = headers.map(([k, v]) => `[${k} "${escapeHeader(v)}"]`).join('\n')
  const moveText = wrapMoves(body.join(' '))
  return `${headerText}\n\n${moveText}\n`
}

function wrapMoves(text, width = 80) {
  const words = text.split(' ')
  const lines = []
  let line = ''
  for (const word of words) {
    if (line.length + word.length + 1 > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.join('\n')
}
