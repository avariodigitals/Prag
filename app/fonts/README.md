# Site fonts

The WOFF2 files here are the full-glyph masters of Onest and
Space Grotesk. They are not shipped. The site serves the subsets in `public/fonts`,
declared in `app/globals.css`:

- `*-latin-v1.woff2` — Latin, punctuation, ₦ where the font has it, weights 400–700
- `*-latin-ext-v1.woff2` — downloaded only when a page uses those characters

To regenerate, use FontTools: `fonttools varLib.instancer <font> wght=400:700`,
then `pyftsubset --flavor=woff2 --unicodes=<unicode-range from globals.css>`. Bump
the `-vN` suffix, because the files are cached immutably.

Source: https://github.com/google/fonts/tree/66928797f271fed5ee428544e7229685e2d90127/ofl
The accompanying OFL files contain each font's redistribution licence.
