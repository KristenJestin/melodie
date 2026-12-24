# The logo of Mélodie

One line that rises twice, the second time higher, its end pink. The drawing was accepted on the branch
`design/logo` (frozen), which also holds its movement; the marks and the icons here are its files, byte
for byte. The SVGs of this folder are the source of every other file, generated from them with
`tools/brand.sh`, and committed.

| Source | For |
| --- | --- |
| `mark.svg` | the mark alone, for a dark background (the default) |
| `mark-on-light.svg` | the mark alone, for a light background |
| `mark-mono.svg` | the mark in one colour: a notification, a themed icon, a car |
| `icon.svg` | the icon: the mark on a dark rounded square; the desktop entry's icon (`dist/melodie.svg`) |
| `icon-small.svg` | the same icon with a heavier line, for 32 pixels and less |
| `screen.svg` | the waveform of the track playing above a shelf of albums, drawn (no capture, invented albums), on a transparent ground |
| `social-preview.svg` | the social preview of the repository and the banner of the README: the mark, the name, the tagline, and `screen.svg` under them |

The colours: the pink `#fb749f`, the same on dark and on light; the rest of the line `#ecebe9` on dark,
`#18181a` on light; the dark of the icon `#14120f`. The social preview has its plum black `#181216`, and
the name in cream `#ece5d8`.

## What is generated

- `png/`: the icon at 128, 256 and 512 pixels (`icon-*.png`), `social-preview.png` and `screen.png`.
- `dist/melodie.svg`: a copy of `icon.svg`, the icon the desktop entry names and the archive
  installs.

The PNGs are rendered by `rsvg-convert` (librsvg). The text of the social preview is drawn with the
fonts of [`fonts/`](fonts) only (Young Serif for the name, Open Sauce Sans, JetBrains Mono), found
through a fontconfig made for the run: no font of the machine is used.

`png/social-preview.png` is the social preview of the repository: it is uploaded by hand in the
repository's settings on GitHub (Settings, General, Social preview), as GitHub offers no other way.
