/**
 * What every workflow runs between a checkout that was ended and the one made in its place (`checkout-again.test.ts`). A
 * workflow cannot read it from here, as it has no code yet, so each writes it once and the test holds them to this. One
 * line, as `board.yml` takes no script of several.
 *
 * GitHub ends the step and not the git it started, which would go on beside the second checkout and write into its folder.
 * So that git is stopped first, by its name and the runner's own user, and waited for: `pkill` ends with 1 once there is
 * none. Then the file it left with the job's token goes, which a checkout that ends well removes itself. Where git does not
 * go within ten seconds the step fails, and the job with it.
 */
export const AFTER_AN_ENDED_CHECKOUT = `timeout 10 bash -c 'until { pkill -KILL -u "$UID" -x "git(-.*)?"; [ $? -eq 1 ]; }; do sleep 0.1; done' && rm -f "$RUNNER_TEMP"/git-credentials-*.config`;
