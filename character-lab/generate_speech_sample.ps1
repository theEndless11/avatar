param([string]$OutputDirectory = (Join-Path $PSScriptRoot 'output'))
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
Add-Type -Path (Join-Path $PSScriptRoot 'SpeechSample.cs') -ReferencedAssemblies System.Speech
$text = "Hi, I'm Aster. This is a first look at how my face moves while I speak. Blue skies, warm smiles, and plenty of possibilities. We can build this one piece at a time."
$voice = 'Microsoft David Desktop'
$audioPath = Join-Path $OutputDirectory 'speech-sample.pending.wav'
$cuePath = Join-Path $OutputDirectory 'speech-sample.pending.json'
$cues = [SpeechSample]::Generate($audioPath, $text, $voice)
if ($cues.Count -eq 0) { throw 'The voice did not return viseme timings.' }
@{ text = $text; voice = $voice; cues = @($cues); audio = 'speech-sample.wav';
   audio_sha256 = (Get-FileHash -LiteralPath $audioPath -Algorithm SHA256).Hash.ToLowerInvariant();
   duration_seconds = [SpeechSample]::Duration($audioPath); sample_rate = 16000
} | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 $cuePath
Move-Item -LiteralPath $audioPath -Destination (Join-Path $OutputDirectory 'speech-sample.wav') -Force
Move-Item -LiteralPath $cuePath -Destination (Join-Path $OutputDirectory 'speech-sample.json') -Force
Write-Output "Generated speech sample with $($cues.Count) viseme cues."
