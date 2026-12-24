// How each invented team looks: short letters, main colour, and the colour of
// the writing on it. The names are the ones in server/src/domain/teams.js.

const LOOKS = {
  'Lantern Lynxes': { short: 'LL', color: '#f26a1b', text: '#fff' },
  'Pebble Pelicans': { short: 'PP', color: '#1658d8', text: '#fff' },
  'Monsoon Mantas': { short: 'MM', color: '#129a55', text: '#fff' },
  'Copper Comets': { short: 'CC', color: '#b5432a', text: '#ffe2b8' },
  'Neon Otters': { short: 'NO', color: '#6a2fc4', text: '#d9ff5a' },
  // Its own colour would not show on navy, so the line under the score is yellow.
  'Banyan Badgers': { short: 'BB', color: '#1c1c28', text: '#ffd23e', accent: '#ffd23e' },
};

// A team we do not know still gets a plain grey shield.
export function teamLook(name) {
  return LOOKS[name] ?? { short: '?', color: '#4d5578', text: '#fff' };
}

// "Pebble Pelicans" is "Pelicans" where there is little room.
export function nickname(name) {
  return String(name).split(' ').at(-1);
}
