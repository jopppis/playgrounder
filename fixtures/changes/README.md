# Changes test cases

Each file is one case for applying a changes file to the master data (`docs/data.md`). The app's overlay (`web/src/store/edits.test.ts`) and `pg apply-changes` both run every case, so both are shown to give the same result.

- `master`: master rows as GeoJSON features, with the columns as properties: `name`, `source`, `source_ref`, `supervised` and `rev`, and `reviews`, the links in `data/reviews.parquet`, as the published file has them. Every row is active.
- `changes`: a changes file, exactly as the app writes it.
- `expected`: the active playgrounds after the changes, by id, with `name`, `source`, `supervised` and `reviews`, sorted by site, then address. A property is left out when it is null, and `reviews` when there are none.

`rev`, `manual_fields` and `updated_at` aren't compared, because only `pg apply-changes` sets them. Cases where a `baseRev` doesn't match belong to `pg apply-changes` alone, because the app shows the user's edit either way.
