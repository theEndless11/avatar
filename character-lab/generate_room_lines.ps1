param([switch]$ExplorerOnly)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot 'output/room-lines'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Add-Type -Path (Join-Path $PSScriptRoot 'SpeechSample.cs') -ReferencedAssemblies System.Speech
$lines = [ordered]@{
  hello = "Hey, good to see you. Come take a look around."
  name = "I'm Aster. What would you like to explore?"
  help = "I can walk to the window, wave, or change the lighting. Try asking me to do two things in a row."
  room = "We're in the apartment. There's a sofa by the window and a view of the city."
  window = "I'm by the window. You can see the skyline from here."
  sofa = "I'm near the sofa, on the left side of the room."
  near = "I'm right here, close to you."
  left = "I'm on the left side of the room."
  right = "I'm on the right side of the room."
  middle = "I'm in the middle of the apartment."
  day = "It's daylight. The city looks pretty clear from here."
  sunset = "It's sunset. Look at the light coming through the window."
  night = "It's dark outside. You can see the lights across the city."
  goodbye = "See you later. I'll be here."
  okay = "I'm doing well, thanks for asking. How about you?"
}
$explorer = [ordered]@{
  harbor = "We're at Meridian Quay. See that ferry crossing the river? It runs all night."
  summit = "This is Larch Lake. There's a sailboat out there, just below the peaks."
  orbit = "Welcome to Kepler Station. Look beyond the glass. That's the sun coming up over the planet."
  harborDetail = "Watch the reflections. You can see the lights of the bridge stretching across the water."
  summitDetail = "Look at those trees along the shore. The golden ones are larches."
  orbitDetail = "Keep an eye out for the satellite. You can pick out its two long solar panels."
  deckHelp = "I can show you the view, walk across the deck, or sit down with you."
  deckDay = "The lights are set for daytime."
  deckSunset = "I've got the warm sunset lights on."
  deckNight = "The lights are down low for the night."
  seated = "I'm sitting on the bench. Want to join me?"
  couch = "I'm sitting on the sofa. Come and join me."
}
if ($ExplorerOnly) { $lines = $explorer } else {
  foreach ($key in $explorer.Keys) { $lines[$key] = $explorer[$key] }
}
foreach ($actor in 'female','male') {
  $voice = if ($actor -eq 'female') {'Microsoft Zira Desktop'} else {'Microsoft David Desktop'}
  $bank = @{}
  if ($ExplorerOnly) {
    $old = Get-Content -Raw (Join-Path $folder "$actor.json") | ConvertFrom-Json
    foreach ($property in $old.PSObject.Properties) { $bank[$property.Name] = $property.Value }
  }
  foreach ($item in $lines.GetEnumerator()) {
    $name = "$actor-$($item.Key).wav"
    $path = Join-Path $folder $name
    $cues = [SpeechSample]::Generate($path,$item.Value,$voice)
    $bank[$item.Key] = @{audio=$name; text=$item.Value; voice=$voice; cues=@($cues); duration_seconds=[SpeechSample]::Duration($path)}
  }
  $bank | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 (Join-Path $folder "$actor.json")
}
