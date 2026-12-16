# D-427. The workspace's mark heads the rail again, and the first paint holds its square — amends D-206

**Recorded under the owner's standing instruction to decide and proceed (2026-12-16)**, from #1832. D-206 took the
workspace's tile off the rail, and the prerendered frame (D-50) dropped the rail's accent square with it. The approved
Projects design (`docs/specs/2026-11-30-projects-approved-design.md`, the owner, 2026-12-01) put the workspace's mark
back at the head of the rail: its first letter on the accent, a picture and not a control, its name and its menu still
the sidebar's band beside it (`rail.tsx`, held by `rail.test.tsx`). That change landed with the projects module and no
decision said so; D-206 kept saying the rail does not hold the workspace, and the prerendered skeleton kept its empty
rail. The page painted before JavaScript showed no mark, and the mark appeared from nothing when the client mounted.

**What changed.**

1. The rail's head is the workspace's mark, as `rail.tsx` draws it. D-206's one door stands: the mark is hidden from
   assistive technology and opens nothing; the name and the workspace menu are the sidebar's.
2. The skeleton (`skeleton.tsx`) draws the mark's square where the mark will be, at its size, radius and colour, with no
   letter, since the skeleton holds no words. When the client mounts only the letter arrives. `prerender.e2e.ts`
   compares the two boxes, as it compares the sidebar's width and the header's height.

**Rejected.**

- *A neutral placeholder in the skeleton's grey.* The swap would then change the square's colour as well as add its
  letter: a flash of accent at the one fixed place on the rail.
- *Taking the mark off the rail again.* The approved design draws it, and its test holds it.

**Cost of reversing.** The square's span in `skeleton.tsx` and the box comparison in `prerender.e2e.ts`; the mark itself
is `rail.tsx`'s.
