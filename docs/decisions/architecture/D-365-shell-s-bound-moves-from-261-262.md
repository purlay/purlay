# D-365. The shell's bound moves from 261 to 262 KB — builds on D-331, D-364

*Amended by D-370: the shell's bound is gone; its size is reported.*

**Decided under the owner's standing instruction to decide and proceed**, while building the projects module (D-364). The first
page measured 260.80 KB gzipped on the commit before it and 262.42 KB after it, 1.42 KB over D-331's bound. What the shell
carries of projects is what every screen's shared layers must: the work-item contract the data layer's client decodes, the
error codes and their words in both catalogues, the audit actions and their sentences, and the item glyphs.

**The shell's bound moves from 261 to 262 KB.** First the projects contract was written so a bundler can drop what the shell
does not use (`/* @__PURE__ */` on each schema of `packages/types/src/projects.ts`, as `find.ts` and the workspace contracts
are), which took the first page to 261.89 KB; what is left is used by a shared layer or required by the contract, the item
glyphs among the latter, which no screen draws yet. The bound rises by one KB, as D-306, D-319, D-330 and D-331 raised it, which
leaves 0.11 KB of it unused at this commit; the 400 KB backstop and the module bounds stay (D-196). Nothing was cut or deferred
to fit.

**Rejected.** Leaving out the item glyphs the contract requires (`WORK_ITEM_GLYPHS`) until a screen draws them: measured, it
saves 0.43 KB and the page stays over the bound, so it would defer a feature and fix nothing. Moving the catalogues' module
words into the module's chunk: a change of how every module's words load, larger than this decision and not asked for.

**Cost of reversing.** One constant, `SHELL_BYTES` in `scripts/budget-web.ts`; lowering it again fails the build until the
weight is found.
