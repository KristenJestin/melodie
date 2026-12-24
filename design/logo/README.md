# The mark of Mélodie

The accepted logo, "Crescendo": one line that rises twice, the second time higher, the end of it pink. **The same line
is the loader**: it waits, progresses, plays, ends, and falls flat when the server is lost.

| File | What |
|---|---|
| `index.html` | everything at once, light and dark: open it in a browser |
| `mark.js` | the drawing: `pose(state, t, p)` gives the line at a moment, `paint()` lays it on a canvas |
| `poses.json` | the numbers of `pose()` at a few moments, every tenth point as `[x, y, half width]`: a port in another language gives the same ones, within 0.01 |
| `mark.svg`, `mark-on-light.svg` | the mark alone, on a dark and on a light ground |
| `mark-mono.svg` | in one colour: notification, themed icon, car |
| `icon.svg`, `icon-small.svg` | the icon of the application; the second one, heavier, for 32 px and less |

`node build.cjs` writes the SVGs and `poses.json` from `mark.js`.

- **Colours**: the pink is `#fb749f` on both grounds; the ink is `#ecebe9` on dark, `#18181a` on light. Where a theme
  brings its own accent, the accent takes the place of the pink in the mark, never in the icon.
- **Small sizes are heavier**: `weight(size)`.
- **Nothing shows under 400 ms**: a wait shorter than that has no loader.
- **Reduced motion**: the mark is still. Progress goes on filling, a lost server is the flat line. A word always comes
  with the state.
- A state that changes in the middle of a motion starts from the line as it is, not from the rest.

This branch is frozen: it is never merged nor deleted.
