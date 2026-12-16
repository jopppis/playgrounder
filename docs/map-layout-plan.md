# Map layout plan

Status: started 2026-12-14. Steps 1 to 5 are done, and the sheet uses CSS scroll snap. Steps 6 to 9 are done, tried by the owner on 2026-12-16. Step 10 is under way. Each step says when it's done, as in the 1.0 plan.

This plan moves the app from today's sidebar and details panel to the layout of a map app, which the owner chose on 2026-12-14: a search field on the map, one bottom sheet on phones, and a compact panel on wide screens. The mockups are on the owner's design canvas, https://claude.ai/artifact/Wh3RxYwvWSC2UfDn7JQf2V, which is private until shared. "Board 4" below means its fourth mockup.

## What changes

| | Today | Phone | Wide screen |
| --- | --- | --- | --- |
| Search | In the sidebar | A field on the map, top left | At the top of the panel |
| Home | A sidebar that covers the map, opened with a menu button | A sheet at the bottom: progress and four shortcuts | A compact panel at the top left: search, progress and four shortcuts |
| Other pages | Rows on the home page | Valikko raises the sheet with the rest | Valikko grows the panel downward |
| A page | Replaces the home page | Opens in the sheet, at the height it needs | Grows the panel to full height |
| A playground | A panel below the map, or beside it | The sheet, low, dragged up for more | Grows the panel to full height |
| Closing | X in the sidebar's bar | X at the sheet's top right. ☰ in the search field brings it back | The chevron at the end of the search field collapses the panel to the field, and ☰ brings it back |
| Base map | Kartta / Ilmakuva switch | A layers button with a menu | The same |
| Visited | A checkbox | "Merkitse käydyksi" button, then "Vierailtu" pressed | The same |
| Map links | Three links | One split button, "Näytä Google Mapsissa" or another app, with a menu of map apps | The same |

## Decisions

Decided by the owner on 2026-12-14, while reviewing the mockups:

1. **Home:** the sheet, or the panel, shows the progress in the municipality at the map's centre and four shortcuts: Suodattimet, Tilastot, Omat tiedot and Valikko (boards 1 and 9). The nearest list isn't on home.
2. **Valikko:** shows the other pages below the shortcuts: Lähimmät leikkipaikat, Muutoksesi karttaan, Tietoa Leikkipuistokartasta and In English (boards 3 and 10). While the list is open, the Valikko shortcut leaves the row. Dragging the sheet down, tapping the map or Escape closes the list.
3. **Pages** open in the sheet at the height they need. Suodattimet leaves the map in view (board 2).
4. **Closing on a phone:** every sheet has Sulje (X) at its top right: home, pages and playgrounds. Dragging down closes it too. Once closed, ☰ at the end of the search field opens it again (board 13). A strip at the bottom was the alternative, and the owner chose the menu button.
5. **Collapsing on a wide screen:** the chevron at the end of the search field collapses the panel to the search field, and ☰ in its place brings it back (board 11). Collapsing to a lone menu button was the alternative, and the owner chose the search field.
6. **Visited:** a button replaces the checkbox. Unvisited, it's "Merkitse käydyksi", filled blue with a check. Visited, it's "Vierailtu", outlined, with a green disc and a check (boards 4 and 5).
7. **The map app button** is a split button, after a reference image from the owner (boards 15 to 17). It was Reittiohjeet, with directions, until the owner tried it on 2026-12-14 (decision 12).
   - The main part shows the playground in the app its label names, such as "Näytä Google Mapsissa".
   - The chevron opens a menu of map apps. Choosing one opens it and makes it the button's app from then on. The menu marks the current one with a fill and a check.
   - The first choice is the device's own app: Apple Kartat on iPhone, iPad and Mac, Google Maps elsewhere. Android also lists the phone's own map app, by today's geo: link. Every device lists OpenStreetMap.
   - Google Maps opens a named playground's place page, found by its name near its point, as today's "Hae Google Mapsista" link does. An unnamed one shows its point.
   - On a phone the menu opens upward, and on a wide screen downward.
8. **Base map:** a layers button with a menu of two choices with thumbnails, Kartta and Ilmakuva (board 7).
9. **Icons:** X closes, and chevrons only resize or open a list.

Decided by the owner on 2026-12-14, while trying step 2's spike:

10. **Size:** a few KB of JS don't matter, and size doesn't choose between designs. The budget in `web/scripts/check-size.ts` went from 40 KB to 50 KB, so that the check still catches a large dependency or a mistake without failing this plan's steps.
11. **The sheet** uses CSS scroll snap, as the browser's own way to drag, fling and stop. The spike's pointer events variant goes no further.

Decided by the owner on 2026-12-14, while trying step 4:

12. **No directions.** The map app button opens the playground's point, or for Google Maps the search for its name, with the links 0.x had. Its label names the app, as the old links did, and it is drawn as one of the app's ordinary buttons, 40 px tall like the visit button, with the chevron at its end. The chevron is still a button of its own inside it.

Decided by the owner on 2026-12-14, before step 6:

13. **What the home rows showed**, as the plan proposed. Today's rows say how many playgrounds the filters leave, how many changes wait, and when the last backup was, and the shortcuts have no room for them.
    - Suodattimet is drawn pressed while filters are on, and the progress line says it counts only the filtered playgrounds, as today.
    - Muutoksesi karttaan keeps its count in the Valikko list.
    - The backup's age is on the Omat tiedot page, which already says it. The backup reminder still shows on home when one is due.

Decided by the owner on 2026-12-14, while trying step 6:

14. **Kaikki tiedot.** A playground shows its visit, the map app button and, once visited, its rating. Its days and note, its source and edit mode are under a disclosure, Kaikki tiedot, on every playground, so that marking a visit moves nothing. It is closed at first, and stays as the user leaves it for the next playground until a reload.

Decided by the owner on 2026-12-16, while reviewing phase 3:

15. **Lähimmät is a shortcut.** Home has five shortcuts: Lähimmät, Suodattimet, Tilastot, Omat tiedot and Valikko, and Lähimmät leikkipaikat leaves the Valikko list. This replaces the last sentence of decision 1 and the list's first row in decision 2. The shortcut's label is "Lähimmät", and its name the page's title.

Decided by the owner on 2026-12-16, after comparing six icon sets (https://claude.ai/artifact/8nN35nKX5hGh3omeSvAQRZ):

16. **Phosphor icons.** Phosphor's regular weight replaces Lucide drawn at a 3-unit stroke, whose detailed shapes filled in. `web/src/icons.ts` takes each icon's path from the SVG files of `@phosphor-icons/core`, and the `lucide` package goes. The check on a visited playground's marker is Phosphor's check-fat in its fill weight, drawn in `web/src/map/markers.ts`: the regular and bold checks are too thin on its 16 px badge (owner's choice, 2026-12-16), and Lucide's line leaves the licences. MapLibre's controls keep their own icons.

Decided by the owner on 2026-12-16, after comparing three ways to draw the row (https://claude.ai/artifact/Uf5ocb6JyPkrX7B2zaDkKJ):

17. **Shortcuts in circles, and a badge on Suodattimet.** Each shortcut's icon sits in a circle of faint blue over its label, and a tap or hover darkens only the circle. A badge on Suodattimet's circle counts the filters that are on, in place of the fill decision 13 gave it, and its name says the count, such as "Suodattimet, 2 käytössä".

## Open decisions

1. **The app's name.** "Leikkipuistokartta" shows only in the browser's tab, on the about page and in a hidden heading. The top of the wide-screen panel could show it, at about 30 px.
2. **Zoom buttons on phones.** They stay, as MapLibre's own controls, by the owner's earlier decision (AGENTS.md). People pinch to zoom on a phone, so they could go there.

## How it ships

- The whole plan is built on the branch `map-layout`, decided by the owner on 2026-12-14. It reaches `main` in one pull request once the layout is done (step 10), and nothing goes live before then.
- A draft pull request from `map-layout` to `main` stays open from step 1. CI runs on each push to it, and its `staging` label puts the branch, merged with `main`, on staging (AGENTS.md, "Staging").
- Each step is a commit, or a pull request into `map-layout`, and leaves the branch working. It goes to staging and is tried on an iPhone, in Safari and as a Home Screen app, on an Android phone and on a desktop browser before the next step starts.
- `map-layout` merges `main` in whenever `main` changes, so the last pull request has no conflicts and staging has the current data.
- Phase 1 changes parts that look alike in both layouts, so the layout steps get smaller. Steps 7 and 8 each change one screen size, so between them phones and wide screens look different on staging.
- The accessible names stay where they can: the panel is still "Haku, suodattimet ja tilastot" and a playground "Leikkipaikan tiedot". The e2e helpers in `web/e2e/fixtures.ts` then change less, and so does what screen reader users hear.
- Each step adds its strings to `web/src/i18n.ts` in Finnish and English. The lines in CHANGELOG.md come with the merge to `main` (step 10).

## How it works

- **The map fills the screen,** and the sheet or panel lies over it. MapLibre's padding (`map.setPadding`) is set to the part they cover, so `showPlayground`, the location button and fitting a municipality centre the map in the part that shows. This replaces `keepContentOnResize` in `web/src/map/map-view.tsx`, which keeps the map still while the panels resize it.
  - The padding changes once the sheet settles, not while it is dragged.
  - A change of padding keeps the map's content where it is on the screen, as `keepContentOnResize` does today. Only the point that counts as the centre moves. MapLibre would otherwise keep the centre's coordinates and shift the whole map by half the sheet.
  - The padding follows the sheet up to half the screen. A taller sheet, such as Tilastot or the search results, leaves the centre where it was, since little of the map shows.
  - With nothing selected on a phone, the centre is the middle of the map above the sheet: above the low sheet on home, and the middle of the screen once the sheet is closed. How the map starts stays as it is: the view in the URL, then the saved view, then Finland, and the user's location when the browser already allows it.
- **MapLibre's controls** at the bottom right, and the attribution, move up with the sheet, by a CSS custom property that the sheet sets.
- **The centre in the URL** becomes the centre of the part that shows, as MapLibre counts it with padding. A shared link then opens with its place in view, beside the panel or above the sheet. The nearest list counts from the same centre.
- **The sheet's heights** are closed, low (as tall as home), a page's own height up to full, and full. They are CSS scroll snap points, and the browser does the dragging and its momentum (decision 11).
- **The state** in `web/src/state.ts`:
  - `sidebarOpen` becomes whether the panel is open, and `sidebarCovers` goes.
  - A new signal says whether the Valikko list is open.
  - `sidebarPage` and `selectedId` stay. History entries stay as `web/src/sidebar/navigation.ts` keeps them: opening a page adds one, and Back returns home.
- **Settings:** the saved `sidebarOpen` becomes whether the panel is open, on both screen sizes. A new `mapApp` holds the chosen map app. Backups carry no settings, so they don't change.
- **Tests:** Playwright runs only Desktop Chrome today. Step 8 adds a phone project, Chromium at 390 × 844 with touch. iOS is tried by hand on staging, rather than adding WebKit to CI.

## Steps

### Phase 0: Prepare

1. Commit this plan to `map-layout`, with a line about it in AGENTS.md beside the 1.0 plan, and open the draft pull request to `main`.

   Done when the draft pull request is open and its checks have run.

   **Done 2026-12-14.** The draft pull request is #139, and its checks pass.

2. Spike the sheet on a throwaway branch off `map-layout`, deployed to staging by hand (RUNBOOK, "Staging"). Build a sheet with closed, low and full heights over the full-screen map, twice: with CSS scroll snap, and with pointer events.
   - Try both on an iPhone, in Safari and as a Home Screen app, and on an Android phone:
     - The map pans and pinches around the sheet.
     - The sheet's content scrolls at full height.
     - The page doesn't bounce or reload when pulled.
     - The sheet clears the home indicator, with `env(safe-area-inset-bottom)`, and the status bar band stays.
   - Measure what each adds to the gzipped JS, and what the padding change adds.

   Done when the owner has picked one.

   **On staging 2026-12-14**, from the branch `map-layout-spike`. On a phone, one sheet over the full-screen map holds today's sidebar, or the open playground's details. `?sheet=snap` or `?sheet=drag` chooses the variant, `?sheet=off` today's layout. The browser keeps the choice, and the button at the top right of the map switches, also in a Home Screen app, which opens at `/`. The spike adds `viewport-fit=cover` to the viewport tag, so that iOS gives `env(safe-area-inset-bottom)` a value.
   - **The variants:**
     - Scroll snap: the sheet is the bottom of a transparent scroller as tall as the screen. Moving the sheet scrolls it, and the browser drags, flings and stops at the heights, which are scroll snap points.
     - Pointer events: the sheet is a panel fixed to the bottom of the screen. Code moves it with the finger, and on release slides it to the nearest height, or one further in a fling's direction.
   - **In Chromium**, emulating phones of 390 × 844 and 375 × 667 with touch, both variants open low, drag to full and shut, open a page at its own height, scroll a home taller than the screen, and keep an opened playground in view above the sheet.
   - **How they differ:**
     - With scroll snap, one drag carries on from moving the sheet into scrolling its content, and back down again. With pointer events, the content scrolls on its own at full height, and a pull down from its top lowers the sheet, as iOS's own sheets do.
     - With scroll snap, the browser raises a low sheet to show what Tab moves the focus to. With pointer events, it stays below the screen unless the code raises the sheet.
     - Pointer events need code for what scroll snap gets from the browser: the heights, the fling, and handing a touch between the content and the sheet.
   - **On an iPhone in Safari**, the owner found that the scroll snap sheet didn't scroll, and that the switch did nothing.
     - The scroller took no pointer events, with `pointer-events: none`, so that the map behind it would get them. Chrome still scrolls such a scroller when a drag starts on the sheet inside it, and Safari evidently doesn't. Since 69b568a the scroller takes the pointer, and while the sheet is still, a clip cuts it off at the sheet's top, so that the map above the sheet gets touches.
     - The switch went to the same URL when it had no `?sheet=`, which changed only the hash. It reloads now.
   - **Second tries**, by the owner on 2026-12-14:
     - In Safari on an iPhone, both variants worked about the same.
     - On a desktop with a touch screen, in a window narrow enough for the phone layout, both worked as on a phone.
     - With a mouse, pointer events didn't move at all, since only a drag moved them. Scroll snap moved late: the clip went only on a touch, so a wheel moved the sheet up behind it, and it showed once scrolling stopped. Since 74b1a12 a wheel or a trackpad moves the pointer events sheet a height at a time, as a mouse wheel moves the scroll snap sheet, and the clip goes as soon as anything scrolls.
     - Then scroll snap felt smoother, and pointer events quicker. Since d8a59af the pointer events sheet has a layer of its own, a move restyles only the map rather than the whole page, and after a drag the sheet glides on at the finger's speed, in 200 to 450 ms.
   - **Sizes** (decision 10): scroll snap added 1.0 KB of gzipped JS, and pointer events 1.8 KB. The map's padding was 0.1 KB of either.

   **Done 2026-12-14.** The owner picked scroll snap, as the browser's native way (decision 11). The spike stays on the branch `map-layout-spike`, and step 8 starts from its `web/src/sheet/snap-sheet.tsx`, the padding in `followSheet` in `web/src/map/map-view.tsx`, and their styles. The variant switch and the pointer events sheet stay behind.

### Phase 1: Within today's layout

These parts look the same in both layouts, so they come first, and the layout steps get smaller.

3. **The visit button** (boards 4 and 5).
   - In `web/src/details/visit.tsx` the checkbox becomes a toggle button with `aria-pressed`: "Merkitse käydyksi" or "Vierailtu".
   - Unmarking still asks first when it would lose dates, a rating or a note.
   - The e2e specs that tick the checkbox (visits, ratings, backup, stats) use a helper, `markVisited`.

   Done when marking and unmarking work by mouse, keyboard and screen reader on staging.

   **Done 2026-12-14**, when the owner moved on to step 4. The button is as wide as the panel, and 40 px tall like the app's other buttons. Visited, its edge and disc are a new green, `--visited` (#17823b, 5.0:1 under white). A new e2e test unmarks a visit by keyboard, and cancels and confirms the question that a rating brings.

4. **The map app button** (boards 15 to 17, decisions 7 and 12).
   - `web/src/details/map-links.ts` gives each device its list of apps, each with its link:
     - Apple Kartat on Apple devices;
     - Google Maps: today's search link for a named playground, its point for an unnamed one;
     - the phone's own map app on Android, by today's geo: link;
     - OpenStreetMap, with the point marked.

     Check each link against its maker's current documentation.
   - A new setting, `mapApp`. It starts as `ownMapApp` decides. An app the device doesn't list falls back to that.
   - In `web/src/details/details.tsx`:
     - The main part is a link that names the app, such as "Näytä Google Mapsissa".
     - The chevron is a button with `aria-expanded`. It opens a menu of links, with the current one marked by `aria-current`, a fill and a check.
     - Escape or a click outside closes the menu, and the focus returns to the chevron.
     - The three links go.
   - Tests: `map-links.test.ts` for each device. An e2e spec chooses an app, reloads, and finds the button naming it.

   Done when on staging the menu works on each device type, and each link opens the right app.

   **Done 2026-12-14**, when the owner moved on to step 5. Afterwards the visit and map app buttons became 40 px, like the app's other buttons, which went from 36 to 40 px to match the visit filter's segments. Lisää käynti now opens its date field, with Lisää and Peruuta, rather than showing it all the time.
   - The first version gave directions, labelled Reittiohjeet, in a box of its own. The owner wanted no directions, the app's name in the label, and the app's ordinary buttons (decision 12). The links are now the ones 0.x had: Apple Kartat `?ll=lat,lon`, Google Maps' search for the name or the point, the geo: link, and OpenStreetMap's marked point.
   - `mapApps` in `web/src/details/map-links.ts` lists each device's apps, its own first, and `chosenMapApp` falls back to that one. Android starts with Google Maps, and its geo: link is the second choice.
   - The list is a popover, in the top layer, placed beside the button as it opens, since the panel's scrolling would cut it off. It closes when anything else scrolls.

5. **The layers button** (board 7).
   - `web/src/map/base-switcher.tsx` becomes a 44 px button with Lucide's layers icon, opening a menu of the two base maps as radio buttons with thumbnails.
   - The thumbnails are two small images in `web/public/`, outside the JS budget.

   Done when the base map changes from the menu by mouse, keyboard and touch, and the choice is kept as today.

   **Done 2026-12-14**, when the owner moved on to step 6.
   - The button is 36 px (`--control-size`), as big as the menu button and MapLibre's buttons beside it, rather than 44 px.
   - The thumbnails show the same block in Kallio, Helsinki. The map's are two images of our own map, light and dark, imported in `web/src/map/` rather than put in `web/public/`, so that the service worker caches them with the build. The aerial one is Esri's own tile of the block, loaded as the menu opens, since Esri's terms don't let us store copies of its imagery.
   - A pointer's choice closes the menu. The arrow keys choose and leave it open, and Escape closes it, back to the button. An e2e test tries both and that the choice stays after a reload.

### Phase 2: The new home

6. **Home content in today's sidebar**, on both screen sizes (boards 1, 2 and 3).
   - The progress line: the municipality at the map's centre with "Vierailtu 7 / 304" and its bar, as `VisitedSection` shows it today, without its heading.
   - The shortcuts: Suodattimet, Tilastot, Omat tiedot and Valikko, with the Valikko list as in decision 2.
   - The visits filter, "Piilota nimettömät" and "Poista suodattimet" leave home. They are on the Suodattimet page, which takes board 2's layout.
   - The blue bar goes. The X stays, and the language button becomes the In English row.
   - The install hint and the backup reminder stay at the top of home.
   - What the home rows showed, as decision 13 settles.
   - The e2e specs and `openPage` follow the new home.

   Done when every page opens from the shortcuts or the Valikko list and returns home, on staging, on a phone and a desktop.

   **Done 2026-12-16**, tried by the owner on real devices with steps 7 to 9.
   - The blue bar went from every panel, the playground's too, rather than only from the sidebar's home: boards 2 and 4 have none either. On home the search field takes the top row, beside Sulje, and the app's name is a heading for screen readers only.
   - Suodattimet's name says "käytössä" while it is filled, for screen readers.
   - The Valikko list stays open while a page opened from it shows, so that Back returns to its row. Escape, a click on the map and closing the sidebar close it, and Escape returns the focus to Valikko.
   - The Suodattimet page takes the place of Kaikki suodattimet, in board 2's order: visits, Oma arvio and Lähde side by side, Kunta, Leikkipaikalla on, and Piilota nimettömät.
   - The e2e helper `openPage` opens Valikko for a page without a shortcut. New tests cover the filled Suodattimet and the Valikko list.

### Phase 3: The new layout

7. **Wide screens** (boards 8 to 11). Done first: it is the nearer to today's sidebar, and the e2e tests run on desktop already.
   - The map fills the window. The panel lies at its top left, 380 px wide: the search field, then home.
   - One panel replaces the sidebar and the details panel. A page or a playground grows it to full height, with the search field at its top. Sulje returns it to home.
   - The chevron at the end of the search field collapses the panel to the field, and ☰ brings it back. The setting keeps the choice.
   - The padding is the panel's width while it is full height. The compact panel covers only a corner, so it needs none.
   - Escape closes the menus, then the Valikko list, then a page, as today.

   Done when on staging every flow of boards 8 to 11 works by mouse and keyboard, and the map keeps an opened playground in view beside the panel.

   **Done 2026-12-16**, tried by the owner on real devices. Built 2026-12-14, with step 8. `web/src/sidebar/panel.tsx` is the panel, and `web/src/sidebar/search-field.tsx` the search field.
   - The panel opens at start unless the user collapsed it: home is what board 9 shows.
   - The chevron and ☰ are one button with `aria-expanded`. Collapsed, it keeps the old menu button's name, "Haku, suodattimet ja tilastot"; open, it is "Pienennä paneeli".
   - A page's Sulje returns home, as does its Back. The chevron shows only with home or the collapsed field.
   - Typing in the search field opens the panel, and closes an open playground, whose place the results take. Closing a playground chosen from the results returns to them. A panel or sheet that typing opened closes again once the query is cleared, by its X or Escape, as the owner found on 2026-12-15 that it stayed open.
   - The padding is `mapInset` in `web/src/state.ts`, which `followInset` in `web/src/map/map-view.tsx` applies. Until the user first touches the map, a change of padding keeps the centre rather than the content, so that a link opens with its place beside the panel, as `keepContentOnResize` did.

8. **Phones** (boards 1 to 6 and 13).
   - The search field on the map, with the layers button beside it. The menu button and the details panel below the map go.
   - The scroll snap sheet from step 2's spike holds:
     - home, low;
     - the Valikko list;
     - pages, at their own height;
     - search results, at full height;
     - a playground, low, then full when dragged up.
   - Sulje at the top right of each sheet closes it, as does dragging it down. Then ☰ shows at the end of the search field. Back on a page returns home.
   - The padding is the sheet's height once it settles. MapLibre's controls ride above the sheet.
   - The Playwright phone project: open and close the sheet, open a page and go back, open a playground and mark it visited, search, and the offline test.

   Done when on staging, on an iPhone (Safari and a Home Screen app) and an Android phone, every flow of boards 1 to 6 and 13 works, and the tests pass on both projects.

   **Done 2026-12-16**, tried by the owner on real devices. Built 2026-12-14, with step 7. `web/src/sheet/phone.tsx` lays out the search field and the sheet, and `web/src/sheet/snap-sheet.tsx` is the spike's scroll snap sheet.
   - The sheet opens at start, low, unless the user closed it, as on a wide screen. Home and a playground open low, at most 23rem or half the screen. Valikko's list, a page and the search results open at their own height, up to below the search field, which stays in view.
   - Home's Sulje lies at the sheet's top right, beside the progress. A page's Sulje closes the sheet, and its Back returns home.
   - A municipality chosen from the results or a page closes the sheet, so that the map shows its playgrounds, as the sidebar did. ☰ brings back what it showed.
   - The sheet's own moves are animated by the app, 300 ms easing out, rather than by a smooth `scrollTo`: Chromium drops a smooth scroll that starts after a tap. The last pixel of each move is a scroll with snapping back on, as Chromium otherwise snaps back to where it last snapped. A closed sheet keeps snapping off.
   - The Playwright phone project runs `web/e2e/phone.spec.ts` and the offline test.
   - In headless Chromium a band of the page's colour sometimes shows across the map above the sheet, at the same place in the spike. The owner's phones didn't show it on 2026-12-16.

9. **Clean up.**
   - Remove what the old layout left: the `.sidebar`, `.details`, `.map-top` and `.sidebar-button` styles, `sidebarCovers`, `keepContentOnResize` if nothing uses it, and strings no longer used, in both languages.
   - Update the comments at the top of `app.tsx`, `sidebar/sidebar.tsx` and `details/details.tsx`, and `docs/screenshot.webp` with the README's screenshot.

   Done when `npm run verify` passes, the size check included, and a search for the old class names finds nothing.

   **Done 2026-12-16.** `npm run verify` passes, at 41.3 KB of the 50 KB budget, and nothing names `.map-top`, `.map-corner`, `.sidebar-button`, `sidebarCovers` or `keepContentOnResize`. The old layout's styles for `.sidebar` and `.details` went, and the two class names stay on the panel's content, the sidebar and a playground's details. No string went unused. The README's screenshot is from staging, with the new panel.

### Phase 4: Go live

10. **Merge `map-layout` into `main`.**
    - Merge `main` in once more, and add to CHANGELOG.md under Unreleased the changes for people using the site, and the new size budget (decision 10).
    - Put the pull request on staging and try every board once more on the three kinds of device.
    - Mark it ready for review, and merge it once the owner agrees. The merge releases a version and goes live.

    Done when the new layout is live on https://leikkipuistokartta.fi.

    **Done 2026-12-16.** The changelog lists the changes under Unreleased, and the owner tried every change on staging on real devices once more, including the day's last ones: asking before a form closes, dragging home higher for Valikko's list, dragging the sheet with a mouse and the marker's check-fat. Pull request #139 merged to `main`, which released it and put it live.

11. Watch the feedback address and the GitHub issues for two weeks after step 10. Fix what breaks, and list the rest in `docs/follow-ups.md`.

    Done when the two weeks are over and each report is fixed or listed.

## Main risks

- **Gestures on iOS.** Dragging the sheet, panning the map and Safari's own pull and bounce compete for the same touches. Step 2 tries them on real phones before anything is built on them.
- **A long-lived branch.** `main` keeps moving, with Renovate's updates, data and fixes. Merging `main` into `map-layout` whenever it changes keeps each conflict small.
- **The map's centre.** Padding changes what the URL's centre and the nearest list count from. Old links still open, with their centre in the part that shows.
- **Keyboard and screen reader use.** The focus has to move between the map and the sheet as it does now between the map and the panels. Every drag needs a button that does the same: the handle, Sulje and ☰.
- **Test churn.** About 60 places in the e2e specs open the sidebar or a page through `web/e2e/fixtures.ts`. Keeping the accessible names, and changing the helpers rather than the specs, keeps it small.
