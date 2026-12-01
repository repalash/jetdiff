# The start page's picture as a designed image

The start page shows a painting for now (0.2.3: Boudin in a light theme, Heade in a dark one; `docs/welcome-light.webp`,
`docs/welcome-dark.webp`). The owner wants a designed image instead, made from jetdiff's own shapes with photographs
inside them, and will refine it with an image model before it goes in.

100 designs were made (10 layouts, each in 10 variations of photograph, treatment and theme). The owner likes two, kept
in `docs/welcome-designs/` (not served):

- `design-39.webp`: a light app window over a watercolour cloud study, a diff of bars and a ribbon over it.
- `design-40.webp`: a split page, the headline on the left and an orbital sunrise on the right, the photograph's edge cut
  as a diff's curve. The owner thinks it could look good with another photograph.

`docs/welcome-designs/gen.html` is the generator (open it with `#0` to `#99`); it needs the photographs beside it as
`p0.jpg` to `p12.jpg`: NASA images iss071e062803, iss068e068975, iss066e091822, iss066e109851, iss054e005627, "An orbital
sunrise breaks above the clouds" (2025), and the 1970s–90s Earth photographs "Pattern of downstream eddies in
stratocumulus clouds", "Clouds and Open Ocean near the Bahamas", "Thunderstorms, Indian Ocean", "Oblique view of cloud
patterns over Pacific Ocean" (images.nasa.gov, public domain); and three anonymous 1800s "Cloud Study" watercolours of
the Cleveland Museum of Art (CC0). Install the final light and dark images as `docs/welcome-light.webp` and
`docs/welcome-dark.webp` (1200×675), and update `ART` in js/main.js with what they show.
