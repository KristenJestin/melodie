# The Android prototype

The accepted look of Mélodie on a phone, and in a car with Android Auto. **It is a reference, not a starting point**:
invented data, no sound, shortcuts everywhere. Its layouts, words and motion are taken over; its code is not.

**Open `index.html`.** On a computer, the buttons beside the phone choose the situation (no network, first start, nothing
on the server, long titles), the text size, the screen, the lock screen, the theme and the car. On a phone it takes the
whole screen, and they are in the settings.

| Page of the prototype | Files |
|---|---|
| home, search, library, album, artist, playlist, mix, likes, history, downloads, changes, settings | `app.js`, `nav.js` |
| small bar, full player, queue, lyrics, credits, devices, lock screen, notification, first start | `player.js`, `main.js` |
| Android Auto | `car.js`, `car.css` |

What was accepted, and is not obvious from a capture:

- **Three tabs**: home, search, library.
- **The player is one sheet**: small bar, full player, then queue, lyrics and credits. It follows the finger, both ways.
- **Sending the music to another device** is one touch away from every page: a button in the small bar, beside pause, opens the
  list of the devices and the volume of the one that plays. It takes the icon and the pink of the other device while the
  music is there. The heart is not in the small bar; it is in the full player, the notification and the lock screen.
- A swipe on the cover changes the track; in the queue, a handle reorders and a swipe to the left removes.
- The back gesture follows the finger; the cover travels between a tile and its page.
- The ground of the player takes a tint of the cover; the buttons keep the pink.
- **The same pink, `#fb749f`, in light and in dark**, with a dark ink on it. In light it is never a text colour: the title
  that plays stays black, with the moving mark beside it. Thin things (an icon that is on, the progress, the focus) take
  `#ec4580` there, to stay visible on white.
- The logo and the loader are `design/logo`.

**The car** imitates what Android Auto draws: the places, the shapes and the sizes are the system's. What is ours is the
four tabs, the lists and their pictures, the buttons like, shuffle and repeat, the words, the icon and one colour. A car
that connects takes the music from no other device until play is touched.

Never tried on a real phone nor in a real car.

`node build.mjs` writes `index.html`, once the packages of `design/web-prototype` are installed. This branch is frozen: it
is never merged nor deleted.
