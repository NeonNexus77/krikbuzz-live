// Invented teams and players. No real people or franchises.
// First names and surnames are never reused, so a name always means one player.
// In each team the last six players are the bowlers.
export const TEAMS = [
  {
    name: 'Neon Otters',
    players: [
      'Arin Velkar', 'Bodhi Sunvani', 'Kavan Torvik', 'Reyan Mallick', 'Ishaan Dorvane',
      'Tavish Kellor', 'Neel Ambrani', 'Omkar Quellin', 'Yuvan Brisko', 'Farhan Zaveri', 'Lokit Marado',
    ],
  },
  {
    name: 'Copper Comets',
    players: [
      'Advik Rennick', 'Samar Tulpule', 'Veer Oakden', 'Daksh Pimrose', 'Ronit Halvari',
      'Hriday Solanke', 'Ekansh Morrow', 'Zubin Carvello', 'Manas Ketkar', 'Aarav Lindqvist', 'Parth Duvane',
    ],
  },
  {
    name: 'Monsoon Mantas',
    players: [
      'Kian Barvani', 'Rudra Fenwick', 'Shaurya Nimkar', 'Atharv Coldwell', 'Jivin Sarpotdar',
      'Devan Ostrova', 'Mihir Galvanker', 'Nakul Perrin', 'Tanish Vellodi', 'Harit Bromley', 'Ojas Kirtane',
    ],
  },
  {
    name: 'Banyan Badgers',
    players: [
      'Ruhan Ashgrove', 'Vivaan Dandekar', 'Ayaan Stroud', 'Kabir Honavar', 'Laksh Merriton',
      'Pranay Ghosalkar', 'Eshan Tavares', 'Naman Wrenfield', 'Siddh Lokhande', 'Mayank Corvin', 'Hardik Belsare',
    ],
  },
  {
    name: 'Lantern Lynxes',
    players: [
      'Aditya Penhallow', 'Chirag Murdeshwar', 'Dhruv Kestrel', 'Gaurav Inamdar', 'Imran Valcourt',
      'Jatin Sohoni', 'Kunal Ravenscroft', 'Lavit Bhendale', 'Nirvaan Esquivel', 'Pavan Thorave', 'Raghav Dunmore',
    ],
  },
  {
    name: 'Pebble Pelicans',
    players: [
      'Sahil Varadkar', 'Tejas Marlowe', 'Udayan Gokhlani', 'Vihaan Ferrant', 'Yash Kanitkar',
      'Aniket Solberg', 'Bhavin Desurkar', 'Darsh Whitlock', 'Girik Palsule', 'Hemant Orlando', 'Ivaan Chitnis',
    ],
  },
];

export function findTeam(name) {
  return TEAMS.find((team) => team.name === name);
}

export function bowlersOf(team) {
  return team.players.slice(5);
}

// Two different teams; the first one bats first.
export function pickTeams(random) {
  const first = Math.floor(random() * TEAMS.length);
  // Choosing from one team fewer, then skipping over the first, avoids a repeat.
  let second = Math.floor(random() * (TEAMS.length - 1));
  if (second >= first) second += 1;
  return [TEAMS[first], TEAMS[second]];
}
