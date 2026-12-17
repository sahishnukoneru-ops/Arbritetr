// Pure check shared by the browser chat and the tests. Hint only: it never blocks a message.
// Message text is data. This only reads it and returns a label, it never acts on it.
const CODE = /(\b(verification|security|login|sms|one[- ]?time|otp|confirmation)\s+(code|pin|passcode)\b|\b(send|give|tell|share|read)\b[^.!?\n]{0,25}\b(code|pin|otp|passcode|password)\b|\b\d{4,8}[- ]?digit\s+(code|pin)\b|\bcode\s+(you|that you)\s+(got|get|received|receive)\b)/i;
const MOVE = /(\+?\d[\d\s().-]{7,}\d|https?:\/\/|www\.|\b[\w-]+\.(com|net|org|io|me|ly)\b|whats\s?app|telegram|signal\s+me|snap\s?chat|instagram|\binsta\b|messenger|\bwechat\b|\bviber\b|\bkik\b|\bdiscord\b|paypal|venmo|cash\s?app|zelle|\b(text|call|dm|email|message|contact)\s+me\b|\b(outside|off)\s+(of\s+)?(the\s+)?(app|swapyard|here)\b|\bmove\s+(this|the chat|our chat|to)\b[^.!?\n]{0,20}\b(chat|talk|text|app)\b)/i;

const DEPOSIT = /\b(deposit|down\s?payment|advance\s+(payment|fee)|pay\s+(in\s+)?advance|pay\s+(me\s+)?(first|up\s?front)|upfront|reservation\s+fee|(hold|reserve|save)\s+(it|this|that|the\s+(item|board|piece))\s+for\s+you|to\s+(hold|reserve)\s+(it|this|that|the\s+item))\b/i;

// Suggests meeting at someone's home or other private place (house, apartment, car...). Hint only.
const PRIVATE = /\b(come|coming|stop|swing|drop|head|pop)\s+(over\s+)?(to|by|in|round|around)?\s*(my|our)\s+(house|home|place|apartment|flat|condo|room|dorm|garage|basement|car|van|truck)\b|\b(meet|meeting|pick\s?up|pickup|hand\s?off|handoff|trade|swap)\b[^.!?\n]{0,25}\b(at|in|to)\s+(my|our)\s+(house|home|place|apartment|flat|condo|room|dorm|garage|basement|car|van|truck)\b|\b(my|our)\s+(house|home|place|apartment|flat|condo|dorm|garage|basement)\s+(is|works|would be)\s+(fine|better|easier|best|good)\b|\bcome\s+to\s+(my|our)\b|\bget\s+in\s+(my|the)\s+(car|van|truck)\b/i;

// Returns 'code', 'deposit', 'move', 'private' or null.
export function flagOffApp(text) {
  const s = String(text ?? '');
  if (CODE.test(s)) return 'code';
  if (DEPOSIT.test(s)) return 'deposit';
  if (MOVE.test(s)) return 'move';
  if (PRIVATE.test(s)) return 'private';
  return null;
}

// Listing text only: true if it holds a phone number, email address or link. Hint only, never blocks.
const CONTACT = /(\+?\d[\d\s().-]{7,}\d|[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/|\bwww\.|\b[\w-]+\.(com|net|org|io|me|ly)\b)/i;
export function hasContactInfo(text) {
  return CONTACT.test(String(text ?? ''));
}
