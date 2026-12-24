# The web prototype

The accepted look of Mélodie's web pages: the music and the administration. **It is a reference, not a starting
point**: a single page, invented data, shortcuts everywhere. Its tokens, components, layouts, words and motion are
taken over; its code is not.

- `src/app.css`: the tokens, light and dark.
- `src/components/`: the shell, the player, the track rows, the covers, the charts.
- `src/pages/`: the pages; `src/lib/nav.ts` holds their menus.

`pnpm install && pnpm build` writes one HTML file in `dist/`. This branch is frozen: it is never merged nor deleted.
