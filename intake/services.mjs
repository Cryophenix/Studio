const FREESOUND = 'https://freesound.org/apiv2';
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
const ELEVENLABS = 'https://api.elevenlabs.io/v1';
const FIELDS = 'id,name,duration,username,avg_rating,num_ratings,num_downloads,license,url,previews';

export function freesoundSearch(query, [low, high]) {
  const url = new URL(`${FREESOUND}/search/text/`);
  const params = { query, filter: `license:"Creative Commons 0" duration:[${low} TO ${high}]`, fields: FIELDS, sort: 'score', page_size: '30' };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return { key: 'FREESOUND_API_KEY', method: 'GET', url: url.href, headers: { Authorization: 'Token <FREESOUND_API_KEY>' } };
}

export function openRouterAudio(model, prompt) {
  return {
    key: 'OPENROUTER_API_KEY',
    method: 'POST',
    url: OPENROUTER,
    headers: { Authorization: 'Bearer <OPENROUTER_API_KEY>', 'Content-Type': 'application/json' },
    body: { model, modalities: ['text', 'audio'], stream: true, messages: [{ role: 'user', content: prompt }], usage: { include: true } },
  };
}

export function elevenLabsSpeech(voice, text, stability) {
  return {
    key: 'ELEVENLABS_API_KEY',
    method: 'POST',
    url: `${ELEVENLABS}/text-to-speech/${voice.id}?output_format=mp3_44100_128`,
    headers: { 'xi-api-key': '<ELEVENLABS_API_KEY>', 'Content-Type': 'application/json' },
    body: { text, model_id: voice.model, ...(stability === undefined ? {} : { voice_settings: { stability } }) },
  };
}

export function elevenLabsEffect(cue) {
  return {
    key: 'ELEVENLABS_API_KEY',
    method: 'POST',
    url: `${ELEVENLABS}/sound-generation?output_format=mp3_44100_128`,
    headers: { 'xi-api-key': '<ELEVENLABS_API_KEY>', 'Content-Type': 'application/json' },
    body: { text: cue.prompt, duration_seconds: cue.seconds, prompt_influence: cue.influence ?? 0.5 },
  };
}

export function elevenLabsCredits() {
  return { key: 'ELEVENLABS_API_KEY', method: 'GET', url: `${ELEVENLABS}/user/subscription`, headers: { 'xi-api-key': '<ELEVENLABS_API_KEY>' } };
}

export function openRouterPicture(model, content, ratio) {
  return {
    key: 'OPENROUTER_API_KEY',
    method: 'POST',
    url: OPENROUTER,
    headers: { Authorization: 'Bearer <OPENROUTER_API_KEY>', 'Content-Type': 'application/json' },
    body: { model, messages: [{ role: 'user', content }], modalities: ['image', 'text'], image_config: { aspect_ratio: ratio }, usage: { include: true } },
  };
}

const SHOWN_TEXT = 400;
const shortened = (key, value) => (typeof value === 'string' && value.length > SHOWN_TEXT ? `${value.slice(0, SHOWN_TEXT)}... (${value.length} characters)` : value);

export function shown(request) {
  return [`${request.method} ${request.url}`, ...Object.entries(request.headers).map(([name, value]) => `  ${name}: ${value}`), ...(request.body ? [`  ${JSON.stringify(request.body, shortened)}`] : [])].join('\n');
}

export async function send(request, { failing = true } = {}) {
  const key = process.env[request.key];
  if (!key) throw new Error(`set ${request.key} in the environment (or run with --dry-run to see the request)`);
  const headers = Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name, value.replace(`<${request.key}>`, key)]));
  for (;;) {
    const response = await fetch(request.url, { method: request.method, headers, body: request.body && JSON.stringify(request.body) });
    if (response.status === 429) {
      console.log('  throttled, waiting a minute');
      await new Promise((resolve) => setTimeout(resolve, 61000));
      continue;
    }
    if (!response.ok && failing) throw new Error(`${new URL(request.url).host} answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    return response;
  }
}

export async function streamedAudio(response) {
  const chunks = [];
  const decoder = new TextDecoder();
  let format = null;
  let text = '';
  let usage = null;
  let buffer = '';
  for await (const part of response.body) {
    buffer += decoder.decode(part, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      const event = JSON.parse(payload);
      if (event.error) throw new Error(JSON.stringify(event.error));
      if (event.usage) usage = event.usage;
      const delta = event.choices?.[0]?.delta ?? {};
      if (delta.content) text += delta.content;
      if (delta.audio?.data) chunks.push(Buffer.from(delta.audio.data, 'base64'));
      if (delta.audio?.format) format = delta.audio.format;
    }
  }
  return { audio: Buffer.concat(chunks), format, text, cost: usage?.cost ?? null };
}

export function extensionOf(audio, format) {
  if (format) return format === 'pcm16' ? 'pcm' : format;
  const head = audio.subarray(0, 4).toString('latin1');
  if (head === 'RIFF') return 'wav';
  if (head === 'OggS') return 'ogg';
  if (head === 'fLaC') return 'flac';
  if (head.startsWith('ID3') || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)) return 'mp3';
  return 'bin';
}
