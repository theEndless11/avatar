# Aster character study

A free, editable human/android bust for web experiments. This is a first character study, not a finished photorealistic or AAA character. The head uses the MakeHuman human topology, shape targets and skin texture; it is not constructed from primitive shapes.

## Files

### Local portrait fitting

The **Transfer skin detail** option uses the detected landmarks to sample skin from the source image onto the template's UV atlas. It uses a fixed frontal projection calibrated to the supplied fit. Strong changes of viewpoint, expression or facial proportions can misregister the texture. The GLB stores a replacement PNG and suppresses the separate eyebrow layer. The photo stays local. The viewer handoff stores a resized JPEG in session storage for uploaded photos when texture transfer is enabled. The JSON profile only contains measurements. Use `/output/female-lab/portrait-player.html` to compare the supplied image, the smile pose and prerecorded speech.

Run `node character-lab/serve.cjs` and open `http://127.0.0.1:8873/preview/fit.html`. Set `ASTER_PORT` to change the port. Choose a single front-facing face in even light. Switch between Original and Fitted, orbit the mesh, download the GLB and landmark profile or open the result in the speech viewer. Profile JSON contains facial measurements. The browser processes uploads locally and uses session storage for the viewer handoff.

The supplied image and the neutral template render were processed with the local MediaPipe Face Landmarker in `preview/vendor/face`. The preset uses cached points from `face-calibration.js`. The detector returns 478 points. The solver aligns the irises and uses 20 symmetric measurements to move vertices laterally and vertically with smooth falloff. It limits movement around the eyes and translates the mouth interior with the upper lip. The template provides depth, morph deltas and joint locations. An open mouth, head turn or perspective distortion can bias the estimate. Inspect closure and contacts on each fitted character.

Run the recorder with `--fitted --match` to regenerate the still and textured GLB, `--fitted --frames --brisk` for the clip and `--fitted --check-player` to verify playback. The styled viewer adds hair, eye shading and clothing separately.

Run `node character-lab/check_face_fit.mjs` for validation. For the reference comparison, run `record_female_progress.cjs` with `--fit-base`, then `--fit-base --fitted`, then `--detect-fit --fitted`. Follow with `node character-lab/check_face_fit.mjs --export`. The score uses the same detector and landmark pairs used to fit, so it only measures frontal alignment. Use `--check-fit` on the recorder to exercise upload, comparison and speech in Chrome.

### Separate female rig foundation (December 2026)

#### Home portrait viewer

Open `/preview/female-lab.html` and choose **Play reply**. The default 1.2× speed applies to sample speech and captured body playback. Speech cues, gaze, nods and the upper-body response follow the audio clock. The local sample is prerecorded. The independent motion captures have their own timing. Use **Original** for normal delivery and `?studio` for the previous styling.

The living room is a generated photographic background that crops to fit the viewport. It stays fixed when orbiting. The viewer reshapes the jaw contour, cheeks and nose at load time. Makeup and the navy neckline use the mesh's rest coordinates. The hair follows the head at the nape and blends to the upper spine over the shoulder. This keeps the ponytail in front during nods. Extreme poses can still intersect the shoulder. Run the recorder with `--fitted --angles --review` for six views and a nod check. The original GLB stays unchanged. Adaptive rendering reduces the pixel count when frames take too long. Turn it off for full resolution up to device pixel ratio 2. Add `?smooth` for the multisample antialiasing used in the offline preview, at higher GPU cost.

Run `node character-lab/check_reply_motion.mjs` for the chest layer. Run `node character-lab/record_female_progress.cjs --bench` and add `--fixed` to compare at 640 pixels. This uses Chrome SwiftShader and a preloaded audio sample. The play promise measures browser startup of playback only. Use `--frames --brisk` to generate the 30 fps offline review.

#### Phrase-timed facial performance

`preview/conversational-performance.js` segments the sample's viseme pauses into expression envelopes, gentle head nods, held gaze positions and pause-preferred blinks. Both identity viewers use the same generator. This is an authored friendly performance, not semantic emotion inference, audio-energy analysis or learned gesture generation.

The performance layer counter-rotates eyes against its added head movement so a held gaze does not follow every nod. Authored blink envelopes bypass the controller's second smoothing filter, allowing full closure; clearing the layer restores normal manual/autoblink behavior. Speech articulation and lip closure retain priority.

Run `node character-lab/check_conversational_performance.mjs`, `node character-lab/check_character_performance_layer.mjs` and `node character-lab/check_female_performance.mjs` for timing, composition and controller regressions. Export with `node character-lab/export_female_mouth_sequence.mjs --conversation`, then run `audit_conversational_mouth.py` in Blender against the canonical blend. Its 440-frame comparison checks added dental triangle crossings against mouth-only speech, not anatomical correctness, penetration depth or visual realism. `check_female_lab.cjs` rejects stale audit hashes. Regenerate paired views with `record_female_progress.cjs --review` (also `--variant`) and the offline clip with `--frames`.

#### Upper-lip edge correction

The former upper-lip shapes raised the front almost uniformly while giving the front bulge less inner-lip lift than adjacent rows. `upper_lip_shape.py` adds a smooth, at-most-1 mm outer-edge lift to `UpperInnerLip`, using each identity's oris05/oris06 landmarks and upper-lip weights. It affects 39 canonical vertices, preserves the base mesh and other shapes, fades before the corners, and remains off at full speech closure. Both identities have been rebuilt with it.

For the strongest sample opening, the central 5342-to-466 vertical span changes from 6.244 to 5.785 mm; for F/V, 6.569 to 6.075 mm. This is a geometry proxy, not anatomical lip thickness. Rest and full-seal geometry remain unchanged. `audit_upper_lip.py` compares 440 speech frames plus 17 combination/closure poses against `output/upper-lip-baseline/female-lab.blend`: no added dental triangle-crossing pairs. Existing contact/visibility audits and original capture retargets are refreshed. The structural check rejects stale upper-lip reports. These tests do not establish all-pose collision freedom or realism.

The dark upper band is mainly lighting/normal-driven: sampled upper-lip texture values are not darker than the lower lip, and disabling shadows does not remove the band. The viewer now offers **Softer skin diffuse lighting**, a bounded diffuse-wrap approximation affecting only the canonical skin material. It does not alter texture, teeth, eyes, specular or emissive lighting, and it is not true subsurface scattering. Toggle it off for original shading.

Inspect `output/female-lab/upper-lip-review/index.html` for identical-camera geometry comparisons with original shading. `record_female_progress.cjs --lip-review` regenerates them; `--lighting-review` writes unlit, shadow-off and diffuse comparisons. `check_upper_lip_shape.py` and `check_skin_lighting.mjs` validate bounds, identity-local behavior, material isolation and toggling. `upper_lip_probe.py` at repository root measures the saved baseline; `-- --current` measures the current canonical blend. The coordinated speech clip is regenerated separately with `--frames`.

#### Reusable identity and coordinated performance prototype

Open `http://127.0.0.1:8873/preview/female-lab.html` and play the sample audio. **Coordinated performance** layers authored expression, blink, gaze and head keyframes over speech; uncheck it for the mouth-only comparison. **Identity** switches to an isolated geometry variant using the exact same viewer and facial controller. The alternate is not a finished second character, and neither character is visually approved. Captured body clips remain disabled for the variant until retargeted to its rest pose.

`preview/character-performance-track.js` is a deterministic, rig-independent timeline of named expression controls and bounded angles. `preview/character-performance-layer.js` applies it to this template, restores offsets before body animation and protects manual edits. This is authored performance, not emotion learned from speech. Existing mouth shapes and limitations remain; the previous mouth-only collision audits do **not** certify new expression combinations or the variant.

Build another same-topology identity from data, without animation-code edits:

```powershell
& character-lab/tools/blender-4.5.9-windows-x64/blender.exe --background --python-exit-code 1 --python character-lab/build_female_lab.py -- --profile character-lab/characters/identity-variant.json --output character-lab/output/identity-variant
```

Profiles currently expose only target strength and adult height. They validate before scene deletion, reject unknown fields, and prevent non-default identities from overwriting canonical output. Default invocation preserves existing build parameters. Reports record identity and source-topology fingerprints. Same authoring topology does not imply byte-identical GLB vertex layout: material partitioning and hair triangulation can change.

Validation: `check_character_profile.py` (Python), `check_character_performance_track.mjs`, `check_character_performance_layer.mjs`, `check_character_identities.cjs` (Node), and `check_character_topology.py` (Blender with `--python-exit-code 1`). Retain `check_female_performance.mjs` and `check_female_lab.cjs` for original speech/asset regressions.

`node character-lab/record_female_progress.cjs --review` writes mouth-only/coordinated fixed-pose comparisons; add `--variant` for the second identity. `--frames` creates `output/female-lab/coordinated-speaking-offline.mp4` and source-hashed frame metadata. These offline captures are not real-time benchmarks. Comparison pages are in each identity's `performance-review/index.html`.

**Remaining quality gates:** replace weak procedural lip/expression shapes with a validated canonical expression library; validate combination correctives and dental/tongue contacts on both identities; add per-identity calibration and automated rejection gates before accepting new characters. Arbitrary external GLBs still need registration/retopology. This scaffolding reduces duplicated code; it does not automate anatomical quality or simulate nerves.

F/V upper-tooth exposure: lower-lip roll now also recruits upper-lip raise and inner-lip clearance, rather than tying those controls only to jaw opening. Pucker suppresses this coupling; full speech closure clears it. Both manual F/V inspection and timed speech use the same controller path. `audit_labiodental_exposure.py` compares the strongest F/V sample with and without this coupling: from the mouth camera, unoccluded central upper-crown triangle-centroid samples increase from 0 to 14 (front camera: 0 to 26). These are line-of-sight counts, not pixels, anatomical contact or a realism score. Run this Blender audit after exporting the speech sequence; the structural check rejects stale exposure results. The lip-corrective audit now also removes this upper-lip coupling in its baseline comparison.

Distinct speech shapes: the female surface now has 17 morph targets, adding **LowerLipRoll** and **LipFunnel**. The lower-lip roll moves weighted central tissue upward by up to 2 mm and inward by up to 0.8 mm. The funnel brings the mouth corners inward by up to 2 mm with 1 mm projection, layered with pucker and suppressed by closure. The female-only cue adapter blends the F/V roll on the same anticipatory audio clock as the existing visemes; the male sampler is unchanged. Use **Articulation check → F / V lower-lip roll** for inspection. This is an approximation, not a guarantee of physical upper-incisor/lower-lip contact.

After sequence export, run Blender with `--background character-lab/output/female-lab/female-lab.blend --python-exit-code 1 --python character-lab/audit_lip_correctives.py`. It compares dental/body triangle crossings with the two new shapes enabled and disabled in otherwise identical poses. The current 440 speech frames introduce no new crossing pairs. The structural test requires this report and checks its model/controller hashes. Existing intersections and unseen pose combinations remain unresolved; passing this test does not prove anatomical realism.

Lip/tongue deformation follow-up: rounded lips now combine lateral narrowing/projection with up to 0.8 mm of opposing upper/lower lip compression, using the authored central lip weights. Stretched lips add a smaller 0.4 mm compression. Tongue lift tapers the front laterally by up to 6 percent; retraction adds up to 4 percent taper and a 0.5 mm downward tip curl. The tongue base shape and lip-seal target are unchanged. These are bounded, authored refinements of existing shapes, not captured phoneme shapes or muscle simulation. Structural tests check compression direction/caps, inward tongue taper and retraction curl; contact and close-up rendering audits must still pass after each rebuild.

Enamel shading follow-up: the upper and lower arches now assign their 16 disconnected tooth crowns to a separate warm enamel material (roughness .24, restrained clearcoat). This removes the old atlas's painted gray lighting from the crowns rather than whitening the gums or increasing scene illumination. Gums retain their existing tissue texture, and the exported crowns retain depth-dependent vertex shading. Crown positions, topology, skin weights, lip shapes and tongue motion are unchanged. This is a dental appearance correction, not a new anatomical rig or a fix for all speaking deformation. The structural test verifies separate gum/enamel primitives and material properties; rerun the mouth-only browser review after rebuilding.

Visibility follow-up: `audit_mouth_visibility.py` distinguishes sampled tongue/gum crossings from contacts exposed to the fixed **Mouth detail** and **Face** camera positions. Run it with Blender `--background character-lab/output/female-lab/female-lab.blend --python-exit-code 1 --python character-lab/audit_mouth_visibility.py` after exporting the mouth sequence. It also runs the existing 440-frame tongue validation. The current 53 visibility poses (22 diagnostic poses plus 31 speech samples) have no unoccluded crossing samples from either camera. This does not prove that all rendered frames, arbitrary orbit views, coplanar surfaces or volume contacts are clean. The audit writes `mouth-visibility-validation.json`, records source hashes, and leaves the saved model unchanged. `check_mouth_visibility.py` tests its intersection and ray-occlusion helpers in Blender. Upper-gum geometry remains unchanged: small exploratory adjustments did not justify further anatomical distortion just to reduce overlap counts.

Protected gum and tongue-surface follow-up: `female_gum_fit.py` fits only the lower gum, preserving every crown vertex. Its 4 mm displacement cap fades near crowns and near the skin sampled over mouth poses; the earlier unprotected candidate was rejected because it introduced lip intersections. The rebuilt lower gum has zero tongue crossings and zero new body or nonadjacent self-intersection pairs across 440 actual-controller speech samples. There are still up to 37 tongue/upper-gum pairs and 40 existing lower-gum/body pairs, so the mouth is not fully collision-free. No teeth or faces were removed. The tongue adds a shallow central groove and edge rounding (less than 1 mm displacement), with roughness reduced from .60 to .42. These are restrained authored contours, not muscle or saliva simulation. **Mouth detail** provides a closer inspection camera.

After the sequence export, run Blender with `--background character-lab/output/female-lab/female-lab.blend --python-exit-code 1 --python character-lab/audit_gum_contacts.py` as well as the tongue and mouth audits. `gum-contact-validation.json` compares fitted gums against the unfitted positions retained in the Blender mesh, and the structural check rejects stale results. Existing upper-gum and inner-mouth intersections remain separate acceptance gates.

Tongue-fit follow-up: the proxy is now 85% of its original lateral width and smoothly retracted by up to 4 mm toward the front, with its weights, topology and articulation shapes retained. The read-only validation finds no tongue/tooth-crown crossings or nonadjacent tongue self-intersections in 22 diagnostic combinations and 440 sampled frames from the actual speech controller (30 fps). These are surface-intersection tests, not penetration-depth, full-volume or anatomical guarantees. Before the protected gum correction, the sample still had up to 37 upper and 206 lower tongue/gum overlapping face pairs; lower pairs are now zero. Visible tongue shape still needs artistic refinement. Before fitting, the full-open pose had 128 tongue/lower-crown crossing pairs; the fitted pose has zero.

After rebuilding the female asset, run `node character-lab/export_female_mouth_sequence.mjs`, then Blender with `--background character-lab/output/female-lab/female-lab.blend --python-exit-code 1 --python character-lab/audit_tongue_fit.py -- --verify`. This writes `tongue-fit-validation.json`; the structural test rejects stale model/controller/cue hashes. The mouth landmark audit and all four motion retargets still need rebuilding as described below. Running the tongue audit without `--verify` performs an exploratory fit sweep relative to the currently saved mesh; it never saves the Blender scene.

Preview: `http://127.0.0.1:8873/preview/female-lab.html` after running `node character-lab/serve.cjs` from the workspace root. The male model, its motion mappings and the Sonnet hand-audit bundle are unchanged.

Mouth update: `LipSeal` now fits the opposing center-lip landmarks in depth as well as height. The original full-seal pose left a 7.005 mm center-pair distance; the rebuilt `.blend` audit measures zero at those two landmarks. This is not proof of contact along the entire lip seam. Upper teeth remain head-bound and lower teeth jaw-bound; the audit verified their attachment rather than moving correctly fitted teeth arbitrarily. TongueLift (up to 3 mm) and TongueRetract (up to 2.5 mm) now deform the fitted tongue and receive the existing tongue viseme cues. Combined tongue/teeth collision is not solved. Speech jaw range is now 0.20 radians at full control, a prototype tuning value, not an anatomical limit.

Speaking-mouth correction: the upper inner lip was hiding the incisors even when the outer lip lifted. `UpperInnerLip` adds a bounded 3 mm inner-lip lift driven by jaw opening, suppressed by sealing and reduced by rounding. `TongueLower` adds up to 3 mm broad lowering during opening and yields to tongue-tip lift. Neither changes the rest mesh, tooth placement or rig weights. In the exploratory 2,989-ray frontal audit at 0.20 rad jaw opening, upper-crown hits increased from 8 to 82 with the selected lip shape. Tested shapes had no detected new affected-region self-intersections, but tongue/dental intersections remain and combined rounded/tongue-tip poses are not collision-certified. Depth-weighted vertex colors darken the tongue and rear teeth while preserving their textures; this is an artistic cavity approximation, not dynamic ambient occlusion. Run `node character-lab/check_female_lab.cjs --mouth-only` for closed/open/rounded/tongue and three timed speech screenshots in `output/female-lab/mouth-review-*.png`.

Verified speech poses own the mouth while active, so a manual jaw slider cannot defeat M/B/P closure. Already-coarticulated audio-clock poses are no longer low-pass filtered again; pucker suppresses conflicting stretch, and smiles yield partially to rounding/closure while brow expression remains independent. Stopping speech restores manual controls. The **Articulation check** menu isolates closed, open, rounded, wide and tongue-tip poses. `node character-lab/check_female_performance.mjs` tests these layering rules. `audit_female_mouth.py` runs against the saved Blender file without changing it and writes `output/female-lab/mouth-audit.json`; rerun it after a build before the structural/browser checks. The sample is still Microsoft David, not live Chatterbox, and this work does not establish photorealistic or production-quality lip sync.

The female preview now uses a locally generated 3D room, warm studio lighting and soft shadow maps (no remote imagery or background service). Full body, conversation framing and face presets ease over 0.65 seconds; dragging interrupts the camera transition and reduced-motion preferences disable it. Hide controls gives a clean presentation; Escape restores the panel. The inspection grid is opt-in. This presentation does not add foot locking, collision correction or live speech synchronization; those remain separate motion-system gaps.

The optional **Prevent foot-floor penetration** preview safeguard samples actual skinned vertices with at least 50% foot/toe influence, including morph deformation. An independent parent lifts the whole avatar just enough to keep these sampled vertices 2 mm above the floor; upward correction is immediate, release decays over 0.12 seconds. It does not modify bones, saved captures or rest poses. The UI exposes minimum sampled height and correction in millimetres. This is vertical clearance only, not planted-foot locking, leg IK, locomotion or full mesh collision; vertices outside the selected foot region are not constrained. `node character-lab/check_female_grounding.mjs` validates skin sampling, clearance, nonaccumulation, smooth release and reset.

**Experimental support stabilization** is off by default and applies only during whole-body captures. Low, slow ankles are treated as likely supports after a short confirmation period. Their horizontal anchors drive a smoothed, bounded (8 cm) whole-avatar offset; leg rotations and lengths remain untouched. Ankle height relative to rest is only a contact heuristic, not a sole sensor. Opposing foot movements cannot both be locked with one translation, and intentional movement can be misclassified. Pausing holds the offset, scrubbing/reset/disabling clears it, and switching captures clears contact history while retaining the current offset. It is not locomotion, independent foot IK, or an anatomical constraint solver. The browser test records before/after total foot travel (including intentional motion, not a pure sliding score) in `output/female-lab/support-review.json`.

- `build_female_lab.py` builds `output/female-lab/female-lab.blend` and `female-lab.glb` from locally retained sources. Run with `tools/blender-4.5.9-windows-x64/blender.exe --background --python build_female_lab.py` from `character-lab`.
- Canonical MakeHuman 163-joint skeleton, fitted to the female target using mesh landmarks and MPFB bone rolls. Includes split limb segments, metacarpals, fingers, toes, eyes, jaw and facial joints. This is a deformation skeleton, not a biological skeleton or nerve simulation.
- Uses native topology-indexed weights instead of heat auto-skinning. The body has 13,380 vertices and 124 bones with authored body influences; having 163 joints does not mean every joint moves the body surface. Eyes have separate eye weights, upper teeth follow the head, lower teeth follow the jaw, and the tongue uses transferred native weights.
- Browser-compatible strongest-four influences are normalized. Average discarded weight fraction is 0.00832; maximum is 0.30. These figures quantify truncation, not visual error; difficult face/shoulder poses still need inspection and corrective work.
- Seven diagnostic clips, skeleton overlay, close-up camera, direct local XYZ controls for every joint, timeline and reset. Inspection sliders are not anatomical limits.
- Fitted teeth, tongue, brows and short hair; skin texture; fifteen prototype facial morphs (smile, pucker, stretch, seal, brow raise/frown, upper-lip raise, upper-inner-lip correction, left/right blink, left/right cheek raise, left/right lid tighten, jaw-cheek corrective), plus three tongue morphs. Upper-lip raise is coupled to vowel opening and suppressed for closure/rounding rather than relying entirely on jaw rotation. Brow meshes inherit the facial morph displacements. Hair and brows export with alpha masking. These are procedural starting shapes, not validated corrective sculpts or a complete FACS rig.
- Expression presets, automatic/manual blinking and sample speech playback. The existing sample's WAV hash and timing metadata are verified before using its approximate viseme cues for jaw/seal/pucker/stretch. If validation fails, the UI reports loudness-only fallback. The sample is Microsoft David, not Chatterbox; no live TTS or microphone is connected.
- `node character-lab/retarget_female_motion.mjs` builds a separate 15.8-second motion3 capture with 16 upper-body tracks and a source/target hash report. Run it after every female GLB rebuild. It traverses the actual split-bone hierarchy and inherits forearm rest alignment at the wrists. Upper-arm and forearm local-Y twist is shared equally across both segments, preserving distal world orientation. Across 475 frames the measured wrist position difference is below 0.000001 metres and angle difference below 0.001 degrees. These are kinematic checks, not a skin-contact or visual-realism guarantee. Fingers/legs stay at rest; there is no contact solver or root travel. Use **Play captured body motion**, then play the sample to layer face and body; this does not make the capture speech-conditioned or semantically synchronized.
- `node character-lab/check_limb_twist.mjs` tests swing/twist separation with rotated rest frames, signed twists, split ratios, invalid inputs and preservation of the distal transform. The equal split is a deformation heuristic, not muscle simulation or an anatomical limit solver.
- Captured source/mode selectors now offer `motion1` and `motion3`, each in upper-body (16 tracks) and whole-body (27 tracks) modes. Whole-body mode includes pelvis, hips, knees and feet, with split-leg twist distribution. Initial source yaw is removed once so the character starts facing forward; subsequent pelvis rotation is retained. Root translation is still discarded: this is not locomotion, foot locking or collision correction. Reports expose ankle-joint height/step measurements, not sole clearance or verified ground contact.
- Rebuild all four capture assets with `node character-lab/retarget_female_motion.mjs --source=motion1`, the same command with `--full-body`, then repeat both commands with `--source=motion3`. `node character-lab/check_female_motion.mjs` validates the actual GLBs and source/target/output hashes, rotation normalization, track counts, moving pelvis/legs and twist endpoint preservation.
- Captures play once and hold the final pose instead of wrapping across a discontinuous loop seam. Entry/replay/source switches blend over 0.25 seconds; diagnostics still loop. Seeking cancels the blend and samples the exact requested pose. Paused/end-of-capture poses accept facial expression and speech layers without resetting the body. Reset, scrubbing and source changes cancel obsolete pending loads so late downloads cannot unexpectedly restart playback. Current-selection validation failures remain visible in the capture status.
- `preview/female-playback.js` isolates playback/transition state from face controls. `node character-lab/check_female_playback.mjs` has 13 tests covering transition interruption, differing track sets, pause/resume, exact seeking, capture completion, original-rest restoration after manual posing, and atomic rejection of unresolved animation bindings. The browser regression additionally exercises whole-body leg motion, source switching, cancelled loads, visible validation errors, completed-capture hold and replay.
- `node character-lab/check_female_lab.cjs` checks exported joints, attachments, morphs, alpha masks, bind matrices, normalized weights and capture target hash. Add `--browser` for Chrome motion/expression/blink/verified-speech/interruption/layering/reset checks and screenshots. Current textured/morphed GLB is approximately 12.8 MB, not the original 2 MB rig-only file.

**Architecture decision:** continue with an editable, consistent-topology mesh plus an authored deformation rig. Add an animator/control layer (IK targets and constraints) above it, then pose-dependent corrective shapes, expression/viseme controls and captured motion. A generated static GLB is useful as an appearance reference but is not a substitute for this deformation setup. Neither thousands of bones nor simulated nerves solve bad weights, joint axes, missing mouth geometry or poor retargeting.

Coordinated face layer: `preview/facial-coupling.js` maps the current expression and articulation state into cheek lift, lid tightening and a nonlinear jaw-cheek corrective. Smile raises the cheeks and tightens the lids together; concern adds restrained lid tension. Blink suppresses tightening independently per eye. Jaw opening recruits cheek deformation quadratically, reduced by rounding. The cheek masks exclude the central mouth region to limit interference with lip seal, but this is not a contact guarantee. **Expression strength** scales emotion without scaling the speech jaw or viseme controls; reset restores full strength. Native weight regions define the procedural shapes, not anatomical muscle fibres. Tests check bounded nonempty exported displacements, control combinations, blink suppression and center-lip closure.

For fine-grained realism, the next asset work is artist-sculpted or captured expression shapes and combination correctives, followed by expression-driven wrinkle normal maps, calibrated skin shading and contact checks across lip/teeth/tongue/eyelid poses. A lightweight runtime can blend those authored results rather than simulate nerves. [Epic's facial rig documentation](https://dev.epicgames.com/documentation/metahuman/metahuman-dna-rig-definition-and-rig-operation) describes the reference pattern of semantic controls driving joints, fine vertex displacements and material parameters. Our implementation uses local assets and heuristic coupling; it does not implement that rig, learned muscle dynamics, skin volume preservation or dynamic wrinkles. More procedural motion alone will not deliver scanned-face realism.

This is an engineering recommendation, not a claim that MakeHuman beats every avatar system or already delivers AAA realism. [MPFB's rigging documentation](https://static.makehumancommunity.org/mpfb/docs/characters/rig.html) distinguishes deformation rigs and optional IK helpers. [Epic's MetaHuman documentation](https://dev.epicgames.com/documentation/metahuman/the-metahuman-component-for-unreal-engine) describes body/neck correctives and quality/performance tradeoffs; that layered design, rather than nerve simulation, is the relevant reference.

Remaining acceptance gates: validate joint axes and deformation under asymmetric poses; correct dental/lip/tongue contacts and eyelid intersections across combined poses; author pose-dependent corrective shapes; integrate live speech timing and semantic gestures; validate split-limb and whole-body transfer visually and add foot/contact constraints and root travel; improve hair/materials and benchmark target devices. Screenshots demonstrate basic eyelid closure and mouth/teeth visibility, not anatomical accuracy. The blue suit remains a material region. No photorealism or target-device performance claim follows from the structural tests.

Female source provenance (downloaded upstream files retained locally; SHA-256 values recorded in `output/female-lab/rig-report.json`):

- `source/female/female.target`: [MakeHuman female macro target](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/macrodetails/caucasian-female-young.target).
- `source/female/default.mhskel`: [canonical skeleton](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/rigs/default.mhskel), retained as reference.
- `source/female/default_weights.mhw`: [matching authored weights](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/rigs/default_weights.mhw).
- `source/female/rig.default.json`: [MPFB fitting landmarks and rolls](https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data/rigs/standard/rig.default.json).

### Existing male assets

- `output/aster-android.glb`: portable model with embedded textures, android details, separate eyes, a Blink morph and Breathing/Blink animation clips.
- `output/aster-human.glb`: the same character without android seams, collar trim or signal light.
- `output/aster-master.blend`: editable Blender scene with materials, lights, camera and animations.
- `output/aster-preview.png`: Blender render with a transparent background.
- `preview/index.html`: local interactive viewer with human/android visibility, eye tracking, animation controls and signal color.
- `build_character.py`: reproducible build using the locally retained source assets.

## Preview

### Local head workshop

Open `http://127.0.0.1:8873/preview/review.html` for neutral source-asset inspection.
This is a review tool, not a replacement head or a realism improvement. It loads
the actual human GLB without runtime facial patches or animation. Compare front,
three-quarter and profile views in exported-material, clay and wireframe modes.
The inventory reports exported morphs and texture-map presence; procedural Blender
shading is not assumed to survive export. These checks do not certify appearance.

Load future locally authored, self-contained GLBs with the file picker. Files are
not uploaded; external resource references are blocked. Imported characters use
whole-asset framing and can be orbited/zoomed. The Aster-specific head crop is
disabled for imports. Manual acceptance flags reset on each successful load and
can be saved with the asset inventory as an inspection report.

The next production gate is an artist-refined neutral head in the editable Blender
master, with fitted eyes/lids, resting lips and mouth anatomy, plus portable baked
surface maps. Approve front/profile/three-quarter views before authoring facial
correctives or reconnecting speech. Preserve a versioned base topology; identities
may share control names, but need individual fitting and deformation review.
Keep the existing Aster exports as experimental fixtures rather than overwriting
them with unreviewed replacements. No cloud character service is required.

### Eye fitting revision (head-v2)

Open `http://127.0.0.1:8873/preview/review.html?revision=head-v2` and switch
between Original source and Eye fitting revision under identical viewer lighting.
`output/head-v2/aster-head-v2.blend` is a separate editable source, not a runtime
patch. `refine_head.py` rebuilds it from the original master and retained CC0
high-resolution eye OBJ/fitting files. Each eye has 532 source vertices; the
static GLB has 44,804 triangles versus 42,936 in the original human export.

The original eye shader ignored texture alpha. The revised shader connects it,
matching the [source eye material's transparency setting](https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/eyes/materials/brown.mhmat).
The editable `EyelidSurfaceFit` shape moves intersecting socket vertices outward
by at most 2 mm against the fitted eye surface. Toggle its value in Blender to
inspect the correction. This is a bounded fitting pass, not a completed eyelid
sculpt or a validated closed-eye pose. Original head proportions are retained.

The revision removes stale blink/breathing animation and exports the evaluated
neutral mesh with no morphs. Do not connect the old procedural speech rig to this
asset. Skin normal/roughness maps, full anatomy refinement and mouth construction
remain unfinished. Blender render lighting is not identical to the web renderer.
Front, three-quarter and side reference renders are in `output/head-v2/`.

Rebuild locally in PowerShell:

```powershell
& ./character-lab/tools/blender-4.5.9-windows-x64/blender.exe --background --factory-startup --python character-lab/refine_head.py
node character-lab/check_head_revision.mjs
node character-lab/check_face_preview.cjs --review
```

The portable Blender archive was verified against the retained SHA-256 manifest.
No system installation or hosted character service is used. Revision checks also
verify that the original human GLB and Blender master remain byte-for-byte intact.

On Windows (or any machine with Node), run `node character-lab/serve.cjs`
from the workspace root, then open `http://127.0.0.1:8873/preview/`.
This server binds only to localhost and serves the preview/output folders.

The Face pose lab adds eight procedural controls at load time, mouth-shape
and expression presets, a close-up camera, and pose JSON export. Disable
breathing/blinking and pointer following to inspect a static pose. Neutral
resets all manual face controls. Lip closure suppresses the jaw-open control.

This is the first manual rig study, not trained lip sync. The deformations
are specific to Aster's current geometry and require visual/artist refinement;
they do not establish accurate phonemes or sealed lips. The viewer now adds
ten upper and ten lower beveled tooth crowns. Upper teeth remain fixed; lower
teeth follow the jaw hinge. Procedural gum lines and a resting tongue fill the
interior; lower gums and tongue follow the same hinge. They are fitted proxy
geometry, not anatomically sculpted assets or an articulated tongue rig.
Independent eyelids are not implemented; sample speech playback is described below.
Android seam accessories remain static during deformation. The new controls
exist in the viewer only; downloaded GLBs and the Blender master remain the
original assets. Saved JSON identifies the procedural rig version and weights.

Run `node character-lab/check_face_rig.mjs` for geometry/control checks on both
actual GLB files. This does not establish visual quality or real-time performance.

`node character-lab/check_face_preview.cjs` runs a dependency-free headless
Chrome check on Windows (override `CHROME_PATH` for another installation).
It checks loading, pose buttons, neutral reset, mobile overflow, and reduced
motion, and saves `output/face-*.png`. It retains its temporary browser profile
for diagnosis. Use an unused port 8873 when running this check.

The jaw uses connected-mesh lip weights to distinguish the inner lower lip
from the upper lip, and rotates around a hinge rather than translating the
whole lower face. Occluded mouth-interior triangles are excluded in the viewer
and replaced by a recessed dark cavity rendered on its inward-facing surface;
this keeps the cavity from occluding the lower teeth and tongue and prevents the original interior
from stretching into a sheet across the teeth. Original GLB geometry is retained
on disk. Remaining interior vertices retract and receive cavity shading.
This corrects the original folded lip peaks; the rig remains a procedural study,
with corner texture stretching and dental proportions requiring artist review.
Teeth and these rig corrections are viewer-only, not baked into the GLB/master.

From `/var/www/character-lab`:

```sh
python3 -m http.server 8873 --bind 127.0.0.1
```

Open `http://127.0.0.1:8873/preview/` on the machine running the server. For a remote development machine, forward port 8873 through SSH. Opening the HTML directly with `file://` will not load ES modules or the GLB reliably. This preview has not been published to an existing website.

All browser modules are vendored; the preview needs no CDN, package installation or build step. The local server serves the entire project folder, including the downloadable Blender master. Use a dedicated public-assets folder for eventual deployment.

## Rebuild

```sh
/var/www/character-lab/tools/blender-4.5.9-linux-x64/blender --background --threads 6 --python /var/www/character-lab/build_character.py
```

Blender is installed portably in `tools/`, not as a system package. Its downloaded archive was checked against the official Blender SHA-256 manifest, retained as `tools/blender.sha256`.

## Website integration

Copy a GLB into your chosen app's public assets and load it with a glTF-capable renderer. No changes to the managed Nuxt apps or workspace dependency graph were required for this project.

- Units: metres. GLB uses Y-up; Blender uses Z-up.
- `Eye_L` and `Eye_R` are independently movable objects.
- Meshes have a named `Blink` morph. glTF may split a mesh by material, so update all matching mesh primitives.
- Play `Breathing` for the subtle four-second idle loop. `Blink` is a separate animation, or drive its morph manually as the viewer does. Avoid driving the same morph through both paths at once.
- `Android_` objects can be hidden for the human appearance.
- Material `Signal cyan` controls the emissive color.
- The preview respects the initial reduced-motion preference; animation can be explicitly enabled with its controls.

The master includes procedural skin micro-bump and subsurface scattering. These are not baked into the GLB, so the web render differs from Cycles. The GLB carries the skin color texture and standard PBR material properties. Lighting strongly affects both versions.

## Scope and next refinement

The original asset is bald and has no full-body skeleton, speech visemes, facial performance rig or hair simulation. This describes the original demo, not the separate articulation lab below, which adds a facial rig, fitted blinking and selectable hair. The original blinking deformation is a first procedural approximation and needs artist refinement for close-up work. The clothing is a material region on the bust, not a removable garment. Human mode preserves it. The breathing animation subtly scales the bust; it is not a physically simulated chest rig.

Next quality improvements would be eyelid/eye fitting, facial sculpt refinement, baked skin normal/roughness textures, fitted clothing, hair cards and mobile profiling on actual devices. Desktop and emulated mobile browser checks do not establish performance on real phones.

## Speaking preview

### Silent bone-driven articulation diagnostic

Open `http://127.0.0.1:8873/preview/articulation.html`. This is a new experimental
rig, separate from the older speaking demo. It uses the existing Aster mesh as a
mechanics fixture, not the HY3D character's sealed surface. HY3D remains unchanged.

The head and jaw are real glTF bones with normalized skin weights. Upper teeth
remain head-bound; lower teeth and the tongue share the jaw bone. A jaw rotation
is no longer represented by an interpolated facial morph. Lip seal is independent
of jaw rotation, with three jaw-conditioned corrective shapes. Bone skinning uses
linear blending consistently in Blender and the web renderer; no unsupported
Blender-only volume-preservation setting is assumed to survive export.

Editable dental arches (including gums) and tongue come from the official CC0
MakeHuman system assets, retained under `source/mouth/`. `manifest.json` records
archive source paths and SHA-256 hashes. `fetch_mouth_assets.py` retrieves only
those files using bounded ZIP ranges and verifies their ZIP CRCs; it is not needed
for ordinary rebuilds. Asset license: `source/LICENSE.ASSETS.md`.

Rebuild with the retained portable Blender:

```powershell
& ./character-lab/tools/blender-4.5.9-windows-x64/blender.exe --background --factory-startup --python character-lab/build_articulation.py
node character-lab/check_articulation.mjs
& ./character-lab/tools/blender-4.5.9-windows-x64/blender.exe --background --factory-startup --python-exit-code 1 --python character-lab/inspect_dental_fit.py -- --check
node character-lab/check_face_preview.cjs --articulation
```

The source is `output/articulation/articulation.blend`. Select `ArticulationRig`
and edit its custom properties (`jaw`, `seal`, `pucker`, `stretch`, `upper`,
`lower`, `smile`) to test the same controls in Blender. The skin's shape keys and
vertex groups remain editable. The portable counterpart is `articulation.glb`;
`rig.json` records the diagnostic limitations and rim interpolation measurements.

`lip_surface.py` traces the existing 76-vertex quad lip loop, separates its upper
and lower arcs, and builds closure and rounding corrections at three jaw angles.
A 4 mm surface-distance support region carries the lip body with the rim; its
displacement is smoothed before propagation into surrounding tissue. A further
24 displacement-smoothing passes soften the support transition while preserving
the rim and inner-mouth anchors, without changing vertex count or runtime cost. Corrections
are solved in posed space and converted back through each vertex's skin transform.
Rounding targets a smaller elliptical aperture with forward projection rather
than adding an ever-larger opening as the jaw rotates. No runtime solver or
additional inference model is introduced. This is an Aster-specific correction,
not an automatic rigging solution for arbitrary GLBs.

Closure now smooths corner displacements rather than absolute positions, retaining
the original local surface detail while preserving rim constraints. The
contact curve averages the source upper/lower lip contours, with a small central
forward correction rather than replacing the lip line with a generic curve; more of
the closure comes from the lower lip instead of rolling the upper lip downward.
The shared mouth corners use 30% jaw influence instead of the original 94%,
with a 6 mm quartic-exponential transition into surrounding tissue. This aligns
their skinning with the closure target rather than stretching a jaw-bound corner
against a head-biased corrective. It does not change the dental bone weights.
Rounding uses 52% of the resting rim width at neutral jaw, widening to 70% at
full jaw opening instead of forcing the same narrow aperture throughout. It preserves source mouth depth,
with forward projection under 6 mm at the upper central rim and under 8 mm
across the whole rim, and a larger lower than upper aperture. These bounds
reduce the exaggerated pursing; they are not anatomical certification.
At larger jaw angles, the rounding correctives add up to 3 mm of lateral forward
compensation to keep the narrowed lip surface in front of the upper teeth. The
projection bounds above describe the neutral-jaw rounding shape, not all poses.
The upper and lower central rim targets now follow 30% and 70% jaw influence,
respectively, blending to the same 50% at the shared corners. This lets the lower
lip descend with the jaw instead of holding both lips at the same jaw influence.

`mouth_finish.py` separates enamel and gingiva by texture classification with
connected-component voting, refines the dental surfaces by one subdivision
level, and bakes 48-ray cavity occlusion into vertex colors. The original gum
and tongue textures remain; enamel uses a separate ivory material. Occlusion is
baked at half jaw opening, so it is an approximation, not dynamic illumination.
It adds no inference model or runtime ray tracing, but increases dental geometry
from 3,888 to 14,862 vertices; lower-detail exports remain future work.
The export uses Blender's current Mix node so actual colors and material factors
survive glTF export. Tests reject all-white occlusion and a lost fabric tint.

Lip correctives now pin inward-facing upper/lower vestibular tissue beyond the
lip region to its ordinary skinning transform. This prevents lip closure from
dragging the attached inner mouth wall through the dental gums. The rim remains
free to articulate; the pinning is not applied to the outside lip surface.

The fitted dental meshes originally intersected at rest (370 triangle pairs in
the evaluated Blender meshes). A 1.5 mm downward adjustment of the lower arch,
also applied to the tongue, removes those intersections without shrinking teeth.
`inspect_dental_fit.py -- --check` checks the evaluated arches at nine jaw settings
and the rounded pose, and records central occlusion rays and the GLB hash in
`output/articulation/dental-inspection.json`. Vertical incisor overlap alone is
not treated as a collision: upper and lower teeth occupy different depths.
This test does not certify lip/teeth clearance, tongue contact, or a natural bite.

`tongue_fit.py` searches a bounded neutral fit against classified lower enamel,
without resizing teeth. The current fit narrows the tongue by 4% and retracts
its tip by 1 mm, with maximum vertex movement of about 1.18 mm. It removes the
96 tongue/enamel triangle crossings in the uncorrected fixture. This is an
offline rest-shape correction, not a runtime tongue-contact solver.

A second bounded fit clears the entire lower arch, including gingiva: an
additional 12% tongue-width reduction and 2.5 mm lift, with maximum additional
movement of 3.57 mm, removes 692 neutral tongue/lower-gum triangle crossings.
No teeth are resized. Trial root-lowering corrections did not resolve the
posterior upper-gum crossings without further distortion, and are not applied.
Instead, `gum_fit.py` corrects the rear upper gingiva: a smooth lift of up to
4.5 mm affects 582 gum vertices while leaving enamel positions, topology and UVs
unchanged. It selects the smallest half-millimetre step clearing body, lower arch
and tongue across 18 sampled jaw/tongue configurations before export. The full
67-pose inspection then checks the exported build's editable source independently.
This is a fixture-specific fit, not validation of anatomical palate shape.

The tongue now has independent 3 mm tip-lift and 2 mm retraction morph limits
in Blender and the browser, with a smooth falloff to a fixed posterior root.
These are manual diagnostic controls, not validated phonemes or palate-contact
targets. They stay jaw-skinned and add no runtime inference or collision solver.

`inspect_face_contacts.py -- --check` evaluates 67 poses: nine jaw settings
each for open, sealed, rounded and closed-smile lips, plus wide, smile, upper-lift
and lower-drop, and nine settings each for tongue lift, retraction and both.
It checks all six pairs of body, upper arch, lower arch and tongue using evaluated
world-space triangles, with crossings classified by material. Enamel crossings
and all other inter-object surface crossings are absent in these samples,
including the posterior upper-gum/tongue-root region. `--check` fails if any
sampled pair crosses; `--check-enamel` remains available as a narrower gate. The report does
not detect self-intersections, enclosure without a surface crossing, or establish
clearance. `node character-lab/check_face_contacts.mjs` checks pose coverage,
material counts and that the report matches the current GLB hash.

Seal suppresses the ordinary opening, stretching and puckering shapes in both
Blender and the browser. Smiling now blends from the ordinary smile to three
jaw-dependent closed-smile correctives as seal increases. Those correctives
deform the already-closed surface with a shared continuous field, rather than
adding the open-mouth smile displacement. The same 200 rim samples at nine jaw
angles measure closed-smile gaps (maximum about 0.071 mm in this build).
The preview includes a Closed smile pose. A puckered seal is not implemented;
these are seeded shape corrections, not muscle or full-surface contact simulation.

**Visual status: experimental playback, not approved for production speech.** The flat bright rear wall is no longer
exposed as a pink panel, and corner relaxation avoids the folded-tissue regression.
The corner skin-weight correction removes the triangular hooks in the reviewed
front-view sealed pose. Differential rim motion reduces lower-lip rolling in the
reviewed full-jaw pucker, with lower incisors now visible, but the lip contour
remains angular and stylized. Passing the full surface-crossing gate does not
establish photorealism or natural speech performance.
The static cavity bake cannot track lighting/contact changes during articulation.
The automated checks establish
bone motion, normalized weights, independent controls and source preservation,
not realistic anatomy. Contact checks now sample 200 positions between rim vertices
at nine jaw angles, including angles not used to construct the corrections. This
tests rim interpolation, NOT independent proof of a sealed lip surface. There
is no muscle simulation, collision solver, anatomically validated tongue performance, or
validated F/V contact. Seeded shapes need sculpting and full-surface contact review.
The original talking demo remains separate from this new rig.

### Experimental articulation playback

#### Local hair and appearance

The hairstyle selector loads four fitted, local CC0 MakeHuman styles: textured
crop, soft swept, side part and swept back, plus a no-hair inspection option.
Use **Portrait** for a three-quarter view, or **Front** and **Side** for fit checks.
The styles are `short01` through `short04` from the
[official system asset pack](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html).
Source geometry, textures, fitting maps and SHA-256 records are retained under
`source/hair/`; the existing asset license applies. No remote rendering service
or runtime network asset fetch is required after setup.

Run `fetch_mouth_assets.py --hair` with Python to fetch only these pack entries
(range requests, ZIP CRC verification), then run `build_hair.py` in Blender.
The build applies the same base-mesh face/body targets as the head and exports
standalone GLBs plus editable Blender files to `output/appearance/`. It does not
modify the articulation GLB or its contact reports. Hair is a static accessory,
not strand physics, head-bone binding or an automatic arbitrary-GLB fitting tool.

Each style adds 1,050–3,678 triangles. Textures are embedded; masked, double-sided
cards avoid transparent-object sorting, with alpha-to-coverage in the browser.
Roughness and reduced hair reflections avoid the first pass's excessive shine;
the soft-swept style also uses its supplied strand normal map. Loaded styles are
cached on demand. Hair hides with the anatomy view; late loads cannot override
a newer selection. Hairline/card detail remains visibly below high-end grooming.

**Studio reflections** uses a locally generated, prefiltered panel environment
for eye/skin/material reflections. It can be switched off for comparison and
adds no per-frame inference. This is not subsurface skin transport, a skin-detail
upgrade, or proof of photorealism. Original head anatomy and lip-contact limitations
still apply. Checks: `node character-lab/check_articulation_appearance.mjs` and
`node character-lab/check_face_preview.cjs --articulation --appearance`.

The preview now defaults to a portrait lighting setup: a weaker key plus cool fill
and warm rim lights, without extra shadow maps. Uncheck **Portrait lighting** to
restore the original diagnostic illumination for comparisons. This changes neither
the exported materials nor geometry, and does not fix anatomical proportions.

**Eyes follow pointer** adds damped, separately pivoted eye rotations, bounded to
0.12 radians (about 6.9 degrees). Leaving the stage returns the gaze target forward;
disabling tracking or exposing dental anatomy restores the exact rest rotations.
Reduced-motion preferences disable tracking initially. Jaw/lip controls are not
modified. This fixture-specific gaze controller does not add gaze-dependent eyelid
following or certify eye/lid clearance. It assumes the preview's unrotated head.
Checks: `node character-lab/check_articulation_gaze.mjs` and
`node character-lab/check_face_preview.cjs --articulation --presentation`.

The separate blink controller uses four exported closure shapes (25/50/75/100%),
not vertical eyelid scaling. `eyelid_shapes.py` finds each aperture contour,
propagates its closure into surrounding tissue, and fits intermediate shapes
around the eye surface. The upper lid contributes more closure than the lower.
Using an outer contour instead was rejected after visible inner-lid overlap;
the retained contour removes that fold in the reviewed full-closure view.
Depth fitting preserves small layer offsets instead of collapsing layers onto
one surface. No per-frame mesh fitting or inference runs in the browser.

**Blink once**, **Eyelid closure**, and **Automatic blinking** allow manual review.
Automatic blinks use an 80 ms close, 40 ms hold and 160 ms reopening, with varying
3.2–5.1 second intervals. These are artistic settings, not measured physiology.
Blink duration uses elapsed wall time so slow rendering cannot stretch it out.
Reduced-motion preferences disable automatic blinking initially. Stop / neutral
resets eyelids and disables automatic blinking as well as resetting the mouth.

`inspect_eyelid_fit.py -- --check` samples 200 rim positions per eye (maximum gap
about 0.119 mm) and tests front-view coverage: all 266 initially visible eye rays
per eye are covered at full closure. It also verifies zero lower-face displacement.
Visible-eye ray counts decrease monotonically across 17 sampled closure levels.
These checks do not establish self-collision safety, continuous surface clearance,
gaze-dependent contact or production-quality eyelid anatomy. They are separate
from the mouth crossing checks. Run `node character-lab/check_articulation_blink.mjs`
and `node character-lab/check_face_preview.cjs --articulation --blink` for controller
and browser regressions. `update_eyelids.py` refreshes the shapes in an existing
articulation build; `build_articulation.py` also includes them on a full rebuild.
Re-exporting changes the GLB hash, so refresh mouth/dental and eyelid reports.

Run `node character-lab/serve.cjs` from the workspace and open
http://127.0.0.1:8873/preview/articulation.html. Use the native audio controls under
the experimental speaking sample. This drives the jaw and lip correctives on the
new rig, not the older procedural demo. Pause/seek previews the matching pose;
Stop, completion or an audio error restores the saved manual controls. Editing
a face control stops playback. Manual expressions remain active; tongue controls
are speech-driven during playback and restored to their saved values afterwards.

The sample is prerecorded Microsoft David audio, not Chatterbox or live conversation.
Visemes use the audio clock; transitions begin up to 55 ms before each cue and
reach their target at its onset, rather than closing lips after the consonant.
The lead-in is limited to half the preceding cue interval, preventing overlapping
transitions even for fast speech. Duplicate cue times use the last cue.
Tongue tip lift and retraction now vary with selected consonant groups, within
the existing 3 mm/2 mm morph limits. The heuristic weights are not anatomical
targets, and do not establish palate contact or correct F/V articulation.
IDs follow the [SAPI viseme groups](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ms717289%28v%3Dvs.85%29);
the motion weights and 55 ms lead-in are experimental tuning, not values supplied
by Microsoft. The head and lip contours remain stylized.

Checks: `node character-lab/check_articulation_speech.mjs --check-contacts` and
`node character-lab/check_face_preview.cjs --articulation --speech` (Chrome required).
The browser check verifies advancing audio, paused seeking, restoration and manual
takeover. To regenerate contact coverage, run the speech test with `--write-poses`,
then Blender with `--python inspect_face_contacts.py -- --speech --check` from
`character-lab`. The report checks 276 unique sampled transition poses and is tied
to cue, sampler and GLB hashes. These samples have no inter-object triangle crossings;
they do not establish continuous clearance, self-collision safety, arbitrary manual
expression combinations or realistic speech.

### Older procedural talking demo

Run `node character-lab/serve.cjs` from the workspace, open http://127.0.0.1:8873/preview/ and press **Play speaking sample**. Native audio controls support pause and seeking; Stop restores the manual mouth pose. Breathing/blinking and manual brow expressions remain independent. Editing any face control stops speech.

This is a pre-generated Windows Microsoft David voice sample, not Chatterbox or live conversation. Playback drives approximate procedural mouth shapes from the audio clock, without video generation. Teeth and tongue remain the prototype geometry; individual consonant articulation and expression performance still need refinement. Original exported GLBs are unchanged.

Regenerate on Windows using `powershell -NoProfile -ExecutionPolicy Bypass -File character-lab/generate_speech_sample.ps1`. The generator uses installed System.Speech voices and writes WAV plus cue JSON into `output/`. Mapping follows [Microsoft's US-English viseme IDs](https://learn.microsoft.com/en-us/dotnet/api/system.speech.synthesis.speechsynthesizer.visemereached). Chatterbox will need matching alignment cues rather than reusing these timings.

The original default-format generation produced cues ending at 18.98 seconds against a
14.607-second WAV. A fresh diagnostic reproduced this discrepancy. Explicit 16 kHz,
16-bit mono output produces the same spoken text with final silence at 13.775 seconds
inside a 14.61-second file; measured audio above 1% amplitude ends around 13.733 seconds.
This fixes the observed format-related timeline mismatch, not phoneme-level alignment
accuracy. The previous pair is retained in `output/speech-audit/legacy-speech-sample.*`.
Generation validates cue ordering, range and final silence before publishing staged files.
Cue JSON now records the audio SHA-256, sample rate and duration. Preview loaders verify
these against actual WAV bytes and reject mismatched pairs rather than stretching timings.
Hash validation also detects a mixed pair if publication is interrupted between files.
After regeneration, run `node character-lab/build_speech_energy.mjs` and refresh the speech
contact report with `node character-lab/check_articulation_speech.mjs --write-poses`, then
Blender `inspect_face_contacts.py -- --speech --check`. The refreshed contact report applies
to the articulation fixture, not to every combined-face expression/gesture combination.

Checks: `node character-lab/check_speech.mjs` and `node character-lab/check_face_preview.cjs --speech` (Chrome required).

## Asset sources

MakeHuman core assets are CC0. The full asset license is retained in `source/LICENSE.ASSETS.md`.

- Base mesh: https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj
- Macro targets: `caucasian-male-young.target` and `universal-male-young-averagemuscle-averageweight.target` in that repository's `makehuman/data/targets/macrodetails/`.
- Eyes: official low-poly eye mesh, fitting file and `brown_eye.png` from `makehuman/data/eyes/`.
- Skin: `skins/young_caucasian_male/young_lightskinned_male_diffuse.png` from the official CC0 system pack.
- Eyebrows: `eyebrows/eyebrow001/` from that pack.
- Pack and license information: https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
- Pack source: https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
- Three.js 0.180.0: MIT, retained in `preview/vendor/LICENSE`.
- Blender 4.5.9 LTS: https://download.blender.org/release/Blender4.5/ . Blender's own distribution includes its software license.

Selected pack files were extracted with ZIP CRC verification; the large full asset pack is not required. Source asset checksums are in `source/SHA256SUMS`.

This is an original android treatment, not a Detroit: Become Human character or extracted game asset.

### Full-body and hand diagnostic

Open `http://127.0.0.1:8873/preview/body-lab.html` with the existing local server.
This separate clay mannequin restores the complete source body instead of the bust crop.
`build_body_lab.py` fits 49 bones to source joint landmarks, including 30 finger bones,
merges coincident surface vertices and generates normalized four-influence automatic skin weights.
Distal finger vertices are additionally isolated to their nearest finger chain before weight
limiting; palm/webbing blends are retained. Run `inspect_body_weights.py` in Blender after
rebuilding to refresh the asset-hash-bound `finger-weights.json` validation report.
This removes neighboring-finger influence in the checked distal regions, not all hand
deformation problems. Dedicated left/right hand camera buttons make inspection easier.
It exports editable `output/body-lab/body-lab.blend`, GLB and a hash-bound report.
Existing facial, hair and contact-validation assets are not modified.

The optional **Fitted training outfit** adds separate top/shorts meshes on the same skeleton.
`body_outfit.py` creates 3–8 mm clearance shells with copied skin weights and planar neckline,
waist, sleeve and leg cuts. Covered body materials are hidden only while the outfit is on;
turning it off restores the diagnostic body. Top and shorts can also be enabled independently;
each piece hides only its own covered-body region. The master checkbox shows a mixed state
when only one piece is enabled. The cuts are limited to torso/limb regions so
they do not subdivide the fingers. A build guard rejects garment regions influenced by hands.
The shells have 1 mm inward thickness with closed boundary rims. Sleeves end before the
elbow, with tapered clearance at the cuffs to avoid the wave pose's exposed-skin clipping.
`inspect_outfit_fit.py` samples nine frames per clip (45 total), plus 180 quaternion-blend
poses covering all 20 ordered pairs of clips at three phases and three blend weights.
It checks each garment independently against skin not covered by that garment, so removing
the other piece does not silently invalidate the coverage assumption. It also checks closed
shell boundaries. Its report is tied to the exported GLB hash; rerun it after rebuilding.
This does not check skin hidden by the garment itself, self-collision, continuous motion,
runtime hand overrides, interrupted multi-clip blends or exact exported/browser skinning.
This is a close-fitting shell, not tailored fabric, UV-textured clothing, folds,
cloth simulation or collision certification. It is deliberately off by default.
Future loose garments need authored topology, fit/corrective shapes and contact handling;
the runtime attachment should remain independent from speech and hand controls.
Run `node character-lab/check_body_outfit.mjs` for toggle/restoration tests. The browser
body check also captures all five diagnostic clips with the outfit enabled.

Five procedural diagnostic clips cover idle, listening, explanatory arm motion, a wave,
and hand opening/curling. The viewer crossfades clips and offers pause, orbit, zoom and
skeleton inspection; reduced-motion users start paused. These are not captured human
performances or approved anatomical hand poses. Explain now uses offset left/right arm
phases instead of exactly mirrored movement.

The optional prerecorded speech player weights Idle/Explain from viseme-derived speaking
intervals, sampling clip time directly from the audio clock. Pause freezes the sampled pose;
seeking reproduces it; stop/end/error restores the selected manual motion. This is speech
activity timing, not semantic gesture generation, live Chatterbox or integrated facial speech.
`preview/body-motion.js` normalizes explicit clip weights and preserves the current blend
when another transition interrupts it, avoiding stacked automatic fades.

Independent left/right hand presets offer animation, open, relaxed, point and limited curl.
These override fingers only and restore the underlying animation when disabled. They are
not contact-correct grasps: thumb opposition, palm deformation and finger collision remain
unvalidated. The overlay restores its base pose each frame to prevent accumulating rotation.
Presets compose local flexion with each imported bone's rest quaternion; they must not
replace that orientation with a raw axis-angle quaternion. The hand regression test uses
non-identity rest rotations to catch that failure (identity-only fixtures previously missed it).
Preset flexion now uses separate proximal/middle/distal factors and angular caps instead
of bending every segment equally. The thumb adds a limited inward rotation about an axis
derived from its rest landmarks, calibrated separately on both hands. This is an artistic
control, not an anatomical thumb joint model or contact solver. Running preset changes
blend; paused inspection applies the selected preset immediately. Procedural source clips
remain unchanged by these runtime preset controls.

Run `node character-lab/check_body_lab.mjs` for structural validation and
`node character-lab/check_face_preview.cjs --body` for browser checks and screenshots.
`node character-lab/check_body_motion.mjs` checks interrupted transitions and deterministic
audio sampling; `node character-lab/check_body_hands.mjs` checks independent hand controls,
pause stability and restoration.
These checks do not certify deformation quality, balance, contact, collision or realism.

The production path is a reviewed full-body rig with shoulder/forearm twist support,
joint corrective shapes and hand poses; then licensed/local motion clips retargeted to
that rig, blended by listening/speaking/emotion state. Feet and reaching hands need IK
and explicit contact handling. Facial expression layers must preserve speech articulation.
Integrate the reviewed face, eyes, hair and clothing only after body deformation is sound.
The current body lab has none of those production guarantees yet.

#### Experimental combined character

Open `http://127.0.0.1:8873/preview/body-lab.html?combined=1` for the separate combined asset.
`build_combined_lab.py` reads the retained body and articulation Blender sources, removes
the old body head and lower face bust, fits the face boundary to the body's neck contour,
and mounts eyes and short01 hair to the body neck. `combined_weld.py` transfers the jaw
and face anchor into the body skeleton (51 bones), rebinds articulated facial meshes,
joins face/body skin, splits the two boundary loops to matching samples and welds them.
All 156 seam edges are manifold with shared neck weights; facial corrective shapes remain.
Outputs live only in `output/combined-lab/`; source assets remain intact.
The facial Head bone is renamed FaceAnchor to avoid collisions with body animation tracks.
The old bust's black fabric collar is removed from the retained face polygons.

Both facial articulation and arm activity read the same prerecorded audio clock. Use Head
close-up to inspect speech; clothes and hand overrides remain independent. Hair is static,
locally fitted card geometry, not strand simulation. This remains the Aster fixture, not HY3D.

Run Blender with `inspect_combined_neck.py`, then `node character-lab/check_combined_lab.mjs`.
The current 25 sampled clip poses have finite geometry and noncollapsed neck polygons.
The topology check requires two incident faces per seam edge and identical neck-only weights.
The 16,714 retained face vertices above the fitting region preserve their source shape
coordinates within 1 micrometer after coordinate conversion. Neck fitting transfers boundary displacement along
angular rays and tapers it over 25 mm, rather than pulling every nearby row toward one
cross-section. This preserves the existing neck contour and removes the obvious steps
seen in the earlier front preview without modifying facial vertices above the fitting band.
`combined_skin.py` restores body UVs by projection onto the
source mesh, uses the face skin atlas for all body skin materials, and blends neck normals
against the uncut facial reference over a 25 mm band. Covered-body material names remain
intact for independent outfit toggles. The maximum source projection distance is about
2.23 mm. Export checks verify shared texture sources, finite UVs, unit normals and white
body vertex colors so facial cavity shading does not darken the body.
The boundary is now welded in the Blender mesh; exported UV/material splits share positions
and skinning. Local shading and silhouette quality still need review across views and motion.
The topology and sampled deformation checks are not collision or anatomical approval.
Original mouth/body contact reports do not automatically certify this new assembly.
`node character-lab/check_face_preview.cjs --combined` captures five clips and verifies
attached speech, pause and neutral restoration in the browser, with front and both side
speaking captures for visual review.

`preview/body-gestures.js` schedules alternating arm beats, presenting movements and
phrase-ending nods from speech activity windows. `build_speech_energy.mjs` analyzes the local
16-bit PCM speech WAV in 20 ms RMS frames, smooths the energy envelope and extracts local
loudness peaks. The planner selects stronger peaks with at least 1.5 seconds between arm
accents across the entire utterance, alternates sides, and scales accent amplitude with energy.
Spacing does not reset at short pauses: conflicting candidates compete by loudness even
across window boundaries. Equal-strength candidates prefer the earlier peak. The interval
fallback uses the same spacing limit, and phrase-ending nods have their own 1.5-second
minimum spacing. Speech windows must be chronological and non-overlapping. These limits
reduce crowded gestures; they do not provide semantic gesture selection or contact-aware motion.
Overlapping arm-lift and hand-opening envelopes use a bounded smooth union rather than
switching to the largest envelope. This removes velocity kinks at envelope crossovers;
overlaps can be slightly more open/lifted than either individual gesture. Additive body
accents use quintic easing so their starts, peaks and ends have zero envelope velocity
and acceleration. Tests cover the exact hand-opening crossover, boundary acceleration,
bounded output, pause and seeking. These are timing checks, not anatomical/contact validation.
These are small rest-relative overlays on the existing clips, not captured motions, semantic
understanding, pitch tracking or emotion detection. Loudness is only one component of prosody.
The browser verifies the energy report's SHA-256 against the actual audio before using it.
Missing, invalid or stale reports fall back to interval-based gestures with a visible timing
source label, without disabling speech. Current analysis finds 25 candidate loudness peaks
in the 14.61-second recording; the planner deliberately uses fewer to avoid constant gesturing.
Regenerate with `node character-lab/build_speech_energy.mjs` whenever the speech WAV changes;
the viseme cue file must also match that audio. Run `node character-lab/check_speech_energy.mjs`
for synthetic peak alignment, stereo phase, silence, spacing and audio-hash checks.
This offline whole-clip analysis is not a streaming Chatterbox integration.
Preparation and recovery envelopes use the same audio clock as the mouth: pause freezes,
seek reproduces the pose, and manual motion restores the unmodified clip. The speech
gesture selector offers full, subtle or quiet-arm detail. Run
`node character-lab/check_body_gestures.mjs` for variation, continuity, bounds and restoration.
New overlays have not been certified by the original clothing/contact sampling reports.

`preview/speech-arms.js` replaces the sustained two-arm Explain pose during speech with
independent arm envelopes: each arm blends from Idle into a slower Explain sample only
around its assigned gesture, then returns to Idle. Quintic preparation/recovery envelopes
avoid abrupt starts and stops. Beat, presenting and offering gestures use different recovery
times; presentation/offer motions add bounded forearm roll toward a palm-up direction
derived from hand landmarks, rather than bending the wrist to fake palm orientation.
Speech fingers now share the manual relaxed-hand curl values and landmark-calibrated
thumb opposition, rather than using a separate curl-only thumb pose. Opposition eases
out as the presenting/offer hand opens, then returns with the gesture envelope. Missing
thumb landmarks disable opposition without breaking partial-rig diagnostics. Tests compare
both hands against the manual relaxed preset and check thumb seek/recovery stability.
The combined browser check saves `browser-gesture-{beat,present,offer}-hand.png` close-ups
for visual review; these do not certify finger collision or realistic skin deformation.
Finger joints use rest-relative, graduated relaxed curls and soften toward an open shape
for offering; explicit hand presets still override them. Manual clips are unchanged.
`node character-lab/check_speech_arms.mjs` checks independent sides, envelope bounds,
finger relaxation, pause stability, seeking and restoration. Combined browser checks capture
each gesture at its peak. These remain procedural studies, not performance capture or
contact-correct hands; numerical checks do not establish human-quality motion.

#### Hand deformation audit

Run Blender with `--background --factory-startup --python-exit-code 1 --python
character-lab/inspect_hand_deformation.py`, then `node character-lab/check_hand_deformation.mjs`.
The read-only audit evaluates open, relaxed, point and curl poses on both source hands,
writing `output/combined-lab/hand-deformation.json` with source hash, edge-length ratios,
affected vertex indices and endpoint weights. It does not rewrite the avatar.

The initial audit found a 2.014x edge stretch in relaxed hands and a 4.679x maximum in
point/curl poses. The worst relaxed left-hand edge connects vertex 22641, weighted entirely
to Finger3_1_l, to vertex 22837, weighted entirely to Finger4_1_l. This exposes an abrupt
cross-finger weight boundary; smoothing motion alone cannot repair it. Weight refinement
must preserve distal finger isolation while blending shared web/palm regions. Counts and
ratios are diagnostic flags, not anatomical acceptance thresholds. The audit covers Blender
source deformation, not exported browser skinning, collision or dynamic speech motion.

The combined builder now applies one conservative 20% neighbor-weight blend around
proximal cross-finger boundaries, restricted to vertices weighted exclusively to the hand
and first finger segments. Vertices with any distal-segment influence are unchanged.
The initial repair changes 358 vertices without changing topology or the original body asset.
Against the archived `hand-deformation-baseline.json`, maximum relaxed stretch falls
from 2.014x to 1.841x and point/curl maximum stretch from 4.679x to 4.136x. Severe
compression counts do not increase, though the minimum relaxed ratio worsens slightly
from .535 to .518. This is a partial repair, not resolved anatomy. A stronger four-pass
blend was rejected because it increased pinching. The audit checker guards peak stretch,
severe distortion counts and distal-weight preservation. `--trial-repair` on the inspector
is an in-memory experiment applying an additional pass; it never publishes an asset.

A second, within-finger joint pass blends multi-bone vertices 50% toward same-finger
neighbors. It changes 1,764 vertices while preserving single-bone vertices and finger
ownership; unlike the web pass, it deliberately refines weights around distal joints.
Compared with `hand-deformation-web-baseline.json`, the worst curl edge retains .208
of its rest length instead of .183, and the worst point edge .236 instead of .221.
Edges stretched above 1.5x fall from 23 to 19 per curled hand, and 22 to 18 per pointing
hand. Peak stretching remains 4.136x: significant defects remain. Relaxed minimum ratio
changes by less than .00004; the compression regression permits .0001 ratio tolerance.
An 80% blend was rejected because severe curl compression counts increased. The audit
supports `--trial-joints` for an additional in-memory joint-weight experiment. These tests
do not establish joint volume preservation or human-quality deformation.

The additional `--trial-palm` experiment transfers some shared proximal-web weight to
the hand bone in memory only. It was rejected: although peak curl stretch fell to 2.779x,
severe compression increased and the relaxed hand acquired two compressed edges per side.
The published avatar does not include this experiment. Do not select repairs using peak
stretch alone. The remaining worst stretched edge is still a cross-finger web boundary;
the current evidence does not justify moving bone pivots.

Hand-detail cameras now frame all finger-joint landmarks with a 35 mm surface/tip margin,
using the narrower horizontal/vertical field of view and a palm-normal viewing direction.
This replaces the wrist-only close-up that cropped fingertips. It frames the current pose
when clicked, not continuously during animation. `node character-lab/check_hand_camera.mjs`
checks both sides, rotated poses and portrait/landscape framing. Landmark-based framing
is not an exact bound on every deformed skin vertex.

#### Scene action controller

Use the Scene actions panel to queue Look toward, Reach, or Look then reach. The blue
marker represents a listener; orange markers are left/right demonstration targets.
Show target markers to inspect reach error. The controller uses bounded chest/neck turns
and a two-bone wrist solver with conservative relative-rotation caps. It never translates
the avatar or pretends to walk. It does not yet provide eye fixation, anatomical constraints,
collision avoidance, object grasping or physical balance. A completed reach can report
`out-of-reach` or `rotation-limited`; completion means the action finished, not that contact succeeded.

Look and reach together adds a coordinated `look_reach` command. Head/torso orientation
starts 250 ms ahead of the arm and remains active through the reach. The wrist target is
solved after torso rotation, using the updated shoulder transform. Both layers share the
hold/recovery phase and preserve their current blend weights when interrupted. This is
a procedural coordination primitive, not learned human motion or a general parallel planner.
Use `{type:'look_reach', target:'object', side:'l', duration:2}` in the same action queue.
Tests cover both sides, head anticipation, holding orientation while reaching, pause,
zero-time interruption continuity and complete return to the base pose. Browser captures
include `browser-action-look-reach.png` for review on the actual character.

Scene targets now have editable world-space X/Y/Z coordinates and a custom marker.
Update target validates all three fields before committing; blank/nonfinite/out-of-range
coordinates leave the previous target intact. Reset restores the selected demonstration
position. Markers follow registry updates, including API edits via `setTarget`.
`getTarget(name)` returns a copy, not a mutable reference to controller state.

An active action follows target edits with exponential smoothing and a maximum tracked
target speed of .8 m/s. Pausing freezes the tracked target as well as the pose. Cancelling
freezes its target while the action returns, so later edits cannot redirect recovery.
Reach feedback measures wrist error against the requested position, not just the lagging
smoothed target; `target-moving` reports unresolved tracking lag. This limits target-point
motion, not joint angular velocity, and is not a collision-aware tracking controller.
Queued actions acquire the latest target when they start. New target edits do not extend
the hold duration automatically. Tests cover paused edits, tracking speed, lag feedback,
copy isolation, invalid updates and cancellation during target movement.
Editing a target during recovery invalidates the previous success result and reports
`target-changed-during-recovery`, rather than claiming the new goal was reached.

The local API is `bodyLab.actions.setTarget('object', [x, y, z])` in scene-world meters,
then `bodyLab.actions.enqueue([{type:'look_at', target:'object', duration:1},
{type:'reach', target:'object', side:'l', duration:2}])`. IDs are returned for accepted
commands. `bodyLab.actions.state` exposes the active action, queued count and last result;
`interrupt()` clears pending actions and blends the active action back to base animation.
Validation is atomic with a maximum of 16 active/queued commands and 32 target IDs.

Actions use their own pause-aware clock, not seekable speech cues. Audio seeking cancels
them rather than replaying stale targets. Paused speech freezes actions until resumed.
Manual motion changes and conversation interruptions cancel actions. Target overlays run
after the base speech/body pose, with restoration before the next sample to avoid drift.
Test with `node character-lab/check_body_actions.mjs`; combined browser checks cover actual
rig movement, paused stability, target markers and cancellation.

See [MOTION_ROADMAP.md](MOTION_ROADMAP.md) for the full implementation scope: licensed human
motion acquisition/retargeting, locomotion and contact, learned conversational motion,
live LLM/Chatterbox turn integration and measured runtime scaling. Those stages are not
claimed implemented or trained by the current action prototype.

#### Conversation behavior

The combined preview includes opt-in Idle, Listen, Think and Interrupt controls. Listening
selects the Listening clip and curious expression; thinking uses Idle and thoughtful;
audio playback owns the speaking state and warm expression. These reuse existing clips
and expression studies, not a new learned motion model. Pause holds speaking rather than
pretending the turn ended. Audio completion returns to listening; interruption stops audio,
rewinds it and restores mouth closure. Manual clip selection or restart disables direction.
No microphone, speech recognition, LLM request or live Chatterbox stream is connected.

The local integration seam is `window.bodyLab.conversation`: use `set('listening')`,
`set('thinking')`, `set('idle')` or `interrupt()` for application turn events. Enable with
`enable(true)` or disable with `enable(false)`. The audio element's actual playback events
drive speaking; `set('speaking')` deliberately rejects synthetic speech without audio.
The page checkbox also restores manual body selection on disable. Do not treat this API
as an audio-streaming implementation. A production adapter still needs audio/cue delivery,
request cancellation, microphone permission handling and latency measurement.

`node character-lab/check_conversation_director.mjs` checks state ownership, interruption,
disabled isolation and pause/resume behavior. The combined browser test exercises real
audio playback, interruption with a closed mouth and automatic end-of-turn listening.

#### Facial presence

The combined preview exposes neutral, warm-smile, brighter-smile, curious, thoughtful and
focused expression studies. `combined_expressions.py` adds localized BrowRaise,
BrowInnerUp and BrowLower shapes to both skin and eyebrow geometry; their full-strength
displacements are bounded by 3.5 mm, 2.5 mm and 1.2 mm respectively. Lower-region support
is narrower to limit spill toward the eyelids. Original speech shapes remain unchanged.
Smile strength is reduced during speech. Jaw and
lip-seal timing remain controlled by visemes. `face-presence.js` adds the existing fitted
blink progression and small rest-relative eye rotations; both are sampled from the audio
clock during speech and a pause-aware clock otherwise. Reduced-motion users start with
automatic blinks/gaze disabled, and the checkbox resets both when disabled. These are
localized procedural studies rather than an anatomically sculpted emotion rig: cheek,
eyelid and forehead detail still need dedicated controls and interaction validation.
Smile/blink/brow combinations are not collision-certified. Export checks require brow
shapes on skin and eyebrows, bounded finite displacement and no mouth/body influence
above the existing 1 micrometer coordinate tolerance.
Run `node character-lab/check_face_presence.mjs`; browser checks include expression captures
and paused blink stability. This is behavioral variety, not a new photorealistic head asset.

Expression changes during playback now blend over 650 ms from the currently sampled
pose, including interrupted changes. The expression timeline uses the audio clock during
speech and the pause-aware idle clock otherwise. Seeking within a speech session replays
the expression history; selecting a new expression after seeking replaces future selections.
Starting a new speech session or returning to manual motion retains the selected preset
as the new baseline. Paused inspection and reduced-motion mode apply explicit selections
immediately. Brows and smile share this transition, while viseme jaw and seal controls stay
independent. Unit tests cover interruption, seek/replay and invalid selections; browser
checks cover live blending and frozen paused expressions.

#### Separate inset diagnostic

Enable **Synchronized face inset** in the body lab, then play the existing speech recording.
The articulation asset loads on demand and renders in a separate inset using the same WebGL
renderer. It reuses the existing facial sampler; both face and arms read the same audio
`currentTime`. Pausing freezes both, seeking resamples both, and stopping restores a closed
neutral mouth and the selected manual body motion. The face asset is cached for toggling.
The inset does not add hair, head tracking, automatic blinks or a second audio player.

This is a synchronization diagnostic, not fused geometry. The refined face bust and body
have different topology, skeletal structure and coordinate origins. A production join
still needs a neck seam, compatible deformation weights, accessory attachment and renewed
contact/visual validation. Neither existing GLB was modified for the inset.
`node character-lab/check_face_timing.mjs` tests facial sampling and restoration; the browser
body check additionally verifies real audio pause/resume, matching facial samples, backward
seeking and neutral restoration. These tests do not certify live-stream latency or realism.

The combined preview defers facial skin-matrix updates to the renderer, after body,
hands, facial expression and gaze have been applied. This removes the extra full-model
matrix traversal from the facial sampler. Standalone articulation defaults to immediate
updates for geometry/contact inspection, updating each unique skeleton once rather than
once per mesh. Rig bindings are cached at creation; recreate the controller if meshes or
skeleton bindings are replaced. `node character-lab/check_articulation_runtime.mjs` checks
120 frames of immediate/deferred pose equivalence and update counts. These are CPU-work
regressions, not a measured FPS improvement or a real-time performance certification.

Training belongs above this rig: a small policy can select or generate joint-motion
sequences from speech timing, text meaning, conversational state and style. Audio alone
does not uniquely specify a gesture. Begin with reviewed clips and a shared audio timeline;
collect licensed paired speech/motion data before considering a learned motion generator.
Do not train a video renderer to compensate for broken topology or skin weights.
Relevant primary references: [Three.js animation layering and blending](https://threejs.org/manual/pages/animation-system.html),
[Blender IK](https://docs.blender.org/manual/en/5.0/animation/constraints/tracking/ik_solver.html),
and [Audio2Gestures](https://arxiv.org/abs/2108.06720).

## Local motion imports

The body preview accepts local GLB motion files under **Local motion GLB**. Importing
does not change the current motion: select an imported clip from **Motion**, then use
Play/Pause or Restart. Imported clips play once and hold their final pose; unreviewed
loop seams are not repeated automatically. Reload removes the in-memory imports.

This is a strict compatible-rig importer, not automatic retargeting or video training.
Export against the avatar's original rest skeleton and world transforms, with matching
bone names and hierarchy. Use rotation-only, normalized quaternion LINEAR tracks,
strictly increasing keys starting at zero, and durations up to 120 seconds. Translation,
scale, morph, Jaw and FaceAnchor tracks are rejected, including constant translation
tracks emitted by some exporters. Bake/retarget and remove unsupported tracks offline.
The importer reads only embedded animation data; it does not load source meshes,
textures or external resources. Files are limited to 20 MiB, 16 clips per file and four
imports per page session. Validation failure leaves playback unchanged.

`window.bodyLab.imports` records filenames, SHA-256 hashes and clip names. Source is
marked user-supplied and rights unverified; this is not a license or performer-consent
check. Supply motion you have permission to use. No human mocap library is bundled yet.
Foot contact, collisions, anatomical limits and automatic speech matching are not
validated. Existing speech and action overlays retain their current behavior.

Validation: `node character-lab/check_motion_import.mjs`.

## Experimental BVH retargeting

### Captured conversation study

In the combined preview, click **Load captured conversation study**, select the new
`18_08` entry under **Motion**, then press **Play**. Loading does not interrupt or replace
the current motion/audio. The 118,480-byte local asset contains 17.375 seconds of captured
upper-body explaining gestures; it is not paired with the demo speech. The source is CMU recording 18_08, described
in the [converted dataset index](https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/cmu-mocap-index-text.txt).

This conversion uses `source/motion/cmu-conversation.json`. Crucially, source frame zero
is the BVH conversion's added calibration T-pose, not an acting frame, as documented in
the [conversion notes](https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/READMEFIRST.txt).
`sourceRestFrame: 0` supplies the source reference rotations; `firstMotionFrame: 1`
excludes that pose from playback and rebases time to zero. Optional `lastMotionFrame`
is inclusive. Invalid or single-frame playback ranges are rejected. Defaults retain
zero-rotation rest and the full recording for sources without a calibration frame.

`output/motion/conversation-calibrated.glb.json` records the original frame indices,
hashes and filter diagnostics. Maximum raw output-sample rotation steps are below
18 degrees, rather than the previous roughly 82-degree calibration transition.
The right upper arm still needs about 31 degrees of filtering correction at its worst;
the report retains that warning. These metrics are not anatomical or contact approval.
Legs/pelvis stay fixed, and wrist twist, body intersections and speech synchronization
remain unresolved. No finger animation or facial tracks are imported.

Run `node character-lab/check_conversation_motion.mjs` for source integrity,
deterministic output, calibration exclusion, speed bounds and stationary-feet checks.

For a less repetitive speech-motion comparison, enable **Use captured gestures during
speech** after loading the study, then play the demo audio. This option is changeable
while audio is paused; it does not enable itself or replace manual clip selection.
The recording follows absolute audio time, including deterministic seeking, rather than
using the manual playback offset. It replaces procedural arm beats/nods rather than
stacking them over captured motion. Untracked joints retain the full Idle animation,
preventing the lower body from fading toward the static rest pose.

Captured motion fades in/out over 650 ms, continues across short within-turn gaps,
and settles during gaps longer than 1.1 seconds. It also returns to Idle when the
recording finishes instead of looping a mismatched seam. Gesture strength controls the
blend amount. This is clock-aligned playback, **not gestures matched to words or intent**.
Use `node character-lab/check_captured_speech.mjs` to validate the layering and timing.

Facial transitions now have separate channel timing: brow raise takes 320 ms, inner-brow
concern 500 ms after a 40 ms delay, brow lowering 420 ms after a 20 ms delay, and smile
650 ms. Interrupted expressions still start from the current expression; jaw/viseme
ownership is unchanged. This reduces synchronized mask-like changes without adding
random facial noise. Locked pelvis/leg contact, wrist twist and the limited expression
rig remain larger realism constraints; these changes do not make the character lifelike.

### Pirouette regression study

The CPU-only converter now accepts BVH recordings plus an explicit source-to-target
bone mapping. It produces a small, mesh-free GLB accepted by the local motion importer.
The included sample is the Three.js r180 CMU pirouette example, used only as a motion
stress test, not as speaking behavior. Source URL and hash are in
`source/motion/provenance.json`; no dataset or GPU account is needed to run this test.

To inspect it, open the combined preview and choose
`output/motion/pirouette-aligned-study.glb` under **Local motion GLB**, then select its imported
entry under **Motion**. Play/Pause and Restart work as with other imported clips.
It is intentionally not part of automatic conversation behavior.

To convert another recording, from the workspace root:

```powershell
node character-lab/retarget_bvh.mjs recording.bvh mapping.json character-lab/output/motion/new-study.glb
node character-lab/check_bvh_retarget.mjs
```

Start a mapping from `source/motion/cmu-upper-body-aligned.json`, replacing source names for
your skeleton. This preset expects Y-up source coordinates matching target world axes;
`sourceToTarget` is a normalized quaternion for other coordinate conventions.
`referenceJoint` removes pelvis orientation from the upper-body transfer. BVH Euler
channel order is preserved. Target rest transforms and hierarchy are copied unchanged;
world rotation deltas are converted to target local quaternions with parent compensation.
Optional `directionPairs` align each target segment's rest direction with its source
segment before transferring motion. Each pair must be a direct parent/child in both
mapped skeletons. The example aligns upper arms and forearms, compensating for roughly
45-degree and 47-degree rest-direction differences without changing the avatar asset.
This is a minimal-swing alignment, not a twist calibration or an anatomical solver.
Source translations, legs, fingers and facial channels are deliberately excluded.
This does not reproduce the complete original movement or solve body balance.

The sample reduces 592 source frames to 149 keys over 4.925 seconds in a 45,176-byte GLB.
Its configurable quaternion filter limits local angular speed to 240 degrees/second,
with a 0.1-second smoothing time constant. This limits jumps but introduces lag and
does not enforce anatomical limits. Reports retain maximum correction and rate-limited
frame counts. Raw retargeted step sizes, peak sampled angular speeds and corresponding
source frame indices are also reported, so filtering cannot conceal bad input motion.
The right arm requires severe correction (about 145 degrees at worst):
**this sample is not approved for conversational playback or realism**. Do not mistake
smoothness for accurate pose transfer. Twist calibration, source cleanup, joint limits
and contact-aware retargeting remain necessary for a usable motion library.

Filtering now runs after the complete unfiltered local pose is computed. Previously,
children counter-rotated against already-filtered parents, adding artificial joint
movement. The regression test keeps a rigid child's local rotation unchanged while
its parent is filtered. On this sample, right-forearm maximum filtering correction
drops from about 123 to 32 degrees, and static collar tracks remain static. This is a
filtering diagnostic, not a measurement of anatomical accuracy; large source upper-arm
and wrist rotations remain. `pirouette-study.glb` retains the old baseline, and
`pirouette-independent-filter.glb` isolates the filter fix without direction alignment.

The converter refuses to overwrite existing outputs or source assets. The adjacent
`.glb.json` report records source, target, mapping and output hashes, frame counts,
processing time and correction diagnostics. Original and filtered development outputs
are retained for comparison. No model training, Kaggle job or Hugging Face deployment
has been started.

### Offline video extraction on Kaggle

The combined preview now includes **Your captured motions**, containing the seven
BVHs supplied in `../more` as `output/motion/more-motion*.glb`. Choose a capture and
click **Play selected capture**; `motion3` is the default stationary-gesture candidate.
Clips load on demand, are reused on subsequent plays, and stop active speech/actions
when explicitly selected. Pause and Restart remain available. These are upper-body
rotation transfers: source leg motion, pelvis travel, fingers and paired speech are
not applied. The existing captured-speech checkbox still uses the separate CMU study.
The import session allows 24 files, enough for all seven in three comparison modes
plus the original studies. **Retarget comparison** defaults to corrected wrist
alignment. The original upper-body files are preserved; `*-calibrated.glb` adds
inherited forearm rest alignment at the hands, and `*-whole.glb` also transfers
pelvis and leg rotations in place. The new neutral-pose regression reproduces the
old hand counter-rotation and verifies that corrected hands retain their local rest
pose. This removes a coordinate-transfer defect, not every possible wrist error.
Whole-body mode has no root translation, foot locking or balance/contact solver;
travelling or crouching captures can slide or penetrate the floor. These modes are
diagnostics, not quality-approved locomotion. Finger reconstruction, learned face
deformation and audio-conditioned expressions remain separate unimplemented work.

`kaggle_extract_motion.py` prepares an isolated Python 3.10 GVHMR inference environment,
finds attached neutral body models, downloads public checkpoints and the bundled demo,
normalizes a short video to 30 fps, and exports review
videos plus portable BVH/NPZ/skeleton JSON. See [KAGGLE_MOTION.md](KAGGLE_MOTION.md) for
the upload cell, required assets, download path and local retarget command.
`source/motion/gvhmr-upper-body.json` is an experimental, unsmoothed body mapping.
`preview/motion-review.html` synchronizes the exported skeleton to the normalized video
without applying avatar retargeting. This separates extraction defects from rig defects.
Exporter quaternion roundtrip, avatar import and data validation have synthetic tests;
Kaggle installation/inference and real footage quality remain unverified. This does not
add learned speech gestures, full-body contacts, finger capture or facial capture.

