---
'@runroom/payload-plugin-translator': minor
---

The translation drawer now labels the language you translated from as «Source language»
(«Idioma de origen») instead of «Not translated», and no longer ticks it as a target by
default, so one click cannot overwrite the original text; it can still be ticked by hand.

API change: `GET /api/translator/status` reports that locale with the new `LocaleStatus`
state `source` (a locale without a translation of its own that other locales were
translated from). If you switch exhaustively over `state` in TypeScript, handle the new
value.
