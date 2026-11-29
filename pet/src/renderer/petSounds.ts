type SoundEvent = 'bookmark' | 'perchLand' | 'wall' | 'land' | 'gesture' | 'receive';
const sounds: Record<string, Partial<Record<SoundEvent, string>>> = {
  'coral-otter': { bookmark: 'otter-bookmark', wall: 'otter-wall', land: 'otter-land', gesture: 'otter-gift', receive: 'otter-receive' },
  'basic-memoring': { bookmark: 'paper-slide', wall: 'paper-tap', land: 'land-paper', gesture: 'pencil-stroke', receive: 'paper-slide' },
  'mono-cat': { wall: 'paw-hit', land: 'cat-soft-land', perchLand: 'cat-bookmark-land', gesture: 'cat-soft-greeting', receive: 'cat-soft-receive' },
  'block-dino': { bookmark: 'block', wall: 'block-hit', land: 'land-blocks', gesture: 'dragon-breath', receive: 'paper-slide' },
  'pastel-octopus': { bookmark: 'suction', wall: 'suction-hit', land: 'land-octopus', gesture: 'suction', receive: 'paper-slide' },
  'vintage-teddy': { bookmark: 'fabric', wall: 'cushion', land: 'land-teddy', receive: 'paper-slide' },
};

let masterVolume = 0.9;
let context: AudioContext | undefined;
let output: GainNode | undefined;
let lastWarm = -Infinity;
const clips = new Map<string, Promise<AudioBuffer>>();
const decoded = new Map<string, AudioBuffer>();
type Voice = { source?: AudioBufferSourceNode };
let current: Voice | undefined;
let landing: Voice | undefined;

export function setPetSoundVolume(percent: number): void {
  masterVolume = percent / 100;
  if (output) output.gain.value = masterVolume;
}

function loadClip(name: string, audio: AudioContext): Promise<AudioBuffer> {
  // Electron serves the packaged renderer and its WAV files from file URLs.
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', new URL('sounds/' + name + '.wav', document.baseURI));
    request.responseType = 'arraybuffer';
    request.onload = () => request.response && request.status < 400
      ? resolve(request.response) : reject(new Error('Missing pet sound: ' + name));
    request.onerror = () => reject(new Error('Cannot read pet sound: ' + name));
    request.send();
  }).then(bytes => audio.decodeAudioData(bytes));
}

export function preparePetSounds(species: string): void {
  const names = Object.values(sounds[species] ?? {});
  if (!names.length) return;
  if (!context) {
    context = new AudioContext({ latencyHint: 'interactive' });
    output = context.createGain();
    output.gain.value = masterVolume;
    output.connect(context.destination);
  }
  for (const name of names) {
    if (clips.has(name)) continue;
    const pending = loadClip(name, context);
    clips.set(name, pending);
    void pending.then(buffer => decoded.set(name, buffer), () => clips.delete(name));
  }
}

export function warmPetSound(): void {
  if (!context || !output || !masterVolume) return;
  if (context.state !== 'running') void context.resume().catch(() => {});
  const now = performance.now();
  if (now - lastWarm < 1500) return;
  lastWarm = now;
  // Briefly activate the output on approach, before the gesture's animation starts.
  const warm = context.createBufferSource();
  warm.buffer = context.createBuffer(1, 128, context.sampleRate);
  warm.connect(output);
  warm.onended = () => warm.disconnect();
  warm.start();
}

export function playPetSound(species: string, event: SoundEvent, volume = 1, onEnded?: () => void): void {
  const name = sounds[species]?.[event];
  if (!name || !context || !output) return;
  const audio = context, destination = output;
  const isLanding = event === 'land' || event === 'perchLand';
  const previous = isLanding ? landing : current;
  if (previous?.source) previous.source.stop();
  const voice: Voice = {};
  if (isLanding) landing = voice;
  else current = voice;
  if (audio.state !== 'running') void audio.resume().catch(() => {});
  const active = () => voice === (isLanding ? landing : current);
  const start = (buffer: AudioBuffer) => {
    if (!active()) return;
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain).connect(destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      voice.source = undefined;
      if (active()) onEnded?.();
    };
    voice.source = source;
    source.start();
  };
  const buffer = decoded.get(name);
  if (buffer) start(buffer);
  else {
    preparePetSounds(species);
    void clips.get(name)?.then(start, () => {});
  }
}
