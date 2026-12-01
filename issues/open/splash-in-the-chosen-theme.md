# The splash in the chosen theme's own colors

index.html's splash (style.css `.splash`) shows until the app's first view. js/theme-boot.js, a classic script in the
head, draws it light when the theme chosen is a light one (the build writes the light themes' ids into it), so a light
theme no longer flashes dark at a load; but the splash takes IntelliJ Dark's or Light's editor colors whatever the
theme: VS Code Dark Modern, Material Palenight and the others show IntelliJ's for a moment, then their own. The build
could write each theme's editor background, text and dim colors into theme-boot.js instead of the light ids (a few
colors per theme, about 15 themes), and the script set them as the splash's variables.
