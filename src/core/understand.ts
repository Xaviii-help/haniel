// Messy or misheard requests: the model only says what is wanted, as one of a few known actions, and
// the app does it (and reports what really happened). It never carries anything out itself.
import type { MediaRequest } from './quick'

export type Wanted = { kind: 'music'; request: MediaRequest } | { kind: 'open' | 'close'; name: string } | null

const HINTS = /\b(play(ing|ed)?|pause|stop|skip|next|previous|resume|songs?|music|spotify|playlist|open(ing)?|launch|clos(e|ing)|quit|exit|kill|shut|(paki)?sara|isara|patayin|(paki)?buksan|(pa)?tugtog|(pa)?tugtugin|kanta|musika|itigil|ihinto|tigil|sunod|susunod|laktawan)\b/i
/** Cheap gate: only then is it worth a request to the model. */
export const mightBeCommand = (text: string) => HINTS.test(text) && text.length < 400

const ACTIONS = ['play_song', 'resume', 'pause', 'next', 'previous', 'open_app', 'close_app', 'none']
const FORMAT = { type: 'object', required: ['action', 'name'], properties: { action: { type: 'string', enum: ACTIONS }, name: { type: 'string' } } }

const PROMPT = `The user talks to an assistant that can control music and open apps on their PC. Decide what the user's NEWEST message asks it to do. They speak English, Filipino or a mix of both. The text comes from speech recognition, so words may be misheard, repeated or have filler words. Reply with JSON only.
- play_song: play a particular song, artist, album or playlist. Song titles often sound like ordinary sentences: words after "play", or words the user says are a song or music, are a title, not something they tell you. name = the full title (and artist) in the user's own words: never shorten it or swap it for another title, only fix a word that is clearly misheard; it can come from the earlier messages if the newest one refers back to it.
- resume: play or continue music, nothing particular named.
- pause: pause or stop the music, or a complaint that it is still playing.
- next: skip to another song. previous: go back one song.
- open_app: open or start an app or game. name = the app.
- close_app: close, quit or exit an app or game that is open. name = the app. Turning off a song or the music is pause, not this.
"Haniel" is the assistant's name, never a song or app. If the message names both an app and a song to play in it, choose play_song.
- none: anything else, such as a question, a chat, advice about games, songs or films, or a request to do something other than these.
Examples:
"skip next next music" -> {"action":"next","name":""}
"um can you like put on that one bohemian rapsody on spotify" -> {"action":"play_song","name":"Bohemian Rhapsody"}
"um play I just called to say I love you" -> {"action":"play_song","name":"I Just Called to Say I Love You"}
"it's a song Haniel, every breath you take, now play it" -> {"action":"play_song","name":"Every Breath You Take"}
"open uh someone like you in Spotify, play it" -> {"action":"play_song","name":"Someone Like You"}
"can you open up the discord thing" -> {"action":"open_app","name":"Discord"}
"Haniel buksan mo nga yung Discord" -> {"action":"open_app","name":"Discord"}
"bro just close that roblox thing already" -> {"action":"close_app","name":"Roblox"}
"patayin mo na yung Valheim" -> {"action":"close_app","name":"Valheim"}
"patugtugin mo yung Tadhana ng Up Dharma Down" -> {"action":"play_song","name":"Tadhana Up Dharma Down"}
"itigil mo muna yung tugtog" -> {"action":"pause","name":""}
"what game should I play tonight" -> {"action":"none","name":""}
"what does this song mean" -> {"action":"none","name":""}`

export function parseWanted(raw: string): Wanted {
  let o: { action?: unknown; name?: unknown }
  try { o = JSON.parse(raw) } catch { return null }
  const name = typeof o?.name === 'string' ? o.name.trim().slice(0, 150) : ''
  switch (o?.action) {
    case 'play_song': return { kind: 'music', request: name ? { action: 'search', query: name, spotify: true, sure: true } : { action: 'play', spotify: false, sure: true } }
    case 'resume': return { kind: 'music', request: { action: 'play', spotify: false, sure: true } }
    case 'pause': case 'next': case 'previous': return { kind: 'music', request: { action: o.action, spotify: false, sure: true } }
    case 'open_app': return name ? { kind: 'open', name } : null
    case 'close_app': return name ? { kind: 'close', name } : null
    default: return null
  }
}

/** Null when it is not a command, or the model can't be asked: the message is then answered normally. */
export async function understand(model: string, text: string, earlier: string[], signal?: AbortSignal): Promise<Wanted> {
  const res = await fetch('/ollama/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model, stream: false, think: false, format: FORMAT, options: { num_ctx: 8192, temperature: 0, num_predict: 80 },
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: `${earlier.length ? `Earlier messages, oldest first:\n${earlier.map((e) => `"${e.slice(0, 200)}"`).join('\n')}\n\n` : ''}NEWEST message: "${text}"` },
      ],
    }),
  })
  return res.ok ? parseWanted(String((await res.json())?.message?.content ?? '')) : null
}
