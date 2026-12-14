using System.Collections.Generic;
using System.Speech.Synthesis;
using System.Speech.AudioFormat;
using System;
using System.IO;
using System.Text;

public class SpeechCue
{
    public double time;
    public int viseme;
}

public static class SpeechSample
{
    public static double Duration(string path)
    {
        using (var reader = new BinaryReader(File.OpenRead(path)))
        {
            if (Encoding.ASCII.GetString(reader.ReadBytes(4)) != "RIFF") throw new InvalidDataException("Expected RIFF audio");
            reader.ReadUInt32();
            if (Encoding.ASCII.GetString(reader.ReadBytes(4)) != "WAVE") throw new InvalidDataException("Expected WAVE audio");
            uint byteRate = 0;
            uint dataSize = 0;
            while (reader.BaseStream.Position + 8 <= reader.BaseStream.Length)
            {
                var name = Encoding.ASCII.GetString(reader.ReadBytes(4));
                var size = reader.ReadUInt32();
                var end = reader.BaseStream.Position + size;
                if (end > reader.BaseStream.Length) throw new InvalidDataException("Truncated WAV");
                if (name == "fmt ")
                {
                    if (size < 16) throw new InvalidDataException("Invalid WAV format");
                    reader.ReadBytes(8);
                    byteRate = reader.ReadUInt32();
                }
                if (name == "data") dataSize = size;
                reader.BaseStream.Position = end + size % 2;
            }
            if (byteRate == 0 || dataSize == 0) throw new InvalidDataException("Missing WAV format or data");
            return (double)dataSize / byteRate;
        }
    }

    public static SpeechCue[] Generate(string path, string text, string voice)
    {
        var cues = new List<SpeechCue>();
        using (var synth = new SpeechSynthesizer())
        {
            synth.SelectVoice(voice);
            synth.Rate = -1;
            synth.SetOutputToWaveFile(path, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
            synth.VisemeReached += delegate(object sender, VisemeReachedEventArgs args)
            {
                cues.Add(new SpeechCue { time = args.AudioPosition.TotalSeconds, viseme = args.Viseme });
            };
            synth.Speak(text);
        }
        var duration = Duration(path);
        double previous = -1;
        foreach (var cue in cues)
        {
            if (double.IsNaN(cue.time) || double.IsInfinity(cue.time) || cue.time < previous || cue.time < 0 ||
                cue.time > duration + .05 || cue.viseme < 0 || cue.viseme > 21)
                throw new InvalidDataException("Viseme timing does not match generated audio");
            previous = cue.time;
        }
        if (cues.Count == 0 || cues[cues.Count - 1].viseme != 0) throw new InvalidDataException("Missing final silence cue");
        return cues.ToArray();
    }
}
