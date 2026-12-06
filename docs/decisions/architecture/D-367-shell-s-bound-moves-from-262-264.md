# D-367. The shell's bound moves from 262 to 264 KB — builds on D-365

*Amended by D-370: the shell's and the chunks' bounds are gone; their sizes are reported.*

**Decided (the owner, 2026-11-30).** The first page was over D-365's bound since the projects module's second milestone:
263.67 KB gzipped on the commit before this one (263.26 KB when it was first measured), against 262 KB. The owner set that
projects' client leaves the shell first and that, if the page is still over, the bound rises to the measured size plus the
house's margin by a dated decision, as D-365 did. The client was moved: projects' endpoints are built from the shell's `Http`
when the module's chunk loads (`useProjectsApi`), and `createApi` no longer carries them. Measured after the move: 263.62 KB,
0.05 KB less. What projects leaves in the first page is what the shared layers need, as D-365 found: the error codes and their
words in both catalogues, the audit actions the manifest lists, and the contract's union the data layer decodes with; the
client's own schemas were already left out of the page by the bundler.

**What changed.** `SHELL_BYTES` in `scripts/budget-web.ts` moves from 262 to 264 KB, the measured 263.62 KB rounded up to the
next whole KB with the margin the earlier raises kept, which leaves 0.38 KB of it unused at this commit. Every lazy chunk of
projects now has a bound of its own (`LAZY_CHUNK_BYTES`), set from the same build with a margin of about a tenth, so a view
of the project screen cannot grow unseen; the 400 KB backstop and the module bounds stay (D-196).

**Rejected.** Moving the catalogues' module words into the module's chunk: a change of how every module's words load, larger
than this decision, as D-365 said. Holding the bound and failing the build until the project screen's milestone: it would
block every change to the web for weight that is measured and explained.

**Cost of reversing.** One constant; lowering it again fails the build until the weight is found.
