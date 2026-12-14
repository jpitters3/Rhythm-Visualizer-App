import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessName, proposeName } from '../../js/features/clients/name-guess.js';

const names = (email) => {
  const { firstName, lastName } = guessName(email);
  return [firstName, lastName];
};

test('separated names, either order', () => {
  assert.deepEqual(names('layla.williams@gmail.com'), ['Layla', 'Williams']);
  assert.deepEqual(names('williams.layla@gmail.com'), ['Layla', 'Williams']);
  assert.deepEqual(names('aman.ari2310@gmail.com'), ['Aman', 'Ari']);
  assert.deepEqual(names('mary_jones-1@x.com'), ['Mary', 'Jones']);
});

test('run-together names split on a known first name', () => {
  assert.deepEqual(names('williamslayla@gmail.com'), ['Layla', 'Williams']);
  assert.deepEqual(names('laylawilliams@gmail.com'), ['Layla', 'Williams']);
  assert.deepEqual(names('johnsmith88@gmail.com'), ['John', 'Smith']);
});

test('a lone first name, digits and plus-tags dropped', () => {
  assert.deepEqual(names('rohit9301@gmail.com'), ['Rohit', '']);
  assert.deepEqual(names('sarah+handpan@gmail.com'), ['Sarah', '']);
});

test('filler words are not names', () => {
  assert.deepEqual(names('rosho.studio@gmail.com'), ['Rosho', '']);
  assert.deepEqual(names('info@example.com'), ['', '']);
  assert.deepEqual(names('handpan.music@example.com'), ['', '']);
});

test('an initial gives a last name only', () => {
  assert.deepEqual(names('j.pitters@gmail.com'), ['', 'Pitters']);
});

test('no guess for unknown single words', () => {
  const g = guessName('xqzv1234@gmail.com');
  assert.deepEqual([g.firstName, g.lastName, g.guessed], ['', '', false]);
  assert.equal(guessName('panafide.viability218@passmail.net').guessed, true); // alias words, admin reviews it
});

test('profile names win; a guess only fills blanks', () => {
  assert.deepEqual(proposeName({ email: 'layla.williams@x.com', firstName: 'Lay', lastName: 'W' }),
    { firstName: 'Lay', lastName: 'W', source: 'profile' });
  assert.deepEqual(proposeName({ email: 'dubnitzkyavital@gmail.com', firstName: 'Avital', lastName: '' }),
    { firstName: 'Avital', lastName: 'Dubnitzky', source: 'mixed' });
  assert.deepEqual(proposeName({ email: 'panafide.viability218@passmail.net', firstName: 'Tracy', lastName: '' }),
    { firstName: 'Tracy', lastName: '', source: 'profile' });
  assert.deepEqual(proposeName({ email: 'williamslayla@gmail.com' }),
    { firstName: 'Layla', lastName: 'Williams', source: 'guess' });
  assert.deepEqual(proposeName({ email: 'xqzv@gmail.com' }),
    { firstName: '', lastName: '', source: 'none' });
});
