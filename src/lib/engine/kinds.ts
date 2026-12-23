// Sorts an extension into a kind, such as password managers, so its reach can be compared with others like it.
//
// The words come from the publisher's own name and one-line description. The store's categories do not work for
// this: Chrome files Bitwarden, uBlock Origin Lite and NordVPN together under privacy, and 1Password under workflow. A
// wrong or missing kind changes no points, and the report always names the kind it used.

export interface Kind {
  id: string;
  /** Plural, as in "18 of 32 password managers". */
  label: string;
  /** Looked for in the name. The kind found first in the name wins, since names lead with what the thing is. */
  name: RegExp;
  /** Looked for in the description, only when the name says nothing. Stricter, since descriptions mention other things. */
  about?: RegExp;
}

export const KINDS: Kind[] = [
  { id: 'password', label: 'password managers', name: /\bpasswords?\b/, about: /\bpassword (manager|vault)|\b(save|store|manage|fill)\b.{0,30}\bpasswords\b/ },
  { id: 'wallet', label: 'crypto wallets', name: /\bwallet\b/, about: /^(?!protects?\b)(?=.*\bwallet\b).*\b(crypto|ethereum|web3|solana|bitcoin|blockchain|defi|evm)\b/ },
  { id: 'vpn', label: 'VPNs and proxies', name: /\bvpn\b|\bproxy\b|\w(vpn|proxy)\b/, about: /\bvpn\b/ },
  { id: 'adblock', label: 'ad and tracker blockers', name: /\bad ?-?block|\bublock\b|\bubo\b|\bblock(s|er|ing)? (all )?(ads|trackers)\b|\btracker (protection|block)/, about: /\bblocks? .{0,30}\b(ads|trackers|advertisements)\b|\bad ?-?block(er|ing)\b|\b(ads|tracker) blocker\b/ },
  { id: 'safety', label: 'web safety tools', name: /\b(online|web|website|browser|browsing) (privacy & )?(security|safety|protection|guard)\b|\bsafe (web|search|browsing)\b|\bthreat shield\b/, about: /\b(phishing|malicious|dangerous|unsafe|harmful) (and \w+ )?(web)?(sites|pages|links|urls)\b|\bphishing\b.*\bmalware\b|\bmalware\b.*\bphishing\b/ },
  { id: 'writing', label: 'writing assistants', name: /\b(ai )?(grammar|paraphras\w+|writing (assistant|tool)|spell ?check\w*)/, about: /\b(grammar|spelling|paraphras\w+)\b/ },
  { id: 'meeting', label: 'meeting tools', name: /\bgoogle meet\b|\bmeetings?\b|\bzoom (chrome )?extension\b|\bzoom for\b|\bwebex\b|\bai (meeting )?note ?taker\b/, about: /\b(schedule|join|start|record|transcribe)\b.{0,40}\bmeetings?\b|\bgoogle meet\b/ },
  { id: 'ai', label: 'AI assistants', name: /\bai (sidebar|assist\w*|agents?|chat\w*|copilot)\b|\bchat ?gpt\b|\bask ai\b|\ball ai models\b|\bgemini\b|\bclaude\b/, about: /\bai (assistant|sidebar|copilot|agent)\b/ },
  { id: 'youtube', label: 'YouTube tools', name: /\byoutube\b/ },
  { id: 'translate', label: 'translators and dictionaries', name: /\btranslat\w*|\bdictionary\b|翻译/, about: /^(\w+ ){0,2}translat(e|es)\b|\btranslator\b/ },
  { id: 'shopping', label: 'shopping tools', name: /\bcoupons?\b|\bcash ?back\b|\bshopping\b|\bprice (tracker|history|compare)\b|\bcodes promo\b|\bdeals\b/, about: /\bcoupons?\b|\bcash ?back\b|\bpromo codes?\b|\bprice (history|drops?|tracker|comparison)\b/ },
  { id: 'capture', label: 'screen capture tools', name: /\bscreen ?shots?\b|\bscreen (capture|record\w*|video|& webcam)|\bscreencast\w*/, about: /\b(take|capture|grab|record)\w*\b.{0,30}\bscreen( ?shots?)?\b|\bscreen record\w*/ },
  { id: 'cookies', label: 'cookie tools', name: /\bcookies?\b(?! clicker)/ },
  { id: 'download', label: 'downloaders', name: /\bdownload(s|er|ers)?\b|\bdownthemall\b/, about: /\bdownload\b.{0,25}\b(videos?|images?|music|files|media)\b|\bdownload manager\b/ },
  { id: 'pdf', label: 'PDF tools', name: /pdf\b/, about: /\b(edit|view|sign|convert|open|create)\w*\b.{0,20}\bpdfs?\b/ },
  { id: 'contacts', label: 'contact finders', name: /\b(email|contact|phone)\b.{0,25}\bfinder\b|\bcrm\b|\bsales\b/, about: /\bb2b\b|\bleads\b|\bprospect\w*/ },
  { id: 'email', label: 'email tools', name: /\bgmail\b|\be?mail\b/, about: /\b(for|in|to|your) gmail\b.{0,20}$|\byour (email|inbox)\b/ },
  { id: 'seo', label: 'SEO tools', name: /\bseo\b|\bkeywords?\b|\bwebsite traffic\b/, about: /^.{0,45}\bseo\b/ },
  { id: 'refresh', label: 'page refreshers', name: /\bauto refresh\b|\b(tab|page) (auto )?re(fresh|load)\w*/ },
  { id: 'newtab', label: 'new tab pages', name: /\bnew tab\b|\bspeed dial\b|\bstart ?page\b|\bhomepage\b/, about: /\b(new tab|start) page\b|\breplaces?\b.{0,20}\bnew tab\b/ },
  { id: 'tabs', label: 'tab managers', name: /\btabs?\b.{0,20}\b(manager|session|discard|groups|outliner|stash|tree)\b|\btree style tab\b|\bvertical tabs\b|\bsession (buddy|manager)\b|\bonetab\b/, about: /\b(manage|save|organi[sz]e|restore|suspend)\w*\b.{0,30}\btabs\b|\btab manager\b/ },
  { id: 'dark', label: 'dark mode tools', name: /\bdark (mode|reader|theme)\b/, about: /\bdark (mode|theme) (for|to|on)\b|\b(enable|add|turn on)\w* .{0,15}\bdark (mode|theme)\b/ },
  { id: 'cursor', label: 'custom cursors', name: /\bcursors?\b/ },
  { id: 'sound', label: 'volume and sound tools', name: /\bvolume (master|booster|control)\b|\bsound ?(booster|fixer)\b|\bequalizer\b|\baudio master\b/, about: /\b(boost|increase|control)\w*\b.{0,20}\b(volume|sound)\b|\bequalizer\b/ },
  { id: 'speech', label: 'text to speech tools', name: /\btext to speech\b|\bread aloud\b|\btts\b/, about: /\btext[- ]to[- ]speech\b|\bread\w*\b.{0,30}\baloud\b/ },
  { id: 'research', label: 'citation and research tools', name: /\bcitations?\b|\bcite\b|\bscholar\b|\bendnote\b/, about: /\bcitations\b|\bcitation (generator|manager)|\bbibliograph\w+|\b(research|scholarly|academic) (papers?|articles?|library|libraries)\b|\bscholar\b/ },
  { id: 'notes', label: 'web clippers and highlighters', name: /\bweb clipper\b|\bweb highlight\w*|(?<!\bsyntax )\bhighlighter\b|\bweb & pdf annot\w+|\bsticky notes\b|\bannotat\w+/, about: /^.{0,45}\b(highlight\w*|annotat\w+|clip)\b.{0,40}\b(web|pages?|articles?|pdfs?)\b|\bweb clipper\b/ },
  { id: 'tasks', label: 'task and time trackers', name: /\bto-?do\b|\btasks?\b|\btime tracke?r?(ing)?\b|\bpomodoro\b|\bfocus timer\b/, about: /\b(to-?do|task) (list|manager)s?\b|\btime track\w+/ },
  { id: 'focus', label: 'site blockers', name: /\bblock ?site\b|\b(site|website) blocker\b/, about: /\bblock\w*\b.{0,30}\b(distracting|time-wasting|websites)\b/ },
  { id: 'dev', label: 'developer tools', name: /\bdev ?tools\b|\bdeveloper\b|\bjson(view)?\b|\bcors\b|\buser-agent\b|\bdebug(ger)?\b/, about: /\b(web|front-?end) develop(er|ers|ment)\b|\bdevelopers?\b.{0,40}\b(tool|debug|test|inspect)\w*|\bdebug(ger|ging)?\b/ },
  { id: 'game', label: 'games', name: /\bgames?\b|\bcookie clicker\b/, about: /\b(play|fun|free|classic|arcade|puzzle)\b.{0,20}\bgame\b/ },
];

/** Fewer popular extensions than this is too few to compare with. */
export const MIN_KIND = 10;

/** The kind of an extension, or null when its own words do not say. */
export function kindOf(name: string, description: string): Kind | null {
  return first(name, 'name') ?? first(description, 'about');
}

function first(words: string, part: 'name' | 'about'): Kind | null {
  const plain = words.toLowerCase().replace(/[™®©]/g, '').replace(/\s+/g, ' ');
  let found: Kind | null = null;
  let at = Infinity;
  for (const kind of KINDS) {
    const m = kind[part]?.exec(plain);
    if (m && m.index < at) [found, at] = [kind, m.index];
  }
  return found;
}
