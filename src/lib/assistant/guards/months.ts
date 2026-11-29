/*
 * Month names the date guard recognises, as data: English, Hindi, Ukrainian (nominative and genitive), Tamil and
 * Polish (the reader's own language, as letters print it). Index 0 is January. Matching is case-insensitive.
 */

export const MONTH_NAMES: string[][] = [
  ["january", "jan", "जनवरी", "січень", "січня", "ஜனவரி", "styczeń", "stycznia"],
  ["february", "feb", "फरवरी", "फ़रवरी", "лютий", "лютого", "பிப்ரவரி", "luty", "lutego"],
  ["march", "mar", "मार्च", "березень", "березня", "மார்ச்", "marzec", "marca"],
  ["april", "apr", "अप्रैल", "квітень", "квітня", "ஏப்ரல்", "kwiecień", "kwietnia"],
  ["may", "मई", "травень", "травня", "மே", "maj", "maja"],
  ["june", "jun", "जून", "червень", "червня", "ஜூன்", "czerwiec", "czerwca"],
  ["july", "jul", "जुलाई", "липень", "липня", "ஜூலை", "lipiec", "lipca"],
  ["august", "aug", "अगस्त", "серпень", "серпня", "ஆகஸ்ட்", "sierpień", "sierpnia"],
  ["september", "sept", "sep", "सितंबर", "सितम्बर", "вересень", "вересня", "செப்டம்பர்", "wrzesień", "września"],
  ["october", "oct", "अक्टूबर", "अक्तूबर", "жовтень", "жовтня", "அக்டோபர்", "październik", "października"],
  ["november", "nov", "नवंबर", "नवम्बर", "листопад", "листопада", "நவம்பர்", "listopad", "listopada"],
  ["december", "dec", "दिसंबर", "दिसम्बर", "грудень", "грудня", "டிசம்பர்", "grudzień", "grudnia"],
];
