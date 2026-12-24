// Release notes shown at #release-notes (js/features/release-notes/release-notes.js). Newest week first.
// `summary`: a few short lines (Summary view). `features`: the same week grouped
// by feature, in more detail (Detailed view). Written for players, not developers.

export const RELEASES = [
  {
    week: '2026-12-21',
    summary: [
      'The Studio opens in Read mode, just the music. Switch to Edit (the pencil on phones) to change it.',
      'Hold a measure number to select several measures, then colour, delete or drag them together.',
      'Panafide tells you when a new version is out, and shows you what’s new after you refresh.',
      'Copy and paste keep each note’s hand and flam, and playback keeps time on a locked iPhone.',
    ],
    features: [
      {
        title: 'Read and Edit',
        notes: [
          'The Studio now opens in Read mode: the music, a number beside each measure and one row of counts that stays at the top as you scroll. Tapping cells, typing and tapping the pan change nothing, so you can play along without editing by accident.',
          'Switch to Edit with Read | Edit beside the phrase name, or the pencil on phones. The Studio always opens in Read.',
          'In Edit, the note tools appear at the bottom of the grid when you select a cell, instead of covering the play bar. On phones they take the pan’s place, with no empty space below them.',
          'Every other line of measures is lightly shaded, so your eye follows the line across.',
          'Measures side by side line up, even when one has a section name above it.',
        ],
        images: [
          { src: 'release-notes/2026-12-21/read-mode.webp', alt: 'The Studio in Read mode: four measures of notes, a number beside each and one row of counts at the top', caption: 'Read: just the music' },
          { src: 'release-notes/2026-12-21/edit-tools.webp', alt: 'The Studio in Edit mode with a note selected and the note tools along the bottom of the grid', caption: 'Edit: the note tools sit at the bottom of the grid' },
        ],
      },
      {
        title: 'Measures',
        notes: [
          'In Edit, tap a measure’s number to colour it, name it or delete it. Delete measure has moved here from the note tools.',
          'On phones, tapping another measure’s number moves to that measure instead of adding it to the selection.',
          'Hold a measure’s number to select several: checkboxes appear, and a tap on any measure checks or unchecks it. Colour, name or delete the checked measures together.',
          'Drag any checked measure to move them all at once. Measures that were apart come together, in their order, and one undo puts everything back.',
        ],
        images: [
          { src: 'release-notes/2026-12-21/measure-multi-select.webp', alt: 'Measures 1 and 3 checked and coloured blue, with a window showing 2 selected, colours, a section name field and Delete 2 measures', caption: 'Hold a measure number to select several' },
        ],
      },
      {
        title: 'New versions',
        notes: [
          'When a new version of Panafide is out, a banner across the top offers Refresh. Your latest changes are saved first.',
          'After an update that comes with new release notes, Panafide opens them once, so you see what changed. Until you’ve read them, the account menu marks Release notes as New.',
        ],
        images: [
          { src: 'release-notes/2026-12-21/new-version.webp', alt: 'A gold banner across the top reading “A new version of Panafide is ready. Refresh to get it.” with a Refresh button', caption: 'A new version is out' },
        ],
      },
      {
        title: 'Playing and editing',
        notes: [
          'Copy and paste keep each note’s hand (left or right) and its flam.',
          'Playback keeps time with an iPhone locked or its screen off, instead of playing beats late and bunched together.',
          'Fixed: some notes on some handpans were silent (among them A#, C#5, D5, F5 and G5, and two Dings), mostly on custom handpans.',
          'Fixed: pressing Save just after an edit saved the phrase twice, and the save cloud showed the wrong message.',
        ],
      },
    ],
  },
  {
    week: '2026-12-14',
    summary: [
      'Phrases keep their earlier versions: look back through them and restore any one.',
      'Save and Save As… in the phrase menu, and a cloud beside the title that shows whether your phrase is saved.',
      'A phrase changed in another tab or on another device is never saved over: your edits are kept as a “v2” copy.',
      'The Library has been rebuilt, with folders inside folders.',
      'Panafide opens faster, and makes room for a side panel without squeezing the header or play bar.',
    ],
    features: [
      {
        title: 'Version history',
        notes: [
          'Each phrase keeps its earlier versions. Open Version history from the phrase menu: on desktop, step through them with the arrows under the title; on phones, pick one from a timeline.',
          'Restore puts an earlier version back, and the version it replaces is kept too, so nothing is lost.',
          'Free members see the last 3 versions; Panafide+ members see them all.',
        ],
      },
      {
        title: 'Saving',
        notes: [
          'The phrase menu has Save, which saves under the phrase’s name and keeps a version labelled Saved, and Save As…, which asks for a new name.',
          'A cloud beside the title shows how your phrase stands: saved, saved as a new version, no change since the last version, not saved yet, or (in red) couldn’t reach the server.',
          'If the phrase was changed, renamed or deleted in another tab or on another device, your edits are saved as a copy (“Groove v2”) instead of over it. Open original takes you back to the other one.',
        ],
      },
      {
        title: 'Library',
        notes: [
          'Folders can hold folders. The path at the top shows where you are; tap any part of it to go back up.',
          'Move folders with Move… or by dragging them. Folder cards say what’s inside, like “3 items, 1 folder”.',
          'Deleting a folder moves what was in it up one level, instead of to the top.',
          'Moves show straight away, and renaming, archiving or deleting no longer reloads the whole page.',
          'New folder, rename, duplicate and delete use Panafide’s own windows instead of the browser’s.',
        ],
      },
      {
        title: 'Faster and tidier',
        notes: [
          'Panafide opens faster: each screen loads the first time you visit it, instead of everything at once.',
          'With a side panel open (Composer, Courses), the header and the play bar make room instead of overlapping, and the Studio toolbar switches to icons only when it runs short of space.',
          'On iPhone, dark mode no longer flashes white.',
        ],
      },
    ],
  },
  {
    week: '2026-12-07',
    summary: [
      'Sign in with Google, a code sent to your email, or a passkey (Face ID, fingerprint or device PIN).',
      'Course creators can tell their students when new lessons are published.',
      'Flip a note between the top and bottom of the pan with one button, in Calibrate and in setup.',
    ],
    features: [
      {
        title: 'New ways to sign in',
        notes: [
          'Continue with Google: one tap, no password. New accounts take your name from Google.',
          'Forgot your password? Choose “Email me a code instead” and type the code we send you.',
          'Sign in with a passkey: Face ID, your fingerprint or your device PIN, with no email or password to type. Add one under Account settings → Passkeys, where you can also see and remove your passkeys.',
          'If this device has no passkey yet, Sign in with a passkey shows how to add one.',
          'The sign-in window is cleaner, with a show-password eye, and signing in always takes you to the Studio.',
        ],
        images: [
          { src: 'release-notes/2026-12-07/sign-in.webp', alt: 'Sign-in window with Continue with Google, Sign in with a passkey and an Email field', caption: 'The new sign-in window' },
          { src: 'release-notes/2026-12-07/passkey-help.webp', alt: 'Sign-in window showing a “No passkey yet?” card with three steps to add one', caption: 'No passkey yet? Here’s how to add one' },
          { src: 'release-notes/2026-12-07/passkeys-settings.webp', alt: 'Passkeys section of Account settings with one passkey and an Add a passkey on this device button', caption: 'Account settings → Passkeys' },
        ],
      },
      {
        title: 'New lesson announcements',
        notes: [
          'When a course creator saves a course with newly published lessons, Panafide asks “Tell your students?”, lists the new lessons and lets them add a note.',
          'Send gives every student who unlocked the course a notification and an email. Students can turn either off under “New course lessons” in their settings.',
          'Don’t notify publishes quietly. Closing the window asks again on the next save.',
        ],
        images: [
          { src: 'release-notes/2026-12-07/course-update-dialog.webp', alt: '“Tell your students?” window listing two new lessons with an optional note', caption: 'Course creators: tell students about new lessons' },
          { src: 'release-notes/2026-12-07/course-update-notification.webp', alt: 'Notification reading “2 new lessons in Grooves for Beginners” with the creator’s note', caption: 'What students see' },
        ],
      },
      {
        title: 'Calibrate',
        notes: [
          'The selected note has a Flip button in its header, which moves it between the top and the bottom of the pan. It keeps its pitch, number and recording. On phones it no longer hides under More.',
          'With a bottom photo, flipping a note to the bottom opens the Bottom view with the note selected, ready to drag into place.',
          'Setup has a Flip button too, once the Ding is placed: the next note you place goes on the side showing.',
        ],
        images: [
          { src: 'release-notes/2026-12-07/calibrate-flip.webp', alt: 'Calibrate on a phone with Bb3 selected and the Flip button in the note’s header', caption: 'Flip sits next to Next note', phone: true },
        ],
      },
    ],
  },
  {
    week: '2026-11-30',
    summary: [
      'Calibrate has been rebuilt: one note panel, a strip of notes under the pan, and handles to stretch and turn notes.',
      'Record your own pan’s sound for any note, right in Calibrate.',
      'Share a handpan with a link, and keep your handpans in the new My Handpans panel.',
      'The first tap in the Studio now plays straight away, and iPhones play sound with the silent switch on.',
      'Course sections fold up in the courses panel, and a lesson’s phrase opens the Studio with one click.',
    ],
    features: [
      {
        title: 'Calibrate, rebuilt',
        notes: [
          'Calibrate is now one screen: tap a note on the pan and its settings open in a panel beside it (a sheet from the bottom on phones). The old five-step wizard is gone.',
          'A strip of all your notes sits under the pan. Tap a chip to jump to that note, or use Next note to go through them in order.',
          'The selected note has handles on the pan: stretch it across, stretch it down, or turn it. On a phone you can also pinch to resize and twist to turn.',
          'A new Shape slider makes a note rounder or longer, and Size keeps its shape while it grows.',
          'Bottom notes now appear as arcs around the rim of the pan, so you see the whole instrument in one view. Switch to the Bottom view to move them closer to or further from the centre.',
          'Add note asks whether the new note is on the top or the bottom, and guesses its pitch from the notes around it.',
          'A note placed on the wrong side can be moved with the new Top / Bottom switch; it keeps its pitch, number and recording.',
          'Delete is now a button in the note’s header, and it asks before deleting.',
          'Changes save themselves, and if a save fails, Calibrate tries again before telling you.',
          'Fixed: on phones, tapping some notes opened their settings and closed them again straight away.',
        ],
      },
      {
        title: 'Your own pan’s sound',
        notes: [
          'Record or replace the sound of any note, including the Ding, from Calibrate: strike the note once, listen back, and save. That note then plays your own pan.',
          'Recordings are kept as a library and shared between your handpans, so duplicating a handpan doesn’t duplicate its sounds.',
          'Saving a handpan’s layout never disconnects a sound you recorded elsewhere.',
        ],
      },
      {
        title: 'My Handpans and sharing',
        notes: [
          'My Handpans is now a side panel of photo cards, with Use, Calibrate, Duplicate, reorder and delete on each one.',
          'Share a handpan with a link, with or without its sounds. Anyone who opens the link sees a preview and can add a copy to their own handpans. You can stop sharing at any time and see how many people added it.',
          'Handpan photos are cropped to a circle right in your browser, and lists show small thumbnails, so they load much faster.',
          'The setup wizard now uses Calibrate’s layout, and Save & Fine-tune takes you straight to the first note without its own recording.',
        ],
      },
      {
        title: 'Sound',
        notes: [
          'The pan’s sounds load as soon as the app opens, so the first tap plays instead of the first few taps being silent. (On iPhone the very first tap sounds when your finger lifts, a rule of Safari’s.)',
          'iPhones now play sound with the silent switch on.',
          'Sound comes back by itself after a phone call or Siri on iPhone.',
        ],
      },
      {
        title: 'Courses and lessons',
        notes: [
          'Course sections fold up in the courses panel. Folded sections stay folded on your device, and a lesson you open in a folded section unfolds it.',
          'Click a lesson’s phrase preview to open it in the Studio, on desktop as well as phones.',
          'Course creators get Edit lesson, which opens the course editor right at that lesson, plus separate Update phrase and save-description buttons. Saving no longer collapses the lesson.',
          'The courses panel no longer spills past its edge with long section titles.',
        ],
      },
      {
        title: 'Chords',
        notes: [
          'A song started before your handpan’s scale had loaded is no longer lost.',
        ],
      },
    ],
  },
  {
    week: '2026-11-23',
    summary: [
      'New Play Along mode (Panafide+): your phrase as a two-lane handpan tab falling onto the real pan.',
      'Playback can start from any step.',
      'Lessons can link straight to a Handpan Game.',
      'Panafide+ now has a yearly plan, and checkout accepts promotion codes.',
    ],
    features: [
      {
        title: 'Play Along mode (Panafide+)',
        notes: [
          'Your phrase becomes a handpan tab: left- and right-hand lanes fall towards a line above the pan, rings close in on the next notes, and chords get a band and a lit shape.',
          'It’s timed to the sound you hear, counts in using the phrase’s real time signature, and lets you scrub by dragging, scrolling or with the arrow keys (it snaps to beats). Change the tempo without leaving it.',
          'Open it from either handpan menu.',
        ],
      },
      {
        title: 'Playback',
        notes: [
          'Play starts from the selected step, with the beat count and highlights in step from the first note.',
        ],
      },
      {
        title: 'Courses',
        notes: [
          'A lesson can include a button that opens a Handpan Game or another part of Panafide directly, such as “Play Rhythm by Ear”.',
          'Course creators have a new full-page Course Creator.',
        ],
      },
      {
        title: 'Plans',
        notes: [
          'Panafide+ can be paid monthly or yearly.',
          'Checkout accepts promotion codes.',
        ],
      },
    ],
  },
  {
    week: '2026-11-16',
    summary: [
      'New game: Rhythm by Ear. Hear a rhythm, then build it on the grid.',
      'Measures can be coloured, named and dragged into a new order.',
    ],
    features: [
      {
        title: 'Rhythm by Ear',
        notes: [
          'A hidden phrase plays after a shaker count-in; rebuild it on the grid with Ding, Tak and Slap taps, play your version back, then check it.',
          '17 levels that add more Dings and accents as you go. Real rhythms such as the tresillo, the habanera and the clave are used wherever they fit, and named once you solve them.',
          'Made for phones: play one-handed without scrolling, with the tempo shown as you play.',
        ],
      },
      {
        title: 'Measure sections',
        notes: [
          'Click a measure (long-press on touch) to give it a colour and a section name, such as Verse or Chorus. Select several at once with Shift or Ctrl, or by tapping to extend.',
          'Drag a measure, or a run of selected measures, to move it; the others slide aside. Sections are saved with the phrase.',
        ],
      },
      {
        title: 'Fixes',
        notes: [
          'The selection ring on a measure no longer gets clipped at the top of the grid.',
          'A fading flash card no longer blocks clicks when the app opens.',
        ],
      },
    ],
  },
  {
    week: '2026-11-09',
    summary: [
      'The Studio has been redesigned, with a new look in light and dark.',
      'New Free play mode: just the handpan, nothing else on screen.',
      'Phrases save themselves as you work.',
      'New Panafide logo and a new light theme, Raked Gravel.',
      'Members can pause, cancel or resume their subscription themselves.',
      'Free members can make one custom handpan scale.',
    ],
    features: [
      {
        title: 'Studio redesign',
        notes: [
          'A new soft light theme and an ink-and-brass dark theme; dark is now the default. Purple is retired, and Raked Gravel joins as a calm light theme.',
          'The header shows the Panafide wordmark and whether your phrase is saved. The scale, the labels switch and + Measure sit together in the header.',
          'A row of notation tools, and tiles for Chords and Pan Hero.',
          'A divider between the grid and the handpan, with a grip and snap points, lets you choose how much of each you see. The handpan never shrinks below a playable size.',
          'Follow: the grid scrolls along with playback, or switch it off to keep the grid still. Scrolling yourself pauses following until you turn it back on.',
          'The selected step is highlighted on the grid and on the pan, with a legend showing which hand is which.',
          'Compose mode is renamed Auto-advance and sits beside Follow.',
          'Bottom notes take the numbers-or-pitches setting like the top notes, and chord shapes are drawn from your real handpan’s layout.',
          'The settings drawer is refreshed, with the labels switch available everywhere.',
        ],
      },
      {
        title: 'Free play',
        notes: [
          'A Free play tile hides the grid and composing tools and lets the handpan fill the screen. The scale, labels, Chords and the metronome stay, so you can play along to a beat. Nothing you play is written to the grid.',
        ],
      },
      {
        title: 'Saving',
        notes: [
          'Phrases save themselves about two seconds after you stop editing, and before you switch phrases or leave. Prefer to save by hand? Turn auto-save off in your account settings and the Save button comes back.',
          '“Saved” appears briefly after each save.',
          'Fixed: deleting a phrase right after saving it.',
        ],
      },
      {
        title: 'Plans and membership',
        notes: [
          'A plans comparison shows what each plan includes, with your current plan highlighted.',
          'Members can pause for up to three months, cancel, or undo a cancellation themselves, and the banner explains what’s happening instead of nagging.',
          'Members get a Panafide+ badge.',
          'Free members can create one custom handpan scale.',
        ],
      },
      {
        title: 'Look and feel',
        notes: [
          'A new Panafide logo in the header, on app icons and as the browser icon.',
          'A tidier mobile header that fits narrow phones.',
        ],
      },
      {
        title: 'Games',
        notes: [
          'The games’ play controls sit at the bottom of the screen, like the Studio’s.',
        ],
      },
    ],
  },
  {
    week: '2026-11-02',
    summary: [
      'Plans are now Panafide+ and Panafide Pro. Pan Hero needs Panafide+.',
    ],
    features: [
      {
        title: 'Plans',
        notes: [
          'Panafide+ is the plan you can buy; Panafide Pro is in early access by invitation.',
          'Pan Hero is now a Panafide+ feature, and the AI Assistant is the first Pro feature.',
        ],
      },
    ],
  },
  {
    week: '2026-10-26',
    summary: [
      'Chords move into a side panel, with a song builder.',
      'The metronome is in the controls.',
    ],
    features: [
      {
        title: 'Chords',
        notes: [
          'Chords now open in a side panel next to the pan instead of a pop-up.',
          'Build a song from chords, organised into sections.',
        ],
      },
      {
        title: 'Controls',
        notes: [
          'The metronome is part of the main controls.',
        ],
      },
    ],
  },
  {
    week: '2026-10-19',
    summary: [
      'Faster first Play, and a round of reliability fixes across the Library, phrases and courses.',
    ],
    features: [
      {
        title: 'Speed',
        notes: [
          'The first Play no longer waits for every scale’s sounds to load, only your own.',
        ],
      },
      {
        title: 'Fixes',
        notes: [
          'The name you enter at sign-up is kept.',
          'Switching Library tabs while it loads no longer jumps you back to the first one.',
          'The phrase list stays put while your phrases load, and says so when you have none.',
          'Searching a course’s lessons keeps your search when the list refreshes.',
          'Newly saved goals no longer get replaced by old ones.',
          'The Chord Wheel’s buttons wait while the wheel is spinning.',
        ],
      },
    ],
  },
  {
    week: '2026-10-12',
    summary: [
      'New game: Chord Play Along.',
    ],
    features: [
      {
        title: 'Chord Play Along',
        notes: [
          'A new Handpan Game: hear a chord played as an arpeggio, echo it back on your own handpan, and get graded as you play, with animations and sounds to keep you going.',
          'Later in the week: it no longer jumps back to the start on its own, and the chord preview highlight fades out gently.',
        ],
      },
      {
        title: 'Fixes',
        notes: [
          'Presentation mode’s controls fit on phone screens.',
          'The background image loads faster.',
        ],
      },
    ],
  },
  {
    week: '2026-10-05',
    summary: [
      'New game: Create Your Own Rhythm.',
      'Chord shapes can be shown in the Studio.',
    ],
    features: [
      {
        title: 'Create Your Own Rhythm',
        notes: [
          'A new Handpan Game: clap an 8-beat rhythm against the metronome, or just tap the beats you want to accent, then play it on your handpan. Harmonise it with the Chord Wheel or send it to the Studio.',
          'Adjustable snap sensitivity for phones.',
        ],
      },
      {
        title: 'Studio',
        notes: [
          'A new option shows chord shapes in the Studio.',
          'With Caps Lock on, clicking a grid cell sets it to Ding.',
        ],
      },
      {
        title: 'Chord Wheel',
        notes: [
          'Each chord has its own colour, cards highlight in that colour, and on phones the wheel or cards scroll into view.',
          'Sending a chord to the Studio no longer plays it.',
          'The flip-the-handpan button is back, and the game shows bottom notes as arcs.',
        ],
      },
    ],
  },
  {
    week: '2026-09-28',
    summary: [
      'New game: Chord Wheel.',
      'Make a lesson’s phrase and tempo your own.',
    ],
    features: [
      {
        title: 'Chord Wheel',
        notes: [
          'A new Handpan Game: spin the wheel for four chords, put them in the order you like, and send the progression to the Studio.',
        ],
      },
      {
        title: 'Lessons',
        notes: [
          'Change a lesson’s phrase or tempo to suit you; Panafide keeps your version for that lesson, and you can reset to the original at any time.',
          'Lessons without a description no longer show an empty box.',
        ],
      },
      {
        title: 'Fixes',
        notes: [
          'Your browser no longer offers to save a password for fields that aren’t passwords.',
        ],
      },
    ],
  },
  {
    week: '2026-09-21',
    summary: [
      'Search and filter the course marketplace, even before you sign in.',
      'Measure settings move to the transport bar.',
    ],
    features: [
      {
        title: 'Courses',
        notes: [
          'The course marketplace has search and filters, and you can browse it without an account.',
          'Courses can have a banner image.',
          'Lessons open expanded.',
        ],
      },
      {
        title: 'Studio',
        notes: [
          'Measure settings live in the transport bar, with a metronome menu for the click, subdivisions and tap tempo.',
          'Fixed: a phrase’s settings could save to a different phrase.',
        ],
      },
    ],
  },
  {
    week: '2026-09-07',
    summary: [
      'The Handpan Games hub arrives.',
    ],
    features: [
      {
        title: 'Handpan Games',
        notes: [
          'A new Games area to practise handpan skills through play, starting with its hub.',
        ],
      },
      {
        title: 'Fixes',
        notes: [
          'Duplicating something no longer links the copy to the original.',
        ],
      },
    ],
  },
  {
    week: '2026-08-31',
    summary: [
      'New: Pan Hero, falling notes over your handpan.',
    ],
    features: [
      {
        title: 'Pan Hero',
        notes: [
          'Your phrase’s notes fall in lanes straight onto the tonefields they belong to, reaching each one as it plays, so you can see what to play and when.',
        ],
      },
      {
        title: 'Speed',
        notes: [
          'Smoother performance on desktop.',
        ],
      },
    ],
  },
];
