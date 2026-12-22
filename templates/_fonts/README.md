# Shared template fonts

The registry skips this directory, because its name starts with `_`. A template uses a font
here through a relative path in its `schema.json`:

```json
"fonts": [{ "family": "Cinzel", "file": "../_fonts/cinzel-latin-600-normal.woff2", "weight": 600 }]
```

The renderer embeds each file as a data URI. No font loads from the network.

| File | Family | Weight | Style |
| --- | --- | --- | --- |
| `geist-sans-latin-400-normal.woff2` | Geist | 400 | normal |
| `geist-sans-latin-600-normal.woff2` | Geist | 600 | normal |
| `cinzel-latin-500-normal.woff2` | Cinzel | 500 | normal |
| `cinzel-latin-600-normal.woff2` | Cinzel | 600 | normal |
| `cinzel-latin-700-normal.woff2` | Cinzel | 700 | normal |
| `eb-garamond-latin-400-normal.woff2` | EB Garamond | 400 | normal |
| `eb-garamond-latin-500-normal.woff2` | EB Garamond | 500 | normal |
| `eb-garamond-latin-600-normal.woff2` | EB Garamond | 600 | normal |
| `eb-garamond-latin-400-italic.woff2` | EB Garamond | 400 | italic |
| `eb-garamond-latin-500-italic.woff2` | EB Garamond | 500 | italic |
| `archivo-black-latin-400-normal.woff2` | Archivo Black | 400 | normal |
| `bricolage-grotesque-latin-700-normal.woff2` | Bricolage Grotesque | 700 | normal |
| `bricolage-grotesque-latin-800-normal.woff2` | Bricolage Grotesque | 800 | normal |
| `dela-gothic-one-latin-400-normal.woff2` | Dela Gothic One | 400 | normal |
| `radio-canada-big-latin-400-normal.woff2` | Radio Canada Big | 400 | normal |
| `radio-canada-big-latin-600-normal.woff2` | Radio Canada Big | 600 | normal |
| `radio-canada-big-latin-700-normal.woff2` | Radio Canada Big | 700 | normal |
| `dm-serif-display-latin-400-normal.woff2` | DM Serif Display | 400 | normal |
| `dm-serif-display-latin-400-italic.woff2` | DM Serif Display | 400 | italic |
| `inter-latin-400-normal.woff2` | Inter | 400 | normal |
| `inter-latin-500-normal.woff2` | Inter | 500 | normal |
| `inter-latin-500-italic.woff2` | Inter | 500 | italic |
| `inter-latin-600-normal.woff2` | Inter | 600 | normal |
| `inter-latin-700-normal.woff2` | Inter | 700 | normal |
| `inter-latin-900-normal.woff2` | Inter | 900 | normal |
| `bangers-latin-400-normal.woff2` | Bangers | 400 | normal |
| `luckiest-guy-latin-400-normal.woff2` | Luckiest Guy | 400 | normal |
| `comic-neue-latin-400-normal.woff2` | Comic Neue | 400 | normal |
| `comic-neue-latin-700-normal.woff2` | Comic Neue | 700 | normal |
| `anton-latin-400-normal.woff2` | Anton | 400 | normal |
| `space-mono-latin-400-normal.woff2` | Space Mono | 400 | normal |
| `space-mono-latin-700-normal.woff2` | Space Mono | 700 | normal |
| `caveat-latin-700-normal.woff2` | Caveat | 700 | normal |
| `special-elite-latin-400-normal.woff2` | Special Elite | 400 | normal |
| `permanent-marker-latin-400-normal.woff2` | Permanent Marker | 400 | normal |
| `kalam-latin-400-normal.woff2` | Kalam | 400 | normal |
| `kalam-latin-700-normal.woff2` | Kalam | 700 | normal |
| `gochi-hand-latin-400-normal.woff2` | Gochi Hand | 400 | normal |
| `patrick-hand-latin-400-normal.woff2` | Patrick Hand | 400 | normal |

## Source and licence

The files come from the npm packages `@fontsource/cinzel` 5.3.0, `@fontsource/eb-garamond`
5.3.0 and `@fontsource/geist-sans` 5.3.0. The fonts use the SIL Open Font License 1.1. The
licence texts are in `LICENSE-Cinzel.txt`, `LICENSE-EB-Garamond.txt` and `LICENSE-Geist.txt`.
DM Serif Display and Inter come from `@fontsource/dm-serif-display` 5.3.1 and `@fontsource/inter`
5.3.2. They also use the SIL Open Font License 1.1. Their licence texts are in
`LICENSE-DM-Serif-Display.txt` and `LICENSE-Inter.txt`.
Bangers and Comic Neue come from `@fontsource/bangers` 5.3.1 and `@fontsource/comic-neue` 5.3.1.
They also use the SIL Open Font License 1.1. Their licence texts are in `LICENSE-Bangers.txt` and
`LICENSE-Comic-Neue.txt`. Luckiest Guy comes from `@fontsource/luckiest-guy` 5.3.1. It uses the
Apache License 2.0, and its licence text is in `LICENSE-Luckiest-Guy.txt`.
Anton and Space Mono come from `@fontsource/anton` 5.3.1 and `@fontsource/space-mono` 5.3.1.
They also use the SIL Open Font License 1.1. Their licence texts are in `LICENSE-Anton.txt` and
`LICENSE-Space-Mono.txt`.
Caveat comes from `@fontsource/caveat` 5.3.1. It uses the SIL Open Font License 1.1, and its
licence text is in `LICENSE-Caveat.txt`. Special Elite comes from `@fontsource/special-elite`
5.3.1. It uses the Apache License 2.0, and its licence text is in `LICENSE-Special-Elite.txt`.
Permanent Marker comes from `@fontsource/permanent-marker` 5.3.1. It uses the Apache License
2.0, and its licence text is in `LICENSE-Permanent-Marker.txt`. Kalam, Gochi Hand and Patrick
Hand come from `@fontsource/kalam`, `@fontsource/gochi-hand` and `@fontsource/patrick-hand`
5.3.1. They use the SIL Open Font License 1.1. Their licence texts are in `LICENSE-Kalam.txt`,
`LICENSE-Gochi-Hand.txt` and `LICENSE-Patrick-Hand.txt`.
Both licences permit embedding. A template made from images can use any of these families.

The files hold the Latin subset only. A character outside that subset, such as a letter with
a macron, falls back to another font. The font guard in `npm run check` does not detect a
fallback for a single character.

To update a file, update the package with `npm install --save-dev`, then copy the file again
from `node_modules/@fontsource/<family>/files/`.
