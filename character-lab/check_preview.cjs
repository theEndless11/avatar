// Portable subset using only files shipped with the preview.
const { execFileSync } = require('node:child_process');
const tests = [
  'check_acting_library.mjs',
  'check_voice_track.mjs',
  'check_expression_dynamics.mjs',
  'check_secondary_motion.mjs',
  'check_conversational_performance.mjs',
  'check_female_performance.mjs',
  'check_female_playback.mjs',
  'check_female_grounding.mjs',
  'check_female_support.mjs',
  'check_hair_presets.mjs',
  'check_outfit_presets.mjs',
  'check_home_portrait.mjs',
  'check_facial_profile.mjs',
  'check_joint_profile.mjs',
  'check_hair_binding.mjs',
  'check_speech_tissue.mjs',
  'check_social_gaze.mjs',
  'check_muscle_solver.mjs',
  'check_strand_physics.mjs',
  'check_auto_rig.mjs',
  'check_conversation_body.mjs',
  'check_world_walk.mjs',
  'check_speech_motion.mjs',
  'check_body_outfit.mjs',
  'check_room_dialogue.mjs',
  'check_world_sit.mjs',
  'check_legwear.mjs',
  'check_hair_detail.mjs',
  'check_skin_detail.mjs',
];
const run = args => execFileSync(process.execPath, args, { cwd: __dirname, stdio: 'inherit' });
run(['check_female_lab.cjs', '--viewer-only']);
run(['--experimental-test-isolation=none', '--test', ...tests]);
