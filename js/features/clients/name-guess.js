// Guesses a person's first and last name from their email address, for the
// Clients page's Tekmatix sync review (js/features/clients/clients-sync.js). A guess is only a
// starting point: the admin checks it before anything is sent.
//   layla.williams@…  → Layla Williams     williamslayla@…  → Layla Williams
//   aman.ari2310@…    → Aman Ari           rosho.studio@…   → Rosho

const FIRST_NAMES = new Set(`
aaron abby abdul abigail adam adrian aiden aisha alan alana albert alejandro alex alexa alexander alexandra
alexis ali alice alicia alina alison amanda amar amber amelia amir amit amy ana anabel anand andre andrea
andreas andrew andy angela angelica angie anita ann anna anne annie anthony anton antonio anya april arjun
arthur asha ashley aubrey audrey ava avery avi avital ayesha barbara beatrice becky bella ben benjamin
bernard beth bethany betty bianca bill billy blake bob bonnie brad bradley brandon brenda brendan brian
bridget brittany brooke bruce bruno bryan caitlin caleb cameron camila carl carla carlos carmen carol
caroline carolyn casey cassandra catherine cathy cecilia celine chad charles charlie charlotte chelsea
cheryl chloe chris christian christina christine christopher cindy claire clara claudia cody colin connor
craig crystal cynthia dan dana daniel daniela danielle danny dante darren dave david dawn dean debbie
deborah denise dennis derek devon diana diane diego dmitri dominic don donald donna doris dorothy douglas
dylan eddie edith edward eileen elena eli elias elijah elisa elizabeth ella ellen ellie elsa emil emily
emma eric erica erik erin esther ethan eva evan eve evelyn faith farah fatima felix fernando fiona frances
francesca francis frank fred freya gabriel gabriela gabrielle gail gary gavin gemma george georgia gerald
gina giovanni gloria grace graham greg gregory gwen hailey hana hannah harold harper harry hassan hazel
heather heidi helen henry holly hope hugo ian igor ilana imogen ines ingrid irene irina isaac isabel
isabella isla ivan ivy jack jackie jacob jade jake james jamie jan jane janet janice jasmine jason
javier jay jean jeff jeffrey jen jenna jennifer jenny jeremy jerry jesse jessica jill jim jimmy jo joan
joanna joe joel johan john johnny jon jonah jonathan jordan jorge jose joseph josh joshua joy joyce juan
judith judy julia julian julie june justin kai karen karim karina kate katherine kathleen kathy katie
kayla keith kelly ken kenneth kevin kim kimberly kira kirsten kyle lana lara laura lauren layla leah lee
leila lena leo leon leonard lewis liam lila lily linda lindsay lisa liz logan lorenzo louis louise luca
lucas lucia lucy luis luke luna lydia lynn madeline madison maggie maia mallory manuel marc marcel marco
marcus margaret maria mariana marie marina mario marisa mark marta martha martin mary mason matt matthew
max maya megan mei melanie melissa mia michael michelle miguel mike mila miles milo mira miriam mohamed
mohammed molly monica morgan muhammad nadia naomi natalia natalie nathan neha neil nicholas nick nicola
nicole nikhil nina noah noel nora oliver olivia omar oscar owen pablo pam pamela paola patricia patrick
paul paula pedro penny peter philip phoebe pierre poppy priya rachel rafael rahul raj ramon randy raphael
ravi ray rebecca reza ricardo richard rick rita rob robert roberto robin rohan rohit roman ron ronald
rosa rose ross ruby ruth ryan sabrina sally sam samantha samir samuel sandra sara sarah sasha scott sean
sebastian selena seth shane shannon sharon shawn sheila shirley simon sofia sophia sophie stacy stella
stephanie stephen steve steven sue susan suzanne sylvia tamara tanya tara ted teresa terry theo theresa
thomas tiffany tim timothy tina todd tom tommy tony tracy travis trevor tyler valentina valerie vanessa
victor victoria vikram vincent violet vivian walter wanda wayne wendy will william willow xavier yara
yasmin yuki yusuf zach zachary zara zoe
`.trim().split(/\s+/));

const SURNAMES = new Set(`
adams ahmed ali allen anderson bailey baker barnes bell bennett brooks brown butler campbell carter chen
clark collins cook cooper cox cruz davies davis diaz edwards evans fisher flores foster garcia gomez
gonzalez gray green griffin gupta hall harris hayes henderson hernandez hill howard hughes jackson james
jenkins johnson jones kelly khan kim king kumar lee lewis long lopez martin martinez miller mitchell moore
morgan morris murphy myers nguyen nelson parker patel perez perry peterson phillips powell price ramirez
reed reyes richardson rivera roberts robinson rodriguez rogers ross russell sanchez sanders scott shah
sharma singh smith stewart sullivan taylor thomas thompson torres turner walker ward watson white
williams wilson wood wright young
`.trim().split(/\s+/));

// Words that turn up in addresses but aren't names.
const NOT_NAMES = new Set(`
admin art arts band beats contact design dev drum drums family hand handpan hello hey info lessons mail
media music musician official pan panafide shop studio studios team the tunes web
`.trim().split(/\s+/));

const capitalize = (s) => s ? s[0].toUpperCase() + s.slice(1) : '';

// Split a run-together word ("williamslayla") into first + last, if a known
// first name sits at either end. Higher score = more convincing.
function splitRunTogether(word) {
  let best = null;
  for (let i = 2; i <= word.length - 2; i++) {
    const head = word.slice(0, i);
    const tail = word.slice(i);
    for (const [first, last] of [[head, tail], [tail, head]]) {
      if (!FIRST_NAMES.has(first) || last.length < 2 || NOT_NAMES.has(last)) continue;
      const score = 2 + (SURNAMES.has(last) ? 2 : 0) + (FIRST_NAMES.has(last) ? -1 : 0) + Math.min(first.length, 6) / 10;
      if (!best || score > best.score) best = { first, last, score };
    }
  }
  return best;
}

// Returns { firstName, lastName, guessed } — guessed is false when nothing
// convincing was found (both names blank).
export function guessName(email) {
  const local = String(email ?? '').split('@')[0].split('+')[0].toLowerCase();
  const words = local.split(/[._-]+/)
    .map(w => w.replace(/[^a-z]/g, ''))
    .filter(w => w.length > 0 && !NOT_NAMES.has(w));

  if (words.length >= 2) {
    const [a, b] = [words[0], words[words.length - 1]];
    if (a.length === 1 && b.length > 1) return { firstName: '', lastName: capitalize(b), guessed: true }; // j.smith
    const flipped = FIRST_NAMES.has(b) && !FIRST_NAMES.has(a);
    const [first, last] = flipped ? [b, a] : [a, b];
    return { firstName: capitalize(first), lastName: capitalize(last), guessed: true };
  }

  const word = words[0];
  if (!word || word.length < 2) return { firstName: '', lastName: '', guessed: false };
  if (FIRST_NAMES.has(word)) return { firstName: capitalize(word), lastName: '', guessed: true };
  const split = splitRunTogether(word);
  if (split) return { firstName: capitalize(split.first), lastName: capitalize(split.last), guessed: true };
  // One unknown word next to removed filler ("rosho.studio") is likely a first name.
  if (local.split(/[._-]+/).length > 1) return { firstName: capitalize(word), lastName: '', guessed: true };
  return { firstName: '', lastName: '', guessed: false };
}

// The names to send for one account: the profile's own names win; a guess
// only fills a blank, and a last name is taken from the email when the
// profile's first name appears in it ("dubnitzkyavital" + "Avital").
export function proposeName({ email, firstName, lastName }) {
  const first = (firstName ?? '').trim();
  const last = (lastName ?? '').trim();
  if (first && last) return { firstName: first, lastName: last, source: 'profile' };

  if (first && !last) {
    const local = String(email ?? '').split('@')[0].toLowerCase().replace(/[^a-z]/g, '');
    const at = local.indexOf(first.toLowerCase());
    const rest = at >= 0 ? (local.slice(0, at) + local.slice(at + first.length)) : '';
    const restLast = rest.length >= 2 && !NOT_NAMES.has(rest) ? capitalize(rest) : '';
    return { firstName: first, lastName: restLast, source: restLast ? 'mixed' : 'profile' };
  }

  const guess = guessName(email);
  return { firstName: guess.firstName, lastName: last || guess.lastName, source: guess.guessed ? 'guess' : 'none' };
}
