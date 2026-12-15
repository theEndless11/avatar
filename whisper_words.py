#!/usr/bin/env python3
"""Word timings for a speech recording, written in the GENEA tsv layout: start_seconds <tab> end_seconds <tab> word (no header).

  pip install faster-whisper          (downloads a Whisper model on first run; the 'small' model is about 460 MB)
  py whisper_words.py speech.mp3 words.tsv [--model small] [--start 1576 --seconds 60]

--start/--seconds cut one segment (times in the output are then relative to the segment start, matching the motion clips).
NOT TESTED in the build sandbox (no model download possible there); the output format is the same one measure_sync.read_words reads.
"""
import sys

def main(argv):
    if len(argv) < 2: print(__doc__);  return 1
    src, dest = argv[0], argv[1]
    model = argv[argv.index('--model') + 1] if '--model' in argv else 'small'
    start = float(argv[argv.index('--start') + 1]) if '--start' in argv else 0.0
    seconds = float(argv[argv.index('--seconds') + 1]) if '--seconds' in argv else None
    from faster_whisper import WhisperModel
    m = WhisperModel(model, device='cpu', compute_type='int8')
    kwargs = {'word_timestamps': True, 'vad_filter': True}
    if '--start' in argv or seconds is not None:
        kwargs['clip_timestamps'] = [start, start + seconds] if seconds else [start]
    segments, info = m.transcribe(src, **kwargs)
    n = 0
    with open(dest, 'w', encoding='utf-8') as f:
        for seg in segments:
            for w in seg.words or []:
                a, b = w.start - start, w.end - start
                if b <= a or a < 0: continue
                f.write(f'{a:.3f}\t{b:.3f}\t{w.word.strip()}\n');  n += 1
    print(f'wrote {n} words to {dest} (language {info.language}, probability {info.language_probability:.2f})')
    return 0

if __name__ == '__main__': sys.exit(main(sys.argv[1:]))