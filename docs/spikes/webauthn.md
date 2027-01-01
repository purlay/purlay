# Spike — passkeys with `@simplewebauthn` on Bun, signed by Playwright's virtual authenticator

**2027-01-01.** macOS arm64; Bun 1.5.0, the version the repository pins, from the npm package
`@oven/bun-darwin-aarch64` unpacked beside the machine's own (which was not changed);
`@simplewebauthn/server` 14.2.1, `@simplewebauthn/browser` 14.2.0, both MIT and exact; Playwright
1.66.1 with its Chromium. For #2517.

The question: **does a registration and a sign-in made in a browser verify in the server library
under Bun, end to end?** Nothing had checked a signature before this.

## Verdict

**Yes.** The kept test is `apps/web/e2e/webauthn.e2e.ts`. Its browser half runs the browser library
in a blank page of the server's origin; its server half is
`apps/api/src/testing/webauthn-relying-party.ts`, a program of its own because Playwright's tests run
in Node and the claim is about Bun. In CI the test fails unless that program ran on the pinned Bun.

| Question | Result |
|---|---|
| Registration verified, user verification required, ES256 | **Yes** |
| Two sign-ins without `allowCredentials`, counter 1 then 2, handle returned | **Yes** |
| The same answer again, against the counter it left | **Refused** |
| Another origin, another relying party, another challenge | **Refused** |
| A signature of another answer | `verified: false`, no exception |
| An authenticator without user verification | **Refused** by the library, and by the browser itself when the options insist |
| WebKit | **Not run here**: the pipeline's WebKit job runs the same file |

## What had to be loosened

Nothing. `knip.jsonc` names the server half as an entry, because the test starts it by path.

## Commands and output

```
$ bun --version                       # the unpacked 1.5.0, first on PATH for the run
1.5.0
$ PURLAY_E2E_PORT=5720 CI=1 bun run e2e webauthn.e2e.ts --project=chromium-dark    # in apps/web
  3 passed (24.1s)
$ bun run check:licenses
licences: 472 packages, all compatible with AGPL-3.0
```

The refusals, in the library's words or as the browser library names them:

```
Response counter value 2 was lower than expected 2
Unexpected response origin "http://localhost:5720", expected one of: https://evil.example
startAuthentication with nothing to sign with:   NotAllowedError
startRegistration with an excluded credential:   InvalidStateError
```

## What surprised us

- **The library's default algorithms follow the runtime.** On 1.5.0, `generateRegistrationOptions`
  without `supportedAlgorithmIDs` answers `[-48,-35,-8,-7,-257]`, the first two post-quantum. The
  product names its algorithms.
- **`context.credentials` is narrower than an authenticator.** Flags are `0x45` at registration and
  `0x05` at sign-in: the user is always verified, whatever was asked, and neither backup flag is ever
  set, so every key is a `singleDevice` one. The counter is 0 at registration and one more at each
  sign-in, so the 0 and 0 of synced keys cannot be made with it. The key is always ES256.
- **It ignores the abort signal.** A prompt cancelled by the page still answers. The only refusal
  with a cancelled prompt's name is a sign-in with no matching key, so a test of cancelling has to
  make the refusal itself.
- User verification off needs the DevTools `WebAuthn` domain, which is Chromium's.

## What this did not show

A real authenticator, a real system prompt, a changed backup flag and a counter of zero from a
synced key. Those are for the software authenticator of the API tests and one check by hand before
a release. Linux WebKit is also unproved until the pipeline has run.
