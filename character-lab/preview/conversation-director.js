export const conversationStates = {
  idle: { motion: 'Idle', expression: 'neutral' },
  listening: { motion: 'Listening', expression: 'curious' },
  thinking: { motion: 'Idle', expression: 'thoughtful' },
  speaking: { motion: null, expression: 'warm' },
};

export function createConversationDirector({ apply, stopSpeech, notify = () => {} }) {
  let enabled = false;
  let state = 'idle';
  function enter(next) {
    state = next;
    apply({ ...conversationStates[state] }, state);
    notify({ enabled, state });
  }
  return {
    get state() { return state; },
    get enabled() { return enabled; },
    enable(active, speaking = false) {
      enabled = Boolean(active);
      if (enabled) enter(speaking ? 'speaking' : 'idle');
      else notify({ enabled, state });
    },
    set(next) {
      if (!Object.hasOwn(conversationStates, next) || next === 'speaking') {
        throw new Error('Choose idle, listening or thinking; speaking follows audio playback');
      }
      enabled = true;
      stopSpeech();
      enter(next);
    },
    speechStarted() {
      if (!enabled) return;
      if (state !== 'speaking') enter('speaking');
      else notify({ enabled, state, paused: false });
    },
    speechPaused() { if (enabled) notify({ enabled, state, paused: true }); },
    speechEnded() { if (enabled) enter('listening'); },
    interrupt() {
      enabled = true;
      stopSpeech();
      enter('listening');
    },
  };
}
