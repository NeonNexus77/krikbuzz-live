export const MAX_CHAT_LENGTH = 300;

// Characters that show nothing on screen: spaces, control and formatting
// characters, joiners, lone accent marks and the "blank" Braille pattern.
const INVISIBLE = /[\p{C}\p{Z}\p{M}\p{Default_Ignorable_Code_Point}\s\u2800]/gu;

// Checks the text of a chat message. Returns { text } ready to save, or
// { error }. Nothing is HTML-escaped: the website shows it as plain text.
export function cleanChatText(value) {
  if (typeof value !== 'string') return { error: 'text is required' };
  // toWellFormed replaces broken half characters. The database cannot store
  // the zero character at all.
  const text = value.toWellFormed().trim();
  if (text.includes('\0')) return { error: 'text contains a character that is not allowed' };
  if (text.replace(INVISIBLE, '') === '') return { error: 'Write a message first' };
  // [...text] counts characters such as emoji once, not twice like text.length.
  if ([...text].length > MAX_CHAT_LENGTH) {
    return { error: `A message can have at most ${MAX_CHAT_LENGTH} characters` };
  }
  return { text };
}
