# D-495. A browser test that looks at the screen runs in every theme and width, any other in two projects — amends D-53

**Decided under the owner's standing instruction to decide and proceed (2026-12-23), #2329.** Each of the 735 browser tests ran in four
projects, dark and light at 1440 and 820 px: 86.7 runner minutes in one run (51372654967), most of it behaviour that a theme
cannot change.

**The rule.** A test that takes a screenshot, asks axe, reads a computed style or sets a colour scheme ends its title with `@look` and
runs in all four. Any other runs in `chromium-dark` and `chromium-light-narrow`, so that it still meets both widths and both themes once
each. 308 tests look, 427 do not. What D-53 asks, a picture in every theme that exists, is as it was: every project takes the
screenshots and the accessibility checks it took.

- **In one place.** `apps/web/browser-projects.ts` says what each project takes. WebKit takes every test, as before. The measuring
  files and the two specs of a server with fewer modules run whole in each project, as before.
- **The tag is not a choice.** `scripts/browser-look.test.ts` reads each test's source, its hooks and the helpers it calls. It refuses a
  test that looks without the tag, one that has the tag and does not look, and one that a skip leaves in a project which does not take it.
- **Overflow is behaviour.** It depends on the width, which both kinds meet. Tests that set a phone's 390 px themselves are untouched.
- The suite's eight jobs are divided again, three, two, one and two for a project, so that the longest is shorter too.

*Amended 2026-12-31 (#3071): the two projects that take everything are divided further, `chromium-light-narrow` into three since #2799 and
`chromium-dark` into four. In the last 40 runs of the workflow, 26 of which ran them, the three dark legs took 10.4 to 15.2, 11.7 to
17.8 and 10.0 to 13.7 minutes of their 20, so a runner at half speed cut one off with every test passed. The limit stays 20: a leg that
nears it is divided, never given more time. Ten jobs, by `SUITE_SHARDS` in `ci.yml`.*

**What is lost, and what the record says of it.** A behaviour test no longer meets light at 1440 px or dark at 820 px. In the reports
kept from 16 to 23 December, of 97 runs with a failed suite job, the two themes of a width failed together 154 times and one alone
20 times. Of those 20, 15 were read:

- three were tests that look (two failures of a screenshot, one of axe out of time), and one a test that runs in one project only;
- seven had causes that are not the theme's: a time limit in `left-menu` five times, in dark and in light, and an API that did not
  answer twice;
- four show no tie to the theme, **and it was not proved that they have none**: `moments` (a Yap under reduced motion),
  `projects-list-conflict` (another field's change), `projects-toasts` (a sheet scrolled by hand, on a branch), and `left-menu` (the
  rail and the sidebar are one dialog).

Five were not read. A job that kept no report may have been cancelled and not passed, and of the failures of both themes only one run's
were compared test by test.

**Rejected.** *Behaviour in one project:* about 8 runner minutes less again, and nothing would hold what the product does at 820 px.
*The tag in a test's details object:* the formatter then indents each body again, 12,900 lines for 261 tags.
*A folder for the tests that look:* most files hold both kinds, beside the screen they are about.

**Cost of reversing.** Give every project `takes: 'everything'` and the shards back; the tags then mean nothing and may stay.
