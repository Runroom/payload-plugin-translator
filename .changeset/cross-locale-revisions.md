---
'@runroom/payload-plugin-translator': minor
---

Editing one field in any language and translating again now updates only that field in the
other languages, including the language the content was first written in, without ticking
«Overwrite». Until now, translating from a language other than the last source sent every
field to the provider again, and bringing a change back into the original language meant
overwriting it whole with a back-translation.

The drawer measures every language against the one open in the admin, the one you are
about to translate from: it says how many fields the translation would update, fill or
keep, and flags a language holding changes of its own as «More recent» («Más reciente»).
When another language is more recent than the open one, the drawer and the bar say so and
link to it. A language that is out of date starts ticked, the original one included. A
field that is empty in the open language is no longer translated from the default
language's text.

**Run a database migration after upgrading**: the plugin adds the hidden
`translation-sync` collection, which keeps a revision per field (`payload migrate:create`,
then `payload migrate`). Without it, on a SQL adapter the admin sends you back to the
login screen. No data has to be moved: documents translated with earlier versions keep
working from the fingerprints their records hold.

API changes: `GET /api/translator/status` takes an optional `locale` (the language open in
the admin; the default one when omitted, 400 when the entity does not translate it) and
measures `stale`, `changed` and `missing` against it instead of against the language each
one was last translated from, also for languages in state `none` or `source`.
`LocaleStatus` gains `newer` (fields a translation would keep), and `behind` and
`newestLocale` for the open language's own row. The root entry exports `SYNC_SLUG`. The
catalog keys `stateSource`, `keptCount`, `staleNotice` and `missingNotice` are gone;
`stateNewer`, `originalText`, `newerCount` and `behindNotice` are new, so add them if you
override the translations.
