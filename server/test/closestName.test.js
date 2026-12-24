import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerQuestion } from '../src/ai/answerQuestion.js';
import { keywordStat } from '../src/domain/askKeywords.js';
import { closestNames, editDistance } from '../src/domain/closestName.js';
import { applyBall, startInnings } from '../src/domain/inningsState.js';
import { findTeam, TEAMS } from '../src/domain/teams.js';
import { REFUSED } from './refused.js';

const ALL = TEAMS.map((t) => t.name);
const PELICANS = ['Pebble Pelicans', 'Banyan Badgers'];
const OTTERS = ['Neon Otters', 'Copper Comets'];

// One dot ball, so that there is a match to ask about.
function oneBall([batting, bowling]) {
  const state = startInnings(findTeam(batting));
  const ball = {
    innings: 1, over: 1, ball: 1, battingTeam: batting, bowlingTeam: bowling,
    batter: state.striker, nonStriker: state.nonStriker, bowler: findTeam(bowling).players[5],
    batterRuns: 0, extras: 0, extraType: null, runs: 0, wicket: null, legal: true,
  };
  applyBall(state, ball);
  return [ball];
}

const ask = (question, teams) =>
  answerQuestion({ question, teams, balls: oneBall(teams), askModel: async () => null, mayUseAI: () => false });

// Misheard question, the match, and who the answer must be about.
const MISHEARD = [
  ['how many runs has Vihan Ferrand scored', PELICANS, 'Vihaan Ferrant'],
  ['Ferrand strike rate', PELICANS, 'Vihaan Ferrant'],
  ['how many runs has van dekar scored', PELICANS, 'Vivaan Dandekar'],
  ['Varadkar score', PELICANS, 'Sahil Varadkar'],
  ['how many runs has Sahil Varad Kar scored', PELICANS, 'Sahil Varadkar'],
  ["what is Dandeker's strike rate", PELICANS, 'Vivaan Dandekar'],
  ['Tejas Marlow score', PELICANS, 'Tejas Marlowe'],
  ['Hardik Belsar economy', PELICANS, 'Hardik Belsare'],
  ['how many runs has Arin Velka scored', OTTERS, 'Arin Velkar'],
  ['Bodhi Sunwani score', OTTERS, 'Bodhi Sunvani'],
  ['Hriday Solanki bowling figures', OTTERS, 'Hriday Solanke'],
  ['Ekansh Morow economy', OTTERS, 'Ekansh Morrow'],
  ['how did Kavan Torvick get out', OTTERS, 'Kavan Torvik'],
  ['Aarav Lind Quist score', OTTERS, 'Aarav Lindqvist'],
  ['how many runs have the neon oters scored', OTTERS, 'Neon Otters'],
];

const REAL_PEOPLE = [
  'Virat Kohli', 'Rohit Sharma', 'MS Dhoni', 'Sachin Tendulkar', 'Jasprit Bumrah', 'Shubman Gill',
  'Ravindra Jadeja', 'Hardik Pandya', 'Rishabh Pant', 'KL Rahul', 'Ishan Kishan', 'Ravichandran Ashwin',
  'Mohammed Shami', 'Mohammed Siraj', 'Yashasvi Jaiswal', 'Suryakumar Yadav', 'Shreyas Iyer', 'Kuldeep Yadav',
  'Steve Smith', 'David Warner', 'Pat Cummins', 'Joe Root', 'Ben Stokes', 'Kane Williamson', 'Babar Azam',
  'AB de Villiers', 'Chris Gayle', 'Sanju Samson', 'Ruturaj Gaikwad', 'Axar Patel',
];

describe('ask: names spelled a little wrong', () => {
  it('counts the letters that differ', () => {
    assert.equal(editDistance('ferrand', 'ferrant'), 1);
    assert.equal(editDistance('', 'abc'), 3);
    assert.equal(editDistance('velkar', 'velkar'), 0);
  });

  it('finds the player or team and answers with the full name', async () => {
    for (const [question, teams, name] of MISHEARD) {
      const got = await ask(question, teams);
      assert.ok(got.stat, `${question} -> ${got.answer}`);
      assert.ok(got.answer.includes(name), `${question} -> ${got.answer}`);
    }
  });

  it('asks back when two players fit', async () => {
    // "Vihan" is one letter from Vihaan and two from Vivaan.
    const got = await ask('Vihan score', PELICANS);
    assert.deepEqual([got.stat, got.answer], [null, 'Did you mean Vihaan Ferrant or Vivaan Dandekar?']);
  });

  it('leaves exact names and short near misses alone', async () => {
    assert.equal(closestNames('how many runs has Vivaan scored', PELICANS), null);
    assert.equal(closestNames('how many runs in the chase over 4', ALL), null);
    assert.equal(closestNames('Kyan score', ['Monsoon Mantas', 'Banyan Badgers']), null);
    // Exactly a player who is not in this match: never turned into one who is.
    assert.equal(closestNames('Vivaan score', ['Pebble Pelicans', 'Neon Otters']), null);
  });

  it('never takes a real cricketer for one of ours', async () => {
    for (const person of REAL_PEOPLE) {
      for (const question of [`${person} score`, `how many runs has ${person} scored`, `${person} economy`]) {
        assert.equal(closestNames(question, ALL), null, question);
        for (let i = 0; i < ALL.length; i += 2) {
          assert.match((await ask(question, [ALL[i], ALL[i + 1]])).answer, REFUSED, question);
        }
      }
      // And each part of the name alone. "Ishan" is left out: said alone, it
      // is how Ishaan sounds, and the answer gives his full name.
      for (const part of person.split(' ').filter((p) => p !== 'Ishan')) {
        assert.equal(closestNames(`${part} score`, ALL), null, part);
      }
    }
  });
});

describe('everyday ways to ask about a player, without any AI', () => {
  const teams = ['Pebble Pelicans', 'Monsoon Mantas'];
  const phrases = {
    playerBatting: ['how many runs did X make', 'how many runs has X made', 'how many runs did X get',
      'how many sixes has X hit', 'how is X doing', 'how is X playing', 'how did X bat', 'has X batted',
      'how was X dismissed', 'is X still batting', 'tell me about X', 'what about X',
      'so how many runs did X make today', 'how many boundaries did X hit'],
    playerBowling: ['how did X bowl', 'how many wickets did X get', 'how many wickets has X taken',
      'how many runs did X give', 'how many runs has X conceded'],
  };
  for (const [stat, questions] of Object.entries(phrases)) {
    for (const question of questions) {
      it(question, () => {
        const expected = { stat, params: { player: 'Mihir Galvanker' } };
        assert.deepEqual(keywordStat(question.replace('X', 'Mihir Galvanker'), teams), expected);
        const near = closestNames(question.replace('X', 'Mihir Galvanke'), teams);
        assert.equal(near.choices, null);
        assert.deepEqual(keywordStat(near.question, teams), expected);
        assert.equal(keywordStat(question.replace('X', 'Virat Kohli'), teams), null);
      });
    }
  }
});
