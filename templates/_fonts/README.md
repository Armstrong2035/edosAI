# Shared template fonts

The registry skips this directory, because its name starts with `_`. A template uses a font
here through a relative path in its `schema.json`:

```json
"fonts": [{ "family": "Cinzel", "file": "../_fonts/cinzel-latin-600-normal.woff2", "weight": 600 }]
```

The renderer embeds each file as a data URI. No font loads from the network.

| File | Family | Weight | Style |
| --- | --- | --- | --- |
| `cinzel-latin-500-normal.woff2` | Cinzel | 500 | normal |
| `cinzel-latin-600-normal.woff2` | Cinzel | 600 | normal |
| `cinzel-latin-700-normal.woff2` | Cinzel | 700 | normal |
| `eb-garamond-latin-400-normal.woff2` | EB Garamond | 400 | normal |
| `eb-garamond-latin-500-normal.woff2` | EB Garamond | 500 | normal |
| `eb-garamond-latin-600-normal.woff2` | EB Garamond | 600 | normal |
| `eb-garamond-latin-400-italic.woff2` | EB Garamond | 400 | italic |
| `eb-garamond-latin-500-italic.woff2` | EB Garamond | 500 | italic |

## Source and licence

The files come from the npm packages `@fontsource/cinzel` 5.3.0 and `@fontsource/eb-garamond`
5.3.0. Both fonts use the SIL Open Font License 1.1. The licence texts are in
`LICENSE-Cinzel.txt` and `LICENSE-EB-Garamond.txt`. The licence permits embedding.

The files hold the Latin subset only. A character outside that subset, such as a letter with
a macron, falls back to another font. The font guard in `npm run check` does not detect a
fallback for a single character.

To update a file, update the package with `npm install --save-dev`, then copy the file again
from `node_modules/@fontsource/<family>/files/`.
