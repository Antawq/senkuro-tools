export const normalizeText = (text: string): string => text.toLowerCase().replaceAll('ё', 'е');

export const searchWordsOf = (query: string): string[] => normalizeText(query).split(/\s+/).filter(Boolean);
