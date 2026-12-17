// Pure check shared by the browser chat and the tests. Hint only: it never blocks a message.
// Message text is data. This only reads it and returns a label, it never acts on it.
const CODE = /(\b(verification|security|login|sms|one[- ]?time|otp|confirmation)\s+(code|pin|passcode)\b|\b(send|give|tell|share|read)\b[^.!?\n]{0,25}\b(code|pin|otp|passcode|password)\b|\b\d{4,8}[- ]?digit\s+(code|pin)\b|\bcode\s+(you|that you)\s+(got|get|received|receive)\b)/i;
const MOVE = /(\+?\d[\d\s().-]{7,}\d|https?:\/\/|www\.|\b[\w-]+\.(com|net|org|io|me|ly)\b|whats\s?app|telegram|signal\s+me|snap\s?chat|instagram|\binsta\b|messenger|\bwechat\b|\bviber\b|\bkik\b|\bdiscord\b|paypal|venmo|cash\s?app|zelle|\b(text|call|dm|email|message|contact)\s+me\b|\b(outside|off)\s+(of\s+)?(the\s+)?(app|swapyard|here)\b|\bmove\s+(this|the chat|our chat|to)\b[^.!?\n]{0,20}\b(chat|talk|text|app)\b)/i;

const DEPOSIT = /\b(deposit|down\s?payment|advance\s+(payment|fee)|pay\s+(in\s+)?advance|pay\s+(me\s+)?(first|up\s?front)|upfront|reservation\s+fee|(hold|reserve|save)\s+(it|this|that|the\s+(item|board|piece))\s+for\s+you|to\s+(hold|reserve)\s+(it|this|that|the\s+item))\b/i;

// Suggests meeting at someone's home or other private place (house, apartment, car...). Hint only.
const PRIVATE = /\b(come|coming|stop|swing|drop|head|pop)\s+(over\s+)?(to|by|in|round|around)?\s*(my|our)\s+(house|home|place|apartment|flat|condo|room|dorm|garage|basement|car|van|truck)\b|\b(meet|meeting|pick\s?up|pickup|hand\s?off|handoff|trade|swap)\b[^.!?\n]{0,25}\b(at|in|to)\s+(my|our)\s+(house|home|place|apartment|flat|condo|room|dorm|garage|basement|car|van|truck)\b|\b(my|our)\s+(house|home|place|apartment|flat|condo|dorm|garage|basement)\s+(is|works|would be)\s+(fine|better|easier|best|good)\b|\bcome\s+to\s+(my|our)\b|\bget\s+in\s+(my|the)\s+(car|van|truck)\b/i;

// Claims to be SwapYard staff, or talks of "verification" or "purchase protection". SwapYard never asks for these in chat.
const STAFF = /\b(swap\s?yard)\s+(staff|support|team|admin|administrator|moderator|security|agent|official|verification)\b|\b(i\s?am|i'm|this\s+is|we\s+are|we're)\b[^.!?\n]{0,20}\b(staff|admin|administrator|moderator|support\s+team)\b|\b(purchase|buyer|seller|trade|payment)\s+protection\b|\b(account|identity|profile|seller|buyer)\s+verification\b|\bverify\s+(your|the)\s+(account|identity|profile)\b|\bverification\s+(fee|required|needed|step|payment)\b/i;
// Pressure to decide right now. Hint only.
const PRESSURE = /\b(urgent(ly)?|today\s+only|last\s+chance|must\s+(decide|answer|reply|accept)\b[^.!?\n]{0,12}\b(now|today|immediately)|decide\s+(right\s+)?now|act\s+now|hurry\s+up|final\s+offer|offer\s+(expires|ends)|expires\s+(today|tonight))\b/i;

// Someone else will collect the item (friend, courier, agent). Proxy pickups are a common scam. Hint only.
const PROXY = /\b(friend|buddy|brother|sister|cousin|uncle|aunt|courier|driver|agent|assistant|shipper|representative|someone|somebody|person)\b[^.!?\n]{0,30}\b(pick(s|ing)?\s+(it|that|them|this|the\s+\w+)\s+up|pick(s|ing)?\s+up|collect(s|ing)?|(will|can|could|is\s+going\s+to|is\s+coming\s+to)\s+(come|get|take|grab|fetch))\b|\b(i(?:'|\u2019)?ll|i\s+will|i\s+can|let\s+me)\s+send\s+(my\s+|a\s+)?(friend|courier|driver|agent|someone|somebody|brother|sister|cousin)\b/i;
// Offers to pay "extra", or asks for the difference back. Overpayment is never part of a swap. Hint only.
const EXTRA = /\b(pay|paying|overpay\w*|add)\b[^.!?\n]{0,20}\bextra\b|\bextra\s+(cash|money|funds|payment)\b|\b(refund|send\s+back|give\s+back|return|pay\s+back)\b[^.!?\n]{0,20}\b(the\s+)?(difference|change|balance|overpayment)\b|\boverpa(y|id|yment)\b/i;

// Returns 'code', 'staff', 'deposit', 'move', 'private', 'proxy', 'extra', 'pressure' or null.
export function flagOffApp(text) {
  const s = String(text ?? '');
  if (CODE.test(s)) return 'code';
  if (STAFF.test(s)) return 'staff';
  if (DEPOSIT.test(s)) return 'deposit';
  if (MOVE.test(s)) return 'move';
  if (PRIVATE.test(s)) return 'private';
  if (PROXY.test(s)) return 'proxy';
  if (EXTRA.test(s)) return 'extra';
  if (PRESSURE.test(s)) return 'pressure';
  return null;
}

// Listing text only: true if it holds a phone number, email address or link. Hint only, never blocks.
const CONTACT = /(\+?\d[\d\s().-]{7,}\d|[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/|\bwww\.|\b[\w-]+\.(com|net|org|io|me|ly)\b)/i;
export function hasContactInfo(text) {
  return CONTACT.test(String(text ?? ''));
}
