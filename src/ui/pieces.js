/**
 * Original geometric piece set, drawn as inline SVG (no external assets).
 * Each piece is composed in a 64×64 box; silhouettes are deliberately distinct
 * (crown vs mitre vs horse head) so the set stays readable on a small screen.
 */

const GLYPHS = {
  P: `
    <circle cx="32" cy="19" r="8.6"/>
    <path d="M26.6 27.4h10.8l1.8 4.6H24.8z"/>
    <path d="M25.4 33.4h13.2c3.6 5 3.6 9.4 2.2 13.1H23.2c-1.4-3.7-1.4-8.1 2.2-13.1z"/>
    <rect x="18.5" y="47.5" width="27" height="7.6" rx="3.4"/>`,
  R: `
    <rect x="14" y="47.5" width="36" height="7.6" rx="3.4"/>
    <path d="M20.5 27h23l2.2 20.5H18.3z"/>
    <path d="M19.5 27v-9.2h6v5h5.2v-5h6v5H42v-5h6V27z"/>
    <rect x="19.5" y="25" width="25" height="3.4" rx="1.1"/>`,
  N: `
    <rect x="16" y="47.5" width="32" height="7.6" rx="3.4"/>
    <path d="M25.2 47.5C24 41 22.4 35.6 18.8 32.2L13.4 31.4C10.6 31 9.6 27.6 11.8 25.6L21.4 16.4C24.2 13.8 26 10.8 26.8 7.2C27 6.2 28.2 6 28.6 6.8L32.2 13.4L35.8 6.8C36.4 5.8 37.6 5.8 38 6.8L41.2 14C45.2 19.6 48 29.4 49 47.5Z"/>
    <path d="M14 27.6c1.6-.4 3 0 4.2.8" class="piece-line"/>
    <path d="M39.8 20.4c2.4 4.2 4 10 4.8 16.4" class="piece-line"/>
    <circle cx="29.6" cy="21.6" r="1.7" class="piece-eye"/>`,
  B: `
    <rect x="17" y="47.5" width="30" height="7.6" rx="3.4"/>
    <path d="M24.5 33.2h15l4 14.3H20.5z"/>
    <rect x="24" y="29.6" width="16" height="4.4" rx="2.2"/>
    <path d="M32 12.8c7.2 5.8 10.6 10.6 10.6 14.2 0 3.6-4.2 5.4-10.6 5.4s-10.6-1.8-10.6-5.4c0-3.6 3.4-8.4 10.6-14.2z"/>
    <path d="M32 18v9.4M27.6 22.6h8.8" class="piece-line"/>
    <circle cx="32" cy="9.6" r="2.8"/>`,
  Q: `
    <rect x="14" y="47.5" width="36" height="7.6" rx="3.4"/>
    <path d="M20.5 29h23l2.4 18.5H18.1z"/>
    <path d="M16.6 29 19.4 14.2l6.1 9.2L32 7.6l6.5 15.8 6.1-9.2L47.4 29z"/>
    <circle cx="19.4" cy="12.4" r="2.7"/><circle cx="25.5" cy="23.4" r="2.3"/>
    <circle cx="32" cy="5.9" r="3"/><circle cx="38.5" cy="23.4" r="2.3"/>
    <circle cx="44.6" cy="12.4" r="2.7"/>`,
  K: `
    <rect x="14" y="47.5" width="36" height="7.6" rx="3.4"/>
    <path d="M20.5 29h23l2.4 18.5H18.1z"/>
    <path d="M17.6 29 20.4 15.4l5.5 8.3L32 11.2l6.1 12.5 5.5-8.3L46.4 29z"/>
    <path d="M32 3.6v12.2M26.4 8.6h11.2" class="piece-cross"/>`,
}

export const PIECE_SPRITE = `
<svg id="piece-sprite" width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute">
  <defs>
    <linearGradient id="pc-light" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="45%" stop-color="#e6f6ff"/>
      <stop offset="100%" stop-color="#9dc6ee"/>
    </linearGradient>
    <linearGradient id="pc-dark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4b4f9e"/>
      <stop offset="50%" stop-color="#2a2f6a"/>
      <stop offset="100%" stop-color="#141733"/>
    </linearGradient>
    ${Object.entries(GLYPHS)
      .map(
        ([key, body]) => `
      <g id="pc-w${key}">
        <g fill="url(#pc-light)" stroke="#a9ecff" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">${body}</g>
      </g>
      <g id="pc-b${key}">
        <g fill="url(#pc-dark)" stroke="#a99bff" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</g>
      </g>`,
      )
      .join('')}
  </defs>
</svg>`

const PIECE_NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

export function pieceName(code) {
  return PIECE_NAMES[code?.[1]] ?? 'piece'
}

export function pieceColor(code) {
  return code?.[0] === 'w' ? 'white' : 'black'
}
