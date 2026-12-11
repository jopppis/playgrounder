# Security

## Reporting a vulnerability

Email leikkipuistokartta@vjoe.fi. Don't open a public issue or pull request for it. Write in Finnish or English, and include:

- what is affected: an address on the site, a file in this repository, or a workflow;
- how to reproduce it;
- what an attacker could do with it.

Only the live site and `main` are supported. There are no older releases to patch.

## Scope

- https://leikkipuistokartta.fi: the app, the files it serves and its HTTP headers. The headers and the CDN settings are in `tools/src/pgtools/cdn.py`.
- This repository: the app in `web/`, the `pg` command in `tools/` and the GitHub workflows.

What there is to attack:

- There is no backend, no user accounts and no cookies. The site is static files on bunny.net.
- A user's visits, ratings, notes and edits stay in their browser's IndexedDB. The app reads files only when the user imports a backup.
- Users send their edits as a changes file attached to a GitHub issue. The maintainer checks it and applies it with `pg apply-changes`, and the result reaches the site through a pull request.
- The map loads aerial imagery from Esri. Report problems in Esri's or bunny.net's own services to them.
