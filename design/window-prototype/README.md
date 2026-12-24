# The window prototype

A mock-up of the redesigned desktop window, to be judged before any code of the window is written (#178). **It is a
reference, not a starting point**: invented data, no sound, shortcuts everywhere. Once accepted, its layouts, words and
motion are taken over; its code is not.

**Open `index.html`** in a browser, on a computer. It is one file and asks nothing of the network. The striped bar above the
window is not part of the product: it chooses the page, the situation, the theme and the width. The right edge of the
window can be pulled. The address keeps the choice, so `index.html#page=tracks&case=offline&theme=tokyo&w=700` opens there.

| File | What |
|---|---|
| `shell.js` | the window, its menu, the menus, dialogs, tooltips, `Ctrl K` |
| `pages.js` | home, library, one album, one artist, playlists, mixes, search, downloads, waiting changes, settings, sign-in |
| `player.js` | the player bar, the waveform, the queue, the full player, the devices |
| `list.js` | the lists that draw only what is seen, their selection, sort and drag |
| `store.js`, `data.js` | what each action does; 40,000 invented tracks |
| `base.js`, `app.css`, `main.js` | the covers, the mark, the cover that travels; the look; the keyboard and the cases |
| `mark.js` | the logo and loader, as on the branch `design/logo` |
| `omarchy-*.toml` | the colours of two Omarchy themes, one dark, one light |

`node build.mjs` writes `index.html`. It reads the colours, durations and curves in `../tokens.json`, makes the Omarchy themes
by the rules of `gpui-design-system`, and fails when a text or a thin line does not read (the pairs `text-on` and `line-on`).

The font is Inter (SIL Open Font License 1.1), the icons are Lucide (ISC).

This branch is never merged nor deleted.
