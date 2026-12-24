# The design system

One look on three surfaces: web, desktop, Android. The values are written once; each surface has its own
components, native to it, with the same names and the same behaviour.

## Where each thing lives

| What | Where |
|---|---|
| Values: colours (light and dark), type sizes, spacing, radii, durations, curves | one file, `design/tokens.json`; `node design/tokens.mjs` writes `web/src/tokens.css` from it, and `web/src/theme.css`, their names in Tailwind (the Rust and the Kotlin come with the screens that need them), and CI fails when a written file is out of date |
| The numbers of the mark, logo and loader | `design/poses.json`: the drawing of each surface gives the same ones, within 0.01 |
| Web components | `web/src/components/`, on Solid UI and UI SDK; the page that shows them, `web/components.html`, is not in the application |
| Desktop components | [gpui-design-system](https://github.com/KristenJestin/gpui-design-system), with Mélodie's theme |
| Android components | `android/`, one module for the components, on Compose |
| The reference of the web look | the branch `design/web-prototype`: accepted, frozen, never deleted |
| The reference of the window's look | the branch `design/window-prototype`: accepted, frozen, never deleted |

A generated file is never edited by hand. **No value is written in a screen**: a colour, a size or a duration
that is not a token is a defect. On the web `npm run values` finds them, and CI runs it.

**A text colour says in `design/tokens.json` which grounds it is written on** (`text-on`), and CI refuses a pair
under 4.5:1. The colour of thin things says it too (`line-on`), at 3:1. A screen that uses one on another ground
adds that ground there first.

## Components

- **A screen is made of components; it draws nothing itself.** A second, slightly different version of a
  component is a defect.
- What any application could use (button, menu, dialog, table, slider) goes to the kit on the desktop, by an
  issue and a pull request **in the kit's repository**, described without naming Mélodie. Mélodie uses a fixed
  tag of the kit and changes it in a pull request of its own.
- What only a music player needs (cover, waveform, track row, queue row, player bar) stays in Mélodie.
- A component exists on a surface when a screen needs it, not before.
- Each component is shown in all its states (rest, hover, focus, pressed, disabled, loading, playing), light
  and dark, on one page per surface that CI captures.

## The look

- Warm neutrals and **one pink, the primary colour, the same in light and in dark**: the main button of a page, a
  switch that is on, the focus ring, the logo, and the state of the music (what plays, what is liked).

  | Token | For |
  |---|---|
  | `primary`, with `primary-foreground` written on it | grounds: the main button, a switch that is on, a badge; and the logo |
  | `primary-line` | thin things: an icon that is on (like, shuffle), the progress and the waveform played, the focus ring, the line under a tab |
  | `primary-text` | the title of what plays: pink in dark, the ordinary text colour in light |

- **In light, pink is never a text colour**: `primary` and `primary-line` are on no `text-on` list. The title that
  plays stays black and semibold, and the mark that moves beside it says it plays: **a playing row always holds
  that mark**, in the queue and in the devices too.
- **In the window, an Omarchy theme brings its own colours**, and its accent takes the place of the pink.
  `primary-text` is then the accent where it reads at 4.5:1 on every ground, the ordinary text colour otherwise.
- On the pink, the tokens win over the web prototype: its light pink is the old, darker one, some of its playing
  rows have only a pink title, and its `--primary` is black or white.
- One main button per page. The other buttons stay neutral, and so do charts; in the window, the round play
  buttons (the player bar, a cover, a mix) are `primary` too. On a slider, the progress played is
  `primary-line`. The part played is not told by its colour alone, so `track` and `wave` are not on the `line-on`
  list: a progress bar or a waveform also gives the position another way, the elapsed time or the thumb.
- Hairlines and framed bands. No nested cards, no blur.
- Status colours always come with an icon or a word.
- Keyboard everywhere, a visible focus (one line of `ring`, a little away from the component: the same everywhere,
  but inside the edge on the rows of the window's lists and menu), a
  tooltip on every icon, readable at 200 % text.
- **The logo and the loading are one component**, the mark: at rest, waiting, progress, playing, done, server lost. No
  loading shows under 400 ms, and a word always comes with a state.

## Motion

Every change of state says where things come from and where they go. A screen that swaps without a transition is
not done.

| What | How |
|---|---|
| Menu folding, queue opening | the words fade, the icons stay, the content moves with it |
| Going to an album, an artist, the player | the cover travels from the tile to the page and back |
| Page change | a short settle, never a flash nor a skeleton under 150 ms |
| Lists: add, remove, reorder, filter, sort | the rows move to their new place; a removed one leaves |
| Menus, dialogs, tooltips, toasts | open from what opened them, close faster than they open |
| Next track | the cover and the title change together, the waveform grows |
| Like, play, switch, tab | answer under 100 ms, before the server does |

- 100–150 ms for an answer, 150–300 ms for a change of state, 300–400 ms for a page or a panel. One shared curve,
  no bounce.
- Interruptible: a second action during a motion turns it back from where it is.
- With "reduce motion", movements go and the fades stay.
- No frame lost: 60 a second on the web and the phone, 165 on the desktop.

## A new screen

A mock-up comes first, with its hard cases (long titles, empty, a thousand rows, no network, narrow), and the
maintainer accepts it before the code. A copy is frozen, the ticket points to it, and the captures of the pull
request are compared with it.
