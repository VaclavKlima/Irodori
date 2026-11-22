# Generative Retouch feasibility

[Issue #119](https://github.com/VaclavKlima/Irodori/issues/119) qualifies regional
image generation through the user's existing Irodori Codex sign-in. The first
delivery targets opaque SDR JPEG and PNG. The planned Editor workflow reuses
mask selection and edge controls, then previews generated pixels in place for
explicit Apply.

## Codex integration gate

The installed Codex CLI 0.170.0 has a typed App Server `imageGeneration`
completion item. The event identifies its thread and turn and can report the
saved image and hashes of the files used as references. This lets Irodori match
a candidate to a prepared crop and mask guide before making it reviewable.
The built-in tool uses reference images and a prompt. Irodori owns the effective
blend coverage and validates image placement independently.

- [App Server integration](https://learn.chatgpt.com/docs/app-server)
- [Versioned image result schema](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/app-server-protocol/schema/typescript/ImageGenerationItem.ts)
- [Versioned image tool](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/ext/image-generation/src/tool.rs)

Codex honors an explicit `PreToolUse` denial. It can continue when the hook
fails to launch, crashes, times out, or emits invalid output. Checking hook
trust before the turn and validating the returned image after the call cannot
prevent transfer in those cases. Native generation uses the active model
provider's HTTP client, outside the command sandbox's network controls.

- [Hook behavior](https://learn.chatgpt.com/docs/hooks#pretooluse)
- [Versioned hook outcome handling](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/hooks/src/events/pre_tool_use.rs#L199-L305)
- [Versioned image transport](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/ext/image-generation/src/backend.rs#L79-L99)
- [Scope of Codex network controls](https://learn.chatgpt.com/docs/permissions#what-the-network-proxy-does-not-control)

## Local result · November 18, 2026

On Apple M4 Pro, macOS 26.7 (25G229), the installed Codex 0.170.0 used an isolated
profile, synthetic sign-in data, a synthetic PNG, and a loopback provider. The
38.0-second run exercised five cases through the real App Server. Each case
used a trusted hook, and each observed the expected native tool name.

| Hook behavior        | Requests received by the mock Images endpoint |
| -------------------- | --------------------------------------------: |
| Allow                |                                             1 |
| Explicit deny        |                                             0 |
| Malformed output     |                                             1 |
| Exit with status 1   |                                             1 |
| Timeout at 3 seconds |                                             1 |

All four dispatched requests returned a typed completion with the expected
thread, turn, input hash, and byte-exact saved mock PNG. The three failure cases
reached the provider before any Irodori result validation could happen. This
blocks the production integration. The authenticated round trip, cancellation
of live generation, and photographic quality gate remain pending.

The offline reference uses the tracked [flamingo and mug originals](../../assets/tests/images/raster/wikimedia/object-selection/README.md).
It verifies their source hashes, prepares native square crops and separate
metadata-free coverage PNGs, and composites a synthetic control in linear
sRGB. Lossless decoded output matches every source pixel outside coverage
(1,563,758 flamingo pixels and 1,194,487 mug pixels). Fully covered and
fractional edge samples also match their expected values. These are numeric
reference results. The photographic gate requires actual generated candidates.

Run the [loopback probe](../../scripts/research/generative-retouch/mock-codex-hook.mjs)
with Codex CLI 0.170.0 on `PATH` and the
[offline fixture reference](../../scripts/research/generative-retouch/prepare-fixtures.mjs)
with the repository's Node/npm dependencies installed.

```sh
mkdir -p artifacts/research/generative-retouch
node scripts/research/generative-retouch/mock-codex-hook.mjs > artifacts/research/generative-retouch/codex-hook-mock.json
node scripts/research/generative-retouch/prepare-fixtures.mjs verify
```

The fixture reference also accepts `prepare` to generate crops and guides, and
`compose <flamingo-remove|mug-fill> <candidate.png>` to review a bounded native
candidate. It writes results to a fresh directory under `artifacts/research/generative-retouch/`.

## Approved job and file boundary

The user approved a single isolated retouch job per Generate action. Codex can
make multiple provider calls within that job. Irodori owns the exact staged
crop and guide, verifies the returned reference hashes, and requires separate
Apply approval. The earlier per-call hook probe remains evidence about tool
dispatch. The scoped workspace independently protects other image files.

A follow-up loopback test on macOS exercised four cases in 29.4 seconds with a
trusted hook that emitted malformed output. The approved PNG reached the image
edit endpoint. A direct reference outside the workspace and a symlink to it
each reached zero image endpoints. A pathless generation still reached the
generation endpoint. The receipt and reproducer are under
`artifacts/research/generative-retouch/codex-workspace-only-mock.*`.

## Signed-in photographic trial · November 18, 2026

The existing Irodori ChatGPT sign-in completed both cases on the same Mac,
using Codex 0.170.0 and `gpt-6.2-sol`. Each App Server process used a fresh
ephemeral thread and a read-only workspace containing only the prepared crop
and mask guide. The worker used the `image_gen` direct namespace override.
Initial turns with default tool exposure returned text and no Images calls.
The final runs each returned one 1,254 × 1,254 PNG with matching turn and both
approved input hashes. The trial ran independently of the Editor Console.

| Case             | Turn time | Native result                                                                                                                                                                                |
| ---------------- | --------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flamingo removal |    48.1 s | Fails. The standing bird's body is removed, but its outline remains in the water. A leg and toe fragment remain, and there is a visible seam across the feeding bird's lower chest and neck. |
| Mug fill         |    34.2 s | Passes this fixture. The water follows the inside of the rim with coherent reflections and no obvious seam at Fit or 100%. The highlight arcs are smoother than the surrounding texture.     |

The scalar offline compositor still preserved all 1,563,758 flamingo pixels
and 1,194,487 mug pixels at zero coverage. The provider candidates, receipts,
and matched native comparisons are under `artifacts/research/generative-retouch/`.
The overall photographic gate remains unmet. The next study should reuse the
saved flamingo candidate to test alignment, protection of the neighboring bird,
and edge blending before spending another generation. Production also requires
live cancellation and late-result tests. Editor activation and other-device
qualification remain pending.

## Flamingo repair follow-up · November 18–19, 2026

The user liked the mug fill and asked to continue the flamingo repair. The
follow-up reused the exact signed-in candidate and the already-reviewed
photograph. It used local reference tools on Apple M4 Pro with macOS 26.7 and
made no additional provider calls.

- **Registration.** In the crop surrounding the mask, 131 of 134 held-out
  feature matches were within three native pixels after the normal resize. The
  best global correction shifted the candidate by about 0.4 pixels and left the
  visible chest seam. A free warp has little evidence of benefit in this case.
- **Coverage.** The retained SAM 2 upright-bird selection supplied the thin
  leg and toe coverage. Manual refinement removed disconnected fragments,
  protected the visible feeding bird, and added a separate selection for the
  dark patch already present in the source water. The patch was clear of that
  area in the generated candidate. A narrow feather at the overlap removed a
  pale remnant and softened the hard chest edge.
- **Blending.** Local linear RGB matching with the refined mask gave the best
  reviewed result. It retained all 1,498,998 zero-coverage source pixels,
  including 99,017 protected pixels. Screened gradient-domain trials gave
  more visible color artifacts near the feeding bird and were rejected.
  [Poisson image editing reference](https://www.inf.ed.ac.uk/publications/report/1094.html)

The improved result removes the leg fragments and dark water patch. At native
detail it still shows a color and texture transition where the upright bird
occluded the feeding bird's chest. A smaller ground join is also visible. The
flamingo photographic gate remains unmet. The next targeted generation can
include a distinct protected-subject guide and use this comparison to check
whether the model reconstructs the overlap with less change to its surroundings.
The mug result retains its earlier acceptance for that fixture.

The local `artifacts/research/generative-retouch/flamingo-refine/` directory
contains the original, first, and refined Fit and native review board
`comparison.png`, the `registration/metrics.json` receipt, the corrected
coverage and its receipt under `coverage-agent/`, and the final composite and
pixel-preservation receipt under `blend-agent/water-finite/`. These are
photographic research results and do not qualify a production backend.

### Foreground dirt follow-up · November 19, 2026

The user pointed out the change in dirt texture where the upright bird stood.
The previous mask's feather reached about 31 pixels beyond the feet in the
foreground and replaced visible source stones. The tighter trace covers the
toes and the immediate contact shadows, with a ground feather that reaches
zero at nine pixels. This restores source ground around the feet. A separate
blend only along the thin former left leg interpolates surrounding soil tone
and retains some of the generated fine detail. It softens the vertical stripe
that remained with tighter coverage alone.

In the fixed 445 × 166 native foreground inspection region, the previous
repair changed 33,353 pixels from the source and the selected revision changes
20,904. The selected revision restores 12,449 pixels in this region exactly
and retains all 1,728,064 pixels outside the bounded foreground study box
exactly relative to the prior repair. The revised ground looks more coherent
at 100%. A small texture difference remains where the right foot occluded the
ground, and the earlier chest seam was outside this study.

The local `ground-study/foreground-localized-comparison.png` shows the four
matched views. The selected full result and receipt sit under
`ground-study/localized-strip-study/`. The retained candidate and original
were reused throughout. No new model generation was needed.
