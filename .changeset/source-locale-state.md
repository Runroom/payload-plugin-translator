---
'@runroom/payload-plugin-translator': patch
---

The translation drawer now labels the language you translated from as «Source language»
(«Idioma de origen») instead of «Not translated». `GET /api/translator/status` reports it
with the new state `source`: a locale without a translation of its own that other locales
were translated from.
