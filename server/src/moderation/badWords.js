// The words the chat filter knows. They are offensive on purpose: a filter
// cannot work without them. Keep the lists short. wordList.js also catches
// stretched ("fuuuck"), spaced ("f u c k") and similar spellings.

// Refused at once: clear abuse, slurs, threats and direct insults.
export const BLOCKED_WORDS = `
  fuck fucking fucked fucker fuk fuking fck fcking motherfucker motherfucking mofo
  bitch bastard asshole arsehole cunt whore slut pussy wanker twat dickhead
  nigger nigga faggot retard chink chinki paki katua kys

  chutiya chutia chutiye chootiya chutya chutiyapa chutiyo
  madarchod maderchod madharchod madarchot
  behenchod bhenchod bahenchod bhanchod benchod behnchod
  bhosdi bhosdike bhosadike bhosda bhosdiwala bhosdiwale bsdk mkc bkl
  gaand gandu gaandu lund lauda lawda lavda loda lodu randi chodu
  harami haramzada haraamzada haramkhor bhadwa bhadwe

  चूत चूतिया चुतिया चूतिये चुतिये मादरचोद बहनचोद भेनचोद बेनचोद
  भोसडी भोसडीके गांड गांडू लंड लौडा लोडा लवडा रंडी
  हरामी हरामजादा हरामखोर भडवा भडवे
`;

// Refused at once: these are only clear as a whole phrase.
export const BLOCKED_PHRASES = [
  'i will kill you',
  'i will kill u',
  'ill kill you',
  'ill kill u',
  'i ll kill you',
  'i ll kill u',
  'kill yourself',
  'go die',
  'madar chod',
  'behen chod',
  'bhen chod',
  'maa chod',
  'teri maa ki chut',
  'jaan se maar dunga',
  'jaan se maar denge',
  'jaan se mar dunga',
  'tujhe maar dalunga',
  'मादर चोद',
  'बहन चोद',
  'जान से मार',
];

// Milder or unclear: the AI decides. Without the AI they are refused.
export const SUSPICIOUS_WORDS = `
  stupid idiot moron dumb dumbass ass arse shit bullshit crap dick cock prick
  rape kill murder stfu fk

  bakwas bakwaas bewakoof bewakuf gadha ullu suar kutta kutte kutiya
  kamina kamine saala saale sala chod chut gand lode mc bc chamar bhangi

  बकवास बेवकूफ गधा उल्लू सूअर कुत्ता कुत्ते कुतिया कमीना कमीने साला साले
`;

// Ordinary Hinglish words that look like a stretched bad word: "छोड़" (leave),
// "छूट" (dropped) and "पक्की" (sure).
export const INNOCENT_WORDS = ['chhod', 'chhodu', 'chhut', 'pakki'];

export const SUSPICIOUS_PHRASES = ['you suck', 'u suck', 'teri maa ki', 'maa ki chut'];
