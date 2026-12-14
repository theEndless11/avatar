# Full-body capability implementation plan

## Current implementation

- Local owned avatar, procedural motion clips, audio-clock facial articulation and gestures.
- Conversation states: idle, listening, thinking, speaking; real audio interruption.
- Scene target registry and bounded action queue in `preview/body-actions.js`.
- Editable world-space targets with pause-safe, speed-limited tracking and lag feedback.
- `look_at`: approximate chest/neck orientation, not eye fixation.
- `reach`: two-bone wrist targeting, bounded relative rotations and result/error feedback.
- `look_reach`: head/torso anticipation with overlapping reach and shared recovery.
- Smooth preparation/recovery, cancellation, pause, and rejection of unsupported actions.
- No model translation: action overlays do not move the feet or create fake walking.
- Captured-motion comparison now preserves the original transfer and offers corrected
  hand rest alignment plus an optional in-place pelvis/leg rotation transfer.
- Neutral-source testing reproduced artificial wrist offsets of approximately 62.5
  degrees left and 61.1 degrees right; inherited forearm alignment removes those offsets.
  This is a retargeting-coordinate fix, not learned hand motion or anatomical approval.
- Root travel, ground contact/foot locking, balance, dedicated hand capture and a
  learned facial deformation system remain unfinished. Do not use in-place leg
  playback as evidence that contact-correct locomotion is implemented.

This is an action-controller foundation, not a complete whole-body controller. The arm
solver limits rotation relative to the current animation; it does not enforce anatomical
joint limits, collisions, grasp contact or dynamic balance. Root/world scaling and extreme
poses need additional validation. The coordinated look/reach primitive overlaps two goals;
arbitrary simultaneous goals and cross-action priority scheduling are not yet supported.

## 1. Whole-body control and scene feedback — in progress

Implement a priority/mask system for gaze, upper body, locomotion and object interaction.
Expose structured intents, not arbitrary bone rotations from an LLM. Maintain target IDs,
transforms, affordances, occupied hands, action progress, reach errors and interruption IDs.
Reject unsupported or impossible requests with explicit results. Add eye fixation and
gaze/head/torso coordination; then turn-in-place with stepping rather than rotating planted feet.

Acceptance: repeated actions without drift, pause/resume, interrupted transitions, unreachable
targets, moving targets, feet/contact invariance where appropriate, and visual review from
multiple views. Test interactions with speech and manual controls, not just isolated solvers.

## 2. Human motion library — retargeting prototype, no reviewed library

A local compatible-rig GLB importer is now available in the preview. It validates
rest transforms, hierarchy, rotation tracks and embedded data before registration.
Imported clips play once and hold; source hashes are recorded in memory. This is
infrastructure only; no reviewed conversational motion library is included.

An explicit-map, CPU BVH-to-GLB upper-body converter and a captured-motion stress test
are now available. It removes source root motion, preserves target rest transforms,
bakes quaternion tracks and reports smoothing corrections. The CMU pirouette example
requires severe right-arm correction and is not approved for conversational use.
Explicit mapped segment pairs now support minimal-swing rest-direction alignment for
upper arms and forearms. Independent local-pose filtering prevents artificial child
counter-rotation from parent smoothing; raw-motion spikes remain visible in reports.
Twist calibration, anatomical constraints and contact IK are not implemented.

CMU 18_08 now supplies a separate 17-second captured explaining-gesture study, available
through the preview's load button. Its inserted calibration frame is used as the source
rest pose and excluded from playback. It supports manual playback and optional audio-clock
speech playback, preserving Idle on untracked joints instead of stacking procedural beats.
There is no paired speech, word-conditioned gesture selection, full-body translation or
contact approval. This is one test recording, not a motion library.

Acquire licensed motion capture or record consenting performers. Prioritize relaxed standing,
weight shifts, listening, thinking, speech emphasis, pointing, reaching, turning and stepping.
Record provenance, permitted commercial use, training rights, performer consent/release,
coordinate conventions, frame rate, skeleton/rest pose, contact labels and semantic tags.
Do not assume downloadable videos or research datasets permit commercial training/use.

Pipeline: source recording -> 3D pose estimation or mocap -> camera/root separation ->
temporal cleanup -> foot-contact correction -> skeletal retargeting -> local GLB clips.
Keep source motion and retargeted output separately versioned and hash-linked. Validate
bone mapping, scale, coordinate axes, loop seams, joint limits, contact and expression ranges.
Single-view video has depth/occlusion ambiguity; use multi-view/depth/mocap where practical.
Collect a separate facial stream for blinks, brows, cheeks and expression; preserve speech
mouth ownership rather than allowing emotion motion to overwrite phoneme articulation.

Acceptance: a reviewed small motion library that visibly outperforms procedural clips,
before any model training. Compare shoulder, pelvis, spine and foot coordination in videos.

## 3. Locomotion and object contact — not implemented

Add locomotion clips with root motion, turn-in-place, start/stop and stride transitions.
Maintain ground height and foot contact phases; add leg IK/foot locking and pelvis adjustment.
Implement target approaches, reach orientation and obstacle checks before grasping/seating.
Use explicit supported object affordances and hand contact targets. Add a physics/contact
layer where needed; do not claim physical balance from joint interpolation alone.

Acceptance: measured foot drift, penetration and reach residuals, uneven-ground cases,
interruption during steps, and rejection/replanning of blocked or unreachable actions.

## 4. Learned conversational motion — not trained

Start from the reviewed motion library and paired speech/text/motion data. Split evaluation
by performer and recording session to avoid leakage. Prefer adapting a suitable licensed
motion model over training a video renderer. Predict joint trajectories/style and facial
controls, not rendered pixels. Keep lip synchronization on the actual audio timeline.
Condition on text intent, speech timing/prosody, conversational state, target constraints,
style and recent pose. Audio alone cannot determine the correct semantic gesture.

Train offline; evaluate clip retrieval/motion matching as the lower-cost baseline. Compare
small local inference, server-side inference and precomputed motion windows. Require usable
fallback motion for late output, disconnects and interruption. No GPU or latency budget is
promised until measured on target hardware. Research code/licenses must be reviewed before reuse.

Acceptance: held-out naturalness/preference evaluation, semantic appropriateness, diversity,
foot drift, self-intersection, jerk, audio alignment, interruption latency and inference cost.

## 5. Live conversational integration — not connected

Connect microphone/ASR, LLM intent planning and Chatterbox streaming through cancellable turn
IDs. Synchronize audio buffers, articulation cues and gesture windows against actual playback.
On barge-in, stop pending inference/audio, discard stale chunks and recover the current pose.
Keep the application command surface allowlisted and schema-validated. Do not equate a
natural-language request with an executable low-level bone command.

Acceptance: end-to-end first-audio latency, dropped/late chunks, permission denial, failed
requests, stale turn responses, repeated interruptions and sustained resource measurements.

## 6. Runtime scalability — ongoing

Profile animation CPU, render GPU, model inference, memory, draw calls and avatar concurrency
separately. Add mesh/material LOD, motion update tiers and inference scheduling only after
measuring bottlenecks. Keep controller and rendering APIs reusable in browser and native apps.
Do not use headless software-rendering timings as production GPU performance estimates.
