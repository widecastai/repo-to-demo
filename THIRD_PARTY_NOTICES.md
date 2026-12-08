# Third-party notices

Code in this repository that comes from other projects, with its license. Full license texts are in `licenses/`.

| File | Origin | License |
|---|---|---|
| `engine/pum.js` | kaventro/motion-designer @7d0b8bb (easing, spring, press, rect helpers); AbubakrChan/product-launch-motion @edbfb10 (stepR, Track, camera, cursor lean/press/ripple/trail, odometer formulas) | MIT, (c) 2026 kaventro; MIT, (c) 2026 Abubakr Chan, see `licenses/product-launch-motion.NOTICE` |
| `scripts/cdp.mjs` | kaventro/motion-designer `scripts/cdp.mjs`, Chrome finder rewritten for repo-to-demo | MIT, (c) 2026 kaventro |
| `scripts/qc/qc_slideshow.py` | Original code by the repo-to-demo maintainer | MIT, covered by this repository's `LICENSE` |

Dependencies (installed by npm, not vendored): Playwright (Apache-2.0), three.js (MIT, (c) 2010-2026 three.js authors;
`build_film.mjs` copies `three.module.js`, `three.core.js`, `RoundedBoxGeometry.js` and `RoomEnvironment.js` next to
each rendered film). `engine/stage3d.js` is original; its studio light numbers follow the maintainer's MIT motion notes.
Music is never bundled: a storyboard points at a file the team may use (public domain / CC0 or licensed).

Leonxlnx/cinetic (MIT) is credited as an upstream of the motion helpers in `engine/pum.js`; its license is kept in `licenses/cinetic.LICENSE`.
