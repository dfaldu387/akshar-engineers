/** Emoji offered in the picker, with the words they are found by. The first word is the :shortcode:. */
const GROUPS: Record<string, string> = {
  'Often used': `👍 thumbsup yes ok approve|👎 thumbsdown no reject|✅ done check complete|❌ cross no wrong cancel|👀 eyes looking seen|🙏 pray thanks please namaste|🎉 tada party celebrate|❤️ heart love|😂 joy laugh|🔥 fire hot|💯 hundred perfect|👏 clap well-done|🙌 raised_hands hooray|🤝 handshake deal agree|⚠️ warning caution|❗ exclamation important|❓ question|⏳ hourglass waiting pending|🚀 rocket launch fast|💡 bulb idea`,
  Smileys: `😀 grinning smile|😃 smiley happy|😄 smile happy|😁 grin|😅 sweat_smile relief|🤣 rofl laugh|🙂 slight_smile|🙃 upside_down|😉 wink|😊 blush|😇 innocent angel|🥰 loved hearts|😍 heart_eyes|😘 kiss|😋 yum tasty|😜 tongue wink|🤪 zany crazy|🤗 hug|🤭 oops giggle|🤫 shush quiet secret|🤔 thinking hmm|🤐 zipper quiet|😐 neutral|😑 expressionless|😶 no_mouth silent|😏 smirk|😒 unamused|🙄 eye_roll|😬 grimace awkward|😌 relieved calm|😔 pensive sad|😪 sleepy|😴 sleeping|😷 mask sick|🤒 fever ill|🤕 hurt bandage|🤢 nauseated|🤧 sneeze cold|🥵 hot|🥶 cold freezing|😵 dizzy|🤯 mind_blown|🥳 partying|😎 cool sunglasses|🤓 nerd|🧐 monocle inspect|😕 confused|😟 worried|🙁 frown sad|😮 wow surprised|😲 astonished|😳 flushed|🥺 pleading please|😨 fearful|😰 anxious|😢 cry sad|😭 sob|😱 scream|😖 confounded|😩 weary tired|😫 tired|🥱 yawn bored|😤 huff|😡 angry mad|🤬 cursing|💀 skull dead|💩 poop|🤖 robot|👻 ghost`,
  People: `👋 wave hello bye|🤚 raised_back|✋ hand stop|👌 ok_hand perfect|🤌 pinched|✌️ victory peace|🤞 fingers_crossed luck|🤟 love_you|👈 point_left|👉 point_right|👆 point_up|👇 point_down|✊ fist|👊 punch|💪 muscle strong|🫡 salute yes-sir|🙋 raising_hand me|🙅 no_good|🙆 ok_person|🤷 shrug dont-know|🤦 facepalm|👷 worker construction|👨‍🔧 mechanic|👩‍🔧 mechanic_woman|👨‍🏭 factory_worker welder|👩‍🏭 factory_worker_woman|👨‍💼 office_worker|👩‍💼 office_worker_woman|👨‍💻 coder|👩‍💻 coder_woman|🏃 running late`,
  'Work and factory': `⚙️ gear machine|🔧 wrench repair|🔩 bolt nut screw|🔨 hammer|🛠️ tools maintenance|🪛 screwdriver|⛏️ pick|🧰 toolbox|🏭 factory plant|🏗️ crane construction|📦 package box dispatch|🚚 truck delivery transport|🚛 lorry|🏍️ motorcycle|🚗 car|🚢 ship export|✈️ airplane travel|📋 clipboard list|📌 pushpin pin|📎 paperclip attach|📐 triangle_ruler drawing|📏 ruler measure|⚖️ scales weight|🧪 test_tube lab|🔬 microscope inspection|📊 bar_chart report|📈 chart_up increase|📉 chart_down decrease|💰 money_bag payment|💸 money_wings expense|🧾 receipt invoice bill|💳 card|📅 calendar date|⏰ alarm_clock time|⏱️ stopwatch|📞 telephone call|📱 mobile phone|💻 laptop computer|🖨️ printer|📧 email mail|📝 memo note|📄 page document|📁 folder|🔒 lock closed|🔓 unlock open|🔑 key|🔍 search find|🔗 link|🗑️ trash delete|🔔 bell|🔕 no_bell mute|🦺 safety_vest|⛑️ helmet safety|🧯 fire_extinguisher|🚨 alert emergency|⛔ no_entry stop|🚧 construction wip|♻️ recycle rework|🔋 battery|🔌 plug power|⚡ lightning electricity fast|💧 droplet water coolant|🛢️ oil_drum`,
  Symbols: `🟢 green_circle running ok|🟡 yellow_circle hold|🟠 orange_circle|🔴 red_circle stopped|🔵 blue_circle|⚪ white_circle|⚫ black_circle|⭐ star|🌟 glowing_star|✨ sparkles new|💥 boom crash|💬 speech|💭 thought|💔 broken_heart|🧡 orange_heart|💛 yellow_heart|💚 green_heart|💙 blue_heart|💜 purple_heart|🖤 black_heart|➕ plus add|➖ minus remove|➡️ arrow_right next|⬅️ arrow_left back|⬆️ arrow_up|⬇️ arrow_down|🔄 refresh repeat|🆕 new|🆗 ok_button|🆘 sos help|🔝 top|🏁 finish flag|🚩 red_flag problem|🇮🇳 india flag|🏆 trophy winner|🥇 gold first|🥈 silver second|🥉 bronze third|🎯 target dart goal`,
  'Food and life': `☕ coffee tea chai|🍵 tea|🥤 drink|🍽️ lunch meal|🍛 curry|🍚 rice|🍕 pizza|🍔 burger|🍎 apple|🥭 mango|🍌 banana|🍰 cake|🎂 birthday|🍫 chocolate|🍬 sweet mithai|🌶️ chilli|💐 bouquet flowers|🌹 rose|🌸 blossom|🌱 seedling|🌳 tree|☀️ sun|🌙 moon night|🌧️ rain|❄️ snow cold|🌈 rainbow|🪔 diya diwali|🪁 kite uttarayan|🎁 gift|🎈 balloon|🎊 confetti|🎵 music|🏏 cricket|⚽ football|🏠 home|🏥 hospital|🐶 dog|🐱 cat|🐄 cow|🦁 lion|🐢 turtle slow`,
};

export interface Emoji {
  char: string;
  code: string;
  words: string;
}

export const EMOJI_GROUPS: Array<{ title: string; emoji: Emoji[] }> = Object.entries(GROUPS).map(([title, list]) => ({
  title,
  emoji: list.split('|').map((entry) => {
    const [char, code, ...more] = entry.split(' ');
    return { char: char!, code: code!, words: [code, ...more].join(' ') };
  }),
}));

const ALL = EMOJI_GROUPS.flatMap((g) => g.emoji);
export const QUICK_REACTIONS = ['✅', '👀', '👍'];

export function findEmoji(term: string, limit = 60): Emoji[] {
  const t = term.toLowerCase();
  const starts = ALL.filter((e) => e.code.startsWith(t));
  const rest = ALL.filter((e) => !e.code.startsWith(t) && e.words.includes(t));
  return [...starts, ...rest].slice(0, limit);
}

/** Replaces complete shortcodes such as :thumbsup:. */
export function replaceShortcodes(text: string): string {
  return text.replace(
    /(?<![\p{L}\p{N}:]):([a-z_]+):/gu,
    (whole, code: string) => ALL.find((e) => e.code === code)?.char ?? whole,
  );
}
